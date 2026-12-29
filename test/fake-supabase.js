// Runs server/schema.sql in a real Postgres inside Node (PGlite) and puts the two Supabase
// doors in front of it: the REST functions and the realtime socket. Every call is made as
// `anon`, the role that a browser gets, so the access rules are tested too.

import { readFile } from 'node:fs/promises';

export async function startServer() {
  const { PGlite } = await import('@electric-sql/pglite');
  const db = await PGlite.create();
  // What Supabase itself brings: the roles, and a way to send realtime messages.
  await db.exec(`
    create role anon;
    create role authenticated;
    alter default privileges in schema public grant execute on functions to anon, authenticated;
    create schema realtime;
    create function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void
    language sql as $$ select pg_notify('realtime', json_build_object('payload', payload, 'event', event, 'topic', topic, 'private', private)::text) $$;
  `);
  await db.exec(await readFile(new URL('../server/schema.sql', import.meta.url), 'utf8'));

  const sockets = new Set();
  let down = false;
  let silent = false; // the socket opens, but no message ever comes
  await db.listen('realtime', (text) => {
    const m = JSON.parse(text);
    if (silent) return;
    for (const s of sockets) if (s.topic === `realtime:${m.topic}` && !m.private) {
      s.emit({ topic: s.topic, event: 'broadcast', payload: { type: 'broadcast', event: m.event, payload: m.payload } });
    }
  });

  // One statement at a time, so that `set role` never leaks into another call.
  let queue = Promise.resolve();
  const asAnon = (sql, args = []) => {
    const run = queue.then(async () => {
      await db.exec('set role anon');
      try { return await db.query(sql, args); } finally { await db.exec('reset role'); }
    });
    queue = run.catch(() => {});
    return run;
  };

  class WebSocket {
    constructor() {
      sockets.add(this);
      setTimeout(() => (down ? this.close() : this.onopen?.()), 1);
    }
    emit(m) { setTimeout(() => this.onmessage?.({ data: JSON.stringify(m) }), 1); }
    send(text) {
      const m = JSON.parse(text);
      if (m.event !== 'phx_join') return;
      this.topic = m.topic;
      this.emit({ topic: m.topic, event: 'phx_reply', ref: m.ref, payload: { status: 'ok', response: {} } });
    }
    close() {
      if (!sockets.delete(this)) return;
      setTimeout(() => this.onclose?.(), 1);
    }
  }

  async function fetch(url, { body }) {
    if (down) throw new TypeError('fetch failed');
    const name = url.split('/rpc/')[1];
    const args = JSON.parse(body);
    const keys = Object.keys(args);
    const cast = (k) => (k === 'p_state' || k === 'p_booking' && name === 'bq_ask' ? '::jsonb' : k === 'p_id' ? '::uuid' : k === 'p_rev' ? '::int' : '::text');
    const sql = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}${cast(k)}`).join(', ')}) as r`;
    try {
      const { rows } = await asAnon(sql, keys.map((k) => (typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k])));
      return { ok: true, status: 200, json: async () => rows[0].r };
    } catch (e) {
      return { ok: false, status: 400, json: async () => ({ code: e.code, message: e.message }) };
    }
  }

  return {
    db, asAnon, net: { fetch, WebSocket },
    setDown(v) { down = v; if (v) for (const s of [...sockets]) s.close(); },
    setSilent(v) { silent = v; },
    dropSockets() { for (const s of [...sockets]) s.close(); },
    stop: () => db.close(),
  };
}
