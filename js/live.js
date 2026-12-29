// The online club: the same store as the local one, but shared between phones.
//
// Reads and writes go through a few database functions (server/schema.sql). A web socket only
// says "something changed", and then the page reads the club again. Until the first such message
// arrives, and whenever the socket is down, the page also asks every few seconds.

import { clean } from './store.js';

const POLL_MS = 8000; // once messages are known to arrive, every eighth time, in case one is lost
const HEARTBEAT_MS = 25000;
const TRIES = 5;

export const WORDS = {
  offline: 'No connection to the server. When it is back, check the page before you try again.',
  refused: 'This link does not allow that.',
  busy: 'Someone else changed this at the same moment. Look again and retry.',
};

/** Read "#live=<club>.<key>" from an address. */
export function parseLink(hash) {
  const m = /^#live=([0-9a-f]{32})\.([0-9a-f]{32})$/.exec(hash);
  return m && { id: m[1], key: m[2] };
}
export const makeLink = (base, id, key) => `${base}#live=${short(id)}.${key}`;
const short = (id) => id.replace(/-/g, '');

/** The members' key that belongs to a desk key. The server makes it the same way. */
export async function memberKeyOf(deskKey) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('members of ' + deskKey));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** Calls to the server. `net` lets tests put another server in its place. */
export function createServer({ url, key }, net = globalThis) {
  return {
    async call(name, args) {
      let res;
      try {
        res = await net.fetch(`${url}/rest/v1/rpc/${name}`, {
          method: 'POST',
          headers: { apikey: key, 'content-type': 'application/json' },
          body: JSON.stringify(args),
          signal: AbortSignal.timeout?.(12000),
        });
      } catch {
        throw new Error('offline');
      }
      if (res.ok) return res.json();
      const body = await res.json().catch(() => ({}));
      throw new Error(res.status >= 500 ? 'offline' : body.code === '42501' ? 'refused' : body.message || 'refused');
    },

    /** Call `onChange` whenever the club changes, and `onState` when the socket comes or goes. */
    watch(id, onChange, onState) {
      let socket;
      let beat;
      let retry;
      let wait = 1000;
      let ref = 0;
      let closed = false;
      const topic = `realtime:club:${id}`;
      const say = (t, event, payload) => socket.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref), join_ref: '1' }));

      const connect = () => {
        socket = new net.WebSocket(`${url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${key}&vsn=1.0.0`);
        socket.onopen = () => {
          say(topic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { enabled: false }, private: false } });
          beat = setInterval(() => say('phoenix', 'heartbeat', {}), HEARTBEAT_MS);
        };
        socket.onmessage = ({ data }) => {
          const m = JSON.parse(data);
          if (m.topic !== topic) return;
          if (m.event === 'phx_reply' && m.payload?.status === 'ok') {
            wait = 1000;
            onState(true);
            onChange(); // something may have changed while nobody was listening
          }
          if (m.event === 'broadcast') onChange(m.payload?.payload?.rev);
          if (m.event === 'phx_error' || m.event === 'phx_close') socket.close();
        };
        socket.onclose = () => {
          clearInterval(beat);
          onState(false);
          if (closed) return;
          retry = setTimeout(connect, wait);
          wait = Math.min(wait * 2, 30000);
        };
      };
      connect();
      return () => {
        closed = true;
        clearInterval(beat);
        clearTimeout(retry);
        socket.close();
      };
    },
  };
}

const newToken = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Open an online club. Resolves to a store, or throws "offline" or "refused".
 * `memory` keeps the tokens that let this phone take its own requests back.
 */
export async function openLive(server, { id: given, key }, memory = {}, pollMs = POLL_MS) {
  const id = short(given); // one spelling, so that links, messages and saved clubs all match
  const first = await server.call('bq_open', { p_id: id, p_key: key });
  if (!first) throw new Error('refused');
  const role = first.role;
  let rev = first.rev;
  let state = clean(first.state);
  let online = true;
  let listening = false; // the socket is up
  let heard = false; // and messages really come through it
  let before = null; // for undo: the club as it was before our last change
  const listeners = [];
  const tell = () => listeners.forEach((f) => f());
  const take = (answer) => {
    // An answer can arrive late. Never go back to an older club.
    if (answer.rev < rev) return;
    if (before && answer.rev > before.rev) before = null;
    rev = answer.rev;
    state = clean(answer.state);
  };

  async function refresh(known) {
    if (known && known <= rev) return;
    try {
      const answer = await server.call('bq_open', { p_id: id, p_key: key });
      const was = online;
      online = true;
      if (!answer) return void (gone = true, tell());
      const changed = answer.rev > rev;
      if (changed) take(answer);
      if (changed || !was) tell();
    } catch {
      if (online) { online = false; tell(); }
    }
  }
  let gone = false;
  let closed = false;

  const stop = server.watch(id, (known) => { heard ||= known > 0; return refresh(known); }, (up) => {
    listening = up;
    if (!up && !closed) refresh(); // the socket went away: is the server still there?
  });
  let turn = 0;
  const poll = setInterval(() => (!listening || !heard || ++turn % 8 === 0) && refresh(), pollMs);
  poll.unref?.();

  /** A call that changes something. If it cannot get through, the page says so at once. */
  const write = (name, args) => server.call(name, { p_id: id, p_key: key, ...args }).catch((e) => {
    if (e.message === 'offline' && online) { online = false; tell(); }
    throw e;
  });

  /** Make a change, and make it again on the newer club if someone else was first. */
  async function save(change) {
    for (let i = 0; i < TRIES; i++) {
      const old = state;
      const next = change(state);
      if (typeof next === 'string') throw new Error(next);
      if (!next) throw new Error('busy');
      const answer = await write('bq_save', { p_rev: rev, p_state: next });
      take(answer);
      if (answer.ok) {
        before = { rev: answer.rev, state: old };
        return tell();
      }
    }
    throw new Error('busy');
  }

  return {
    live: true,
    id, key, role,
    get state() { return state; },
    get online() { return online; },
    get gone() { return gone; },
    get canUndo() { return Boolean(before); },
    subscribe: (f) => listeners.push(f),
    commit: save,
    async undo() {
      if (!before) return;
      const { state: old, rev: mine } = before;
      before = null;
      if (mine !== rev) throw new Error('busy');
      const answer = await write('bq_save', { p_rev: rev, p_state: old });
      take(answer);
      tell();
      if (!answer.ok) throw new Error('busy');
    },

    /** `check` says why the request no longer fits, or returns an empty string. */
    async ask(booking, check) {
      const token = newToken();
      for (let i = 0; i < TRIES; i++) {
        const problem = check(state);
        if (problem) throw new Error(problem);
        const answer = await write('bq_ask', { p_rev: rev, p_booking: booking, p_token: token });
        take(answer);
        if (answer.ok) {
          memory.set?.(answer.booking, token);
          return tell();
        }
      }
      throw new Error('busy');
    },
    canCancel: (b) => role === 'desk' || Boolean(memory.get?.(b.id)),
    async cancel(bookingId) {
      const token = memory.get?.(bookingId);
      if (!token) return save((s) => ({ ...s, bookings: s.bookings.filter((b) => b.id !== bookingId) }));
      take(await write('bq_cancel', { p_booking: bookingId, p_token: token }));
      return tell();
    },
    remove: () => write('bq_delete'),
    close() { closed = true; stop(); clearInterval(poll); },
  };
}
