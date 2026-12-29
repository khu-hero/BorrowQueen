// The planner decides which item covers which booking.
//
// People book a kind ("two tents"), and the planner picks the items. Kinds never compete,
// so each one is solved on its own. We walk through the bookings by start time and keep the
// best partial plans, the way a Viterbi decoder keeps the best path into each state. Two
// partial plans that free their items at the same times have the same future, so only the
// cheaper one is kept.

import { toMin } from './time.js';

export const COST = { gap: 1_000_000, rush: 1 };
/** Two loans of one item closer than this are possible, but the desk has to hurry. */
export const REST_MIN = 60;
/** Above this many partial plans the worst are dropped and the result is marked inexact. */
export const MAX_STATES = 2000;

export const weightOf = (booking) => (booking.status === 'approved' ? 10 : 1);

/** Items of a loan that are still with the borrower. */
export const stillOut = (b) => (b.status === 'out' ? b.given.filter((id) => !b.back.includes(id)) : []);
export const isLate = (b, now) => stillOut(b).length > 0 && toMin(b.end) <= toMin(now);

/** Bookings that still need items: asked for or approved, not over, not handed out yet. */
export const waiting = (state, now) =>
  state.bookings.filter((b) => (b.status === 'asked' || b.status === 'approved') && toMin(b.end) > toMin(now));

/** When each item comes back. A late item has no known return, so nobody can count on it. */
export function busyUntil(state, now) {
  const until = new Map();
  for (const b of state.bookings) {
    for (const id of stillOut(b)) until.set(id, isLate(b, now) ? Infinity : toMin(b.end));
  }
  return until;
}

/** What it costs to start a booking on an item that is free from `freeAt`, or null if it is not free. */
export function costOf(freeAt, start) {
  if (freeAt > start) return null;
  return start - freeAt < REST_MIN ? COST.rush : 0;
}

function solveKind(items, slots, until, maxStates) {
  let exact = true;
  let paths = [{ cost: 0, free: items.map((i) => until.get(i.id) ?? -Infinity), back: null, item: -1 }];

  slots.forEach((slot, i) => {
    const start = toMin(slot.booking.start);
    const end = toMin(slot.booking.end);
    const next = slots[i + 1] ? toMin(slots[i + 1].booking.start) : Infinity;
    // Once an item has rested before the next start, it no longer matters when it came back.
    // Items of one kind are interchangeable, so the order does not matter either.
    const keyOf = (free) => free.map((t) => (t + REST_MIN > next ? t : 0)).sort((a, b) => a - b).join('|');
    const best = new Map();
    const offer = (path) => {
      const key = keyOf(path.free);
      const rival = best.get(key);
      if (!rival || path.cost < rival.cost) best.set(key, path);
    };
    for (const path of paths) {
      const tried = new Set();
      path.free.forEach((freeAt, k) => {
        const cost = costOf(freeAt, start);
        if (cost === null || tried.has(freeAt)) return;
        tried.add(freeAt);
        const free = path.free.slice();
        free[k] = end;
        offer({ cost: path.cost + cost, free, back: path, item: k });
      });
      // Leaving a gap is always allowed: it can save an item for two later bookings.
      offer({ cost: path.cost + COST.gap * weightOf(slot.booking), free: path.free, back: path, item: -1 });
    }
    paths = [...best.values()];
    if (paths.length > maxStates) {
      paths.sort((a, b) => a.cost - b.cost);
      paths.length = maxStates;
      exact = false;
    }
  });

  let last = paths[0];
  for (const p of paths) if (p.cost < last.cost) last = p;
  const picks = [];
  for (let p = last; p.back; p = p.back) picks.unshift(p.item);
  return { picks, cost: last.cost, exact };
}

/**
 * One slot for each item that each booking needs. `itemId` is null where nothing is left.
 * @returns {{slots: {booking: object, kind: string, itemId: string|null, out: boolean}[], cost: number, exact: boolean}}
 */
export function plan(state, now, { maxStates = MAX_STATES } = {}) {
  const until = busyUntil(state, now);
  const kindOf = new Map(state.items.map((i) => [i.id, i.kind]));
  const slots = state.bookings.flatMap((booking) =>
    stillOut(booking).map((itemId) => ({ booking, kind: kindOf.get(itemId) || '', itemId, out: true })),
  );
  const open = waiting(state, now)
    .sort((a, b) => toMin(a.start) - toMin(b.start) || toMin(a.end) - toMin(b.end) || (a.id < b.id ? -1 : 1))
    .flatMap((booking) =>
      booking.lines.flatMap(({ kind, count }) =>
        Array.from({ length: count }, () => ({ booking, kind, itemId: null, out: false })),
      ),
    );

  let cost = 0;
  let exact = true;
  for (const kind of new Set(open.map((s) => s.kind))) {
    const items = state.items.filter((i) => i.kind === kind && i.state === 'ok');
    const mine = open.filter((s) => s.kind === kind);
    const result = solveKind(items, mine, until, maxStates);
    mine.forEach((slot, i) => (slot.itemId = result.picks[i] < 0 ? null : items[result.picks[i]].id));
    cost += result.cost;
    exact &&= result.exact;
  }
  return { slots: [...slots, ...open], cost, exact };
}

/** How many items of a kind nobody has or wants at any moment from `start` to `end`. */
export function freeCount(state, now, kind, start, end, ignoreId = '') {
  const from = toMin(start);
  const to = toMin(end);
  const until = busyUntil(state, now);
  const items = state.items.filter((i) => i.kind === kind && i.state === 'ok');
  const changes = [];
  const add = (a, b, n) => {
    if (a < to && b > from) changes.push([Math.max(a, from), n], [b, -n]);
  };
  for (const i of items) if (until.has(i.id)) add(-Infinity, until.get(i.id), 1);
  for (const b of waiting(state, now)) {
    if (b.id === ignoreId) continue;
    for (const line of b.lines) if (line.kind === kind) add(toMin(b.start), toMin(b.end), line.count);
  }
  // At the same minute, a return comes before a pick-up.
  changes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let used = 0;
  let peak = 0;
  for (const [, n] of changes) peak = Math.max(peak, (used += n));
  return Math.max(0, items.length - peak);
}
