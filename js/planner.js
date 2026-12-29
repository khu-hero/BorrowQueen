// The planner decides which item goes to which session.
//
// Gear types never compete with each other, so each type is solved on its own.
// For one type we walk through the calendar and keep the best partial plans, the way
// a Viterbi decoder keeps the best path into each state. Two partial plans that leave
// every item in the same hands have the same future, so only the cheaper one is kept.

import { toMin } from './time.js';

/** One rehearsal gap costs more than any number of favours, and so on down the list. */
export const COST = { gap: 1_000_000, favour: 1_000, ownLeftHome: 10, handover: 1 };
export const SHOW_WEIGHT = 10;

/** Above this many partial plans the worst are dropped and the result is marked inexact. */
export const MAX_STATES = 400;

export const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

export const gapWeight = (session) => (session.kind === 'show' ? SHOW_WEIGHT : 1);

/** Can people other than the owner use this item in this session? */
export function lendable(state, gear, sessionId) {
  return (
    !gear.owner ||
    gear.lend === 'yes' ||
    (gear.lend === 'ask' && state.loans.some((l) => l.gearId === gear.id && l.sessionId === sessionId))
  );
}

/** An overdue hold has no known end, so nobody can count on the item. */
export const isOverdue = (hold, now) => !hold.returned && toMin(hold.end) <= toMin(now);

/** Holds on this item that overlap the session, except when the holder plays there and brings it. */
export function blockingHolds(state, gear, session, players, now) {
  const from = toMin(session.start);
  const to = toMin(session.end);
  return state.holds.filter((h) => {
    if (h.gearId !== gear.id) return false;
    const end = isOverdue(h, now) ? Infinity : toMin(h.end);
    return toMin(h.start) < to && end > from && !players.some((p) => same(p, h.who));
  });
}

/**
 * Work out how many items of each type a session needs, and who shares each one.
 * Songs are played one after another, so two players in different songs can share.
 * @returns {{type: string, players: string[]}[]}
 */
export function needsOf(state, session, now) {
  const songs = session.songIds.map((id) => state.songs.find((s) => s.id === id)).filter(Boolean);
  const types = [...new Set(songs.flatMap((s) => s.parts.map((p) => p.type)))];
  const needs = [];

  for (const type of types) {
    // People who keep their instrument to themselves bring it and share with nobody.
    const bringsOwn = (player) =>
      state.gear.some(
        (g) =>
          g.type === type && g.owner && same(g.owner, player) &&
          !lendable(state, g, session.id) &&
          !blockingHolds(state, g, session, [player], now).length,
      );
    const own = new Set();
    const shared = []; // each entry is the list of players who use that item in turn

    for (const song of songs) {
      const taken = new Set();
      const waiting = [];
      for (const { player, type: t } of song.parts) {
        if (t !== type) continue;
        if (bringsOwn(player)) {
          own.add(player);
          continue;
        }
        // Keep the item you already had in an earlier song.
        const mine = shared.findIndex((who, i) => !taken.has(i) && who.includes(player));
        if (mine >= 0) taken.add(mine);
        else waiting.push(player);
      }
      for (const player of waiting) {
        let i = shared.findIndex((_, k) => !taken.has(k));
        if (i < 0) i = shared.push([]) - 1;
        taken.add(i);
        shared[i].push(player);
      }
    }
    for (const player of own) needs.push({ type, players: [player] });
    for (const players of shared) needs.push({ type, players });
  }
  return needs;
}

/** Can the item leave session `a` and be ready when session `b` starts? */
export function canFollow(state, a, b) {
  const travel = same(a.place, b.place) ? 0 : state.travelMin;
  return toMin(a.end) + travel <= toMin(b.start);
}

/** The part of the cost that does not depend on the rest of the plan, or null if impossible. */
function fixedCost(state, gear, slot, now) {
  const { session, players } = slot;
  const forOwnerOnly = gear.owner && players.every((p) => same(p, gear.owner));
  if (!forOwnerOnly && !lendable(state, gear, session.id)) return null;
  if (blockingHolds(state, gear, session, players, now).length) return null;
  let cost = 0;
  if (gear.owner && !forOwnerOnly) cost += COST.favour;
  if (!gear.owner && players.some((p) => slot.owners.has(p))) cost += COST.ownLeftHome;
  return cost;
}

/** The part that depends on where the item was last. */
function handoverCost(state, last, slot) {
  if (!last) return 0;
  if (!canFollow(state, last.session, slot.session)) return null;
  return last.players.some((p) => slot.players.includes(p)) ? 0 : COST.handover;
}

/** What it costs to give `gear` to this slot, or null when that is not possible. */
export function costOf(state, gear, slot, last, now) {
  const fixed = fixedCost(state, gear, slot, now);
  const move = handoverCost(state, last, slot);
  return fixed === null || move === null ? null : fixed + move;
}

/** Items that nothing tells apart: swapping two of them never changes a plan's cost. */
function kindsOf(state, items) {
  const kinds = items.map((g) =>
    JSON.stringify([
      g.owner && g.id,
      state.holds.filter((h) => h.gearId === g.id && !h.returned).map((h) => [h.who, h.start, h.end]),
    ]),
  );
  return [...new Set(kinds)].map((kind) => kinds.flatMap((k, i) => (k === kind ? [i] : [])));
}

function solveType(state, items, slots, lastUse, now, { maxStates, gapsOnly }) {
  const travel = state.travelMin;
  const kinds = kindsOf(state, items);
  let exact = true;

  // Only two things about the past matter to the future: who had each item last, and
  // whether it is still busy when the next session starts. Among items of one kind the
  // order does not matter either, so their parts of the key are sorted.
  const busy = (use, next) =>
    use && next && toMin(use.session.end) + travel > toMin(next.session.start) ? '@' + use.session.id : '';
  const who = (use) => (use && !gapsOnly ? use.players.join('+') : '');
  const keyOf = (last, part) => kinds.map((group) => group.map((k) => part(last[k])).sort().join('|')).join('/');

  let paths = [{ cost: 0, last: items.map((g) => lastUse.get(g.id) || null), back: null, item: -1 }];

  slots.forEach((slot, i) => {
    const fixed = items.map((gear) => fixedCost(state, gear, slot, now));
    const next = slots[i + 1];
    const best = new Map();
    const offer = (path) => {
      const key = keyOf(path.last, (use) => who(use) + busy(use, next));
      const rival = best.get(key);
      if (!rival || path.cost < rival.cost) best.set(key, path);
    };
    for (const path of paths) {
      items.forEach((_, k) => {
        const move = fixed[k] === null ? null : handoverCost(state, path.last[k], slot);
        if (move === null) return;
        const last = path.last.slice();
        last[k] = slot;
        offer({ cost: path.cost + fixed[k] + (gapsOnly ? 0 : move), last, back: path, item: k });
      });
      // Leaving a gap is always allowed: it can save an item for two later slots.
      const cost = COST.gap * gapWeight(slot.session);
      offer({ cost: path.cost + cost, last: path.last, back: path, item: -1 });
    }
    // When the same items are busy, a dearer plan can win back at most one handover per
    // item later on. If it is behind by that much already, it can never overtake.
    const lead = new Map();
    for (const path of best.values()) {
      path.busy = keyOf(path.last, (use) => busy(use, next));
      lead.set(path.busy, Math.min(path.cost, lead.get(path.busy) ?? Infinity));
    }
    paths = [...best.values()].filter(
      (path) => path.cost === lead.get(path.busy) || path.cost < lead.get(path.busy) + items.length * COST.handover,
    );
    if (paths.length > maxStates) {
      paths.sort((a, b) => a.cost - b.cost);
      paths.length = maxStates;
      exact = false;
    }
  });

  let end = paths[0];
  for (const p of paths) if (p.cost < end.cost) end = p;

  const picks = [];
  for (let p = end; p.back; p = p.back) picks.unshift(p.item);
  return { picks, cost: end.cost, exact };
}

/**
 * Plan every session that has not ended. Ended sessions keep the record in `packed`.
 * With `gapsOnly` handovers are ignored. That is much faster and finds the same gaps score.
 * @returns {{slots: object[], cost: number, exact: boolean}}
 */
export function plan(state, now, { maxStates = MAX_STATES, gapsOnly = false } = {}) {
  const sessions = [...state.sessions].sort(
    (a, b) => toMin(a.start) - toMin(b.start) || toMin(a.end) - toMin(b.end) || (a.id < b.id ? -1 : 1),
  );
  const slots = [];
  const lastUse = new Map();

  for (const session of sessions) {
    if (session.packed) {
      for (const p of session.packed) {
        const slot = { session, type: p.type, players: p.players, gearId: p.gearId, past: true };
        slots.push(slot);
        if (p.gearId) lastUse.set(p.gearId, slot);
      }
      continue;
    }
    for (const need of needsOf(state, session, now)) {
      const owners = new Set(
        need.players.filter((p) => state.gear.some((g) => g.type === need.type && g.owner && same(g.owner, p))),
      );
      slots.push({ session, ...need, owners, gearId: null, past: false });
    }
  }
  slots.forEach((s, i) => (s.id = `${s.session.id}:${i}`));

  let cost = 0;
  let exact = true;
  for (const type of new Set(slots.filter((s) => !s.past).map((s) => s.type))) {
    const items = state.gear.filter((g) => g.type === type);
    const open = slots.filter((s) => !s.past && s.type === type);
    const result = solveType(state, items, open, lastUse, now, { maxStates, gapsOnly });
    open.forEach((slot, i) => (slot.gearId = result.picks[i] < 0 ? null : items[result.picks[i]].id));
    cost += result.cost;
    exact &&= result.exact;
  }
  return { slots, cost, exact };
}

/** When a session ends, keep what it used, so later edits cannot rewrite the past. */
export function freezePast(state, now) {
  const done = state.sessions.filter((s) => !s.packed && toMin(s.end) <= toMin(now));
  if (!done.length) return state;
  // Plan as things stood while those sessions were still ahead.
  const before = done.map((s) => s.start).sort()[0];
  const { slots } = plan(state, before);
  return {
    ...state,
    sessions: state.sessions.map((s) =>
      done.includes(s)
        ? {
            ...s,
            packed: slots
              .filter((x) => x.session === s)
              .map(({ type, players, gearId }) => ({ type, players, gearId })),
          }
        : s,
    ),
  };
}
