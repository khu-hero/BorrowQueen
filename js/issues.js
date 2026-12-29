// Everything that could go wrong, found from the plan and the records.

import { toMin, overlaps } from './time.js';
import { plan, blockingHolds, canFollow, gapWeight, isOverdue, lendable, same } from './planner.js';

export const gapsOf = (p) => p.slots.filter((s) => !s.past && !s.gearId);
export const gapScore = (p) => gapsOf(p).reduce((n, s) => n + gapWeight(s.session), 0);

/** Why each item of the missing type could not cover this slot. */
export function reasonsFor(state, p, slot, now) {
  return state.gear
    .filter((g) => g.type === slot.type)
    .map((gear) => {
      const mine = gear.owner && slot.players.every((x) => same(x, gear.owner));
      if (!mine && !lendable(state, gear, slot.session.id)) {
        return { gear, code: gear.lend === 'ask' ? 'ask' : 'private' };
      }
      const [hold] = blockingHolds(state, gear, slot.session, slot.players, now);
      if (hold) return { gear, code: isOverdue(hold, now) ? 'overdue' : 'held', hold };
      const rival = p.slots.find((s) => {
        if (s === slot || s.gearId !== gear.id) return false;
        const [a, b] = toMin(s.session.start) <= toMin(slot.session.start) ? [s, slot] : [slot, s];
        return !canFollow(state, a.session, b.session);
      });
      if (!rival) return { gear, code: 'free' };
      if (rival.session === slot.session) return { gear, code: 'here', players: rival.players };
      const code = !overlaps(rival.session, slot.session) ? 'travel' : 'busy';
      return { gear, code, session: rival.session };
    });
}

export const playersIn = (state, session) => [
  ...new Set(
    session.songIds.flatMap((id) => state.songs.find((s) => s.id === id)?.parts.map((p) => p.player) || []),
  ),
];

/** People or rooms booked twice at the same time, and two overlapping holds on one item. */
export function clashesOf(state, now) {
  const clashes = [];
  const ahead = state.sessions.filter((s) => toMin(s.end) > toMin(now));
  ahead.forEach((a, i) => {
    for (const b of ahead.slice(i + 1)) {
      if (!overlaps(a, b)) continue;
      if (a.place && same(a.place, b.place)) clashes.push({ kind: 'place', place: a.place, a, b });
      const inB = playersIn(state, b);
      const people = playersIn(state, a).filter((x) => inB.some((y) => same(x, y)));
      if (people.length) clashes.push({ kind: 'people', people, a, b });
    }
  });
  const holds = state.holds.filter((h) => !h.returned && toMin(h.end) > toMin(now));
  holds.forEach((a, i) => {
    for (const b of holds.slice(i + 1)) {
      if (a.gearId === b.gearId && !same(a.who, b.who) && overlaps(a, b)) {
        clashes.push({ kind: 'hold', gear: state.gear.find((g) => g.id === a.gearId), a, b });
      }
    }
  });
  return clashes;
}

/** Items that went to a session and that nobody has checked in since. */
export function unseen(state, p, now) {
  const latest = new Map();
  for (const s of p.slots) if (s.past && s.gearId) latest.set(s.gearId, s);
  return [...latest.values()].flatMap((slot) => {
    const gear = state.gear.find((g) => g.id === slot.gearId);
    if (!gear || state.checks[slot.session.id]?.[gear.id]) return [];
    if (gear.owner && same(gear.owner, slot.players.at(-1))) return [];
    const known = state.holds.some(
      (h) => h.gearId === gear.id && !h.returned && toMin(h.end) > toMin(slot.session.start),
    );
    return known ? [] : [{ gear, slot }];
  });
}

export const overdueHolds = (state, now) =>
  state.holds.filter((h) => isOverdue(h, now) && state.gear.some((g) => g.id === h.gearId));

/** The whole picture for one moment. */
export function review(state, now) {
  const p = plan(state, now);
  const gaps = gapsOf(p);
  const bySession = new Map();
  for (const slot of gaps) {
    if (!bySession.has(slot.session)) bySession.set(slot.session, []);
    bySession.get(slot.session).push({ ...slot, reasons: reasonsFor(state, p, slot, now) });
  }
  return {
    plan: p,
    needed: p.slots.filter((s) => !s.past).length,
    gaps,
    gapsBySession: [...bySession].map(([session, slots]) => ({ session, slots })),
    clashes: clashesOf(state, now),
    overdue: overdueHolds(state, now),
    unseen: unseen(state, p, now),
  };
}
