// Keeps the club in this browser, with undo, and packs it into a link for sharing.

import { toMin } from './time.js';

export const KEY = 'borrowqueen.club.v2';
const text = (v, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isTime = (v) => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) && Number.isFinite(toMin(v));
const rows = (v, max) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, max) : []);
const whole = (v, min, max, other) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(min, Math.round(Number(v)))) : other);
const STATUS = ['asked', 'approved', 'out', 'returned', 'declined'];

/** Accept only the shape we know. Saved data and shared links both come through here. */
export function clean(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 2) return null;
  const items = rows(raw.items, 500)
    .map((i) => ({
      id: text(i.id), name: text(i.name), kind: text(i.kind), home: text(i.home), place: text(i.place),
      state: i.state === 'repair' ? 'repair' : 'ok',
    }))
    .filter((i) => i.id && i.name && i.kind);
  const known = new Set(items.map((i) => i.id));
  const ids = (v) => (Array.isArray(v) ? v.filter((x) => known.has(x)) : []);
  return {
    version: 2,
    name: text(raw.name) || 'My club',
    sample: raw.sample === true,
    maxDays: whole(raw.maxDays ?? 14, 1, 90, 14),
    items,
    bookings: rows(raw.bookings, 1000)
      .filter((b) => isTime(b.start) && isTime(b.end) && toMin(b.start) < toMin(b.end) && STATUS.includes(b.status))
      .map((b) => ({
        id: text(b.id), who: text(b.who), purpose: text(b.purpose, 200), start: b.start, end: b.end, status: b.status,
        given: ids(b.given), back: ids(b.back),
        lines: rows(b.lines, 30).map((l) => ({ kind: text(l.kind), count: whole(l.count, 0, 99, 0) })).filter((l) => l.kind && l.count),
        ...(isTime(b.returnedAt) && { returnedAt: b.returnedAt }),
      }))
      .filter((b) => b.id && b.who),
  };
}

export function createStore(first, storage = null) {
  let state = first;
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
      state = next;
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
