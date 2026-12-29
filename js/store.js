// Keeps the club in this browser, with undo, and packs it into a link for sharing.

import { freezePast } from './planner.js';
import { localNow, toMin } from './time.js';

const KEY = 'borrowqueen.club.v1';
const LIMITS = { gear: 200, songs: 200, sessions: 200, holds: 500, loans: 500 };

const text = (v, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isTime = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) && Number.isFinite(toMin(v));
const rows = (v, name) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, LIMITS[name]) : []);

/** Accept only the shape we know. Saved data and shared links both come through here. */
export function clean(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return null;
  const ids = (v) => (Array.isArray(v) ? v.map((x) => text(x)).filter(Boolean) : []);
  const spans = (list) => list.filter((x) => isTime(x.start) && isTime(x.end) && toMin(x.start) < toMin(x.end));
  const travel = Number(raw.travelMin);
  const checks = {};
  for (const [sid, items] of Object.entries(raw.checks || {})) {
    if (items && typeof items === 'object') checks[sid] = Object.fromEntries(Object.keys(items).filter((k) => items[k] === true).map((k) => [k, true]));
  }
  return {
    version: 1,
    name: text(raw.name) || 'My band club',
    sample: raw.sample === true,
    travelMin: Number.isFinite(travel) ? Math.min(240, Math.max(0, Math.round(travel))) : 30,
    gear: rows(raw.gear, 'gear')
      .map((g) => ({
        id: text(g.id), name: text(g.name), type: text(g.type), owner: text(g.owner),
        lend: ['yes', 'ask', 'no'].includes(g.lend) ? g.lend : 'yes', home: text(g.home),
      }))
      .filter((g) => g.id && g.name && g.type),
    songs: rows(raw.songs, 'songs')
      .map((s) => ({
        id: text(s.id), title: text(s.title), team: text(s.team),
        parts: (Array.isArray(s.parts) ? s.parts : []).slice(0, 40)
          .map((p) => ({ player: text(p?.player), type: text(p?.type) }))
          .filter((p) => p.player && p.type),
      }))
      .filter((s) => s.id && s.title),
    sessions: spans(rows(raw.sessions, 'sessions'))
      .map((s) => ({
        id: text(s.id), kind: s.kind === 'show' ? 'show' : 'rehearsal', title: text(s.title) || 'Rehearsal',
        start: s.start, end: s.end, place: text(s.place), songIds: ids(s.songIds),
        ...(Array.isArray(s.packed) && {
          packed: s.packed
            .map((p) => ({ type: text(p?.type), players: ids(p?.players), gearId: text(p?.gearId) || null }))
            .filter((p) => p.type && p.players.length),
        }),
      }))
      .filter((s) => s.id),
    holds: spans(rows(raw.holds, 'holds'))
      .map((h) => ({ id: text(h.id), gearId: text(h.gearId), who: text(h.who), start: h.start, end: h.end, returned: h.returned === true }))
      .filter((h) => h.id && h.gearId && h.who),
    loans: rows(raw.loans, 'loans').map((l) => ({ gearId: text(l.gearId), sessionId: text(l.sessionId) })),
    checks,
  };
}

export function createStore(first, storage = null, clock = localNow) {
  let state = freezePast(first, clock());
  let past = [];
  const listeners = [];
  const save = () => {
    try { storage?.setItem(KEY, JSON.stringify(state)); } catch { /* private mode: keep going without saving */ }
  };
  const tell = () => listeners.forEach((f) => f());
  return {
    get state() { return state; },
    get canUndo() { return past.length > 0; },
    subscribe: (f) => listeners.push(f),
    commit(next) {
      past = [...past.slice(-49), state];
      state = freezePast(next, clock());
      save();
      tell();
    },
    undo() {
      if (!past.length) return;
      state = past.pop();
      save();
      tell();
    },
  };
}

export function load(storage) {
  try { return clean(JSON.parse(storage.getItem(KEY))); } catch { return null; }
}

const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

/** Club → short text that fits in a link. Nothing is uploaded. */
export async function pack(state) {
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify(state)), new CompressionStream('deflate-raw'));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function unpack(code) {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = await pipe(Uint8Array.from(bin, (c) => c.charCodeAt(0)), new DecompressionStream('deflate-raw'));
    return clean(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

export const newId = (prefix) => prefix + '-' + Math.random().toString(36).slice(2, 9);
