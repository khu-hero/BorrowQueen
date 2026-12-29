// Turns the plan into instructions for people: where to get an item, and where it goes next.

import { dayOf, fmtTime, toMin } from './time.js';
import { same } from './planner.js';

export function usesOf(p, gearId) {
  return p.slots.filter((s) => s.gearId === gearId).sort((a, b) => toMin(a.session.start) - toMin(b.session.start));
}

const holdAt = (state, gear, time, now) =>
  state.holds.find(
    (h) =>
      h.gearId === gear.id && !h.returned && toMin(h.start) <= toMin(time) &&
      (toMin(h.end) > toMin(time) || toMin(h.end) <= toMin(now)),
  );

/** Where the first player gets the item, and where the last player takes it. */
export function stopsFor(state, p, slot, now) {
  const gear = state.gear.find((g) => g.id === slot.gearId);
  if (!gear) return null;
  const uses = usesOf(p, gear.id);
  const i = uses.indexOf(slot);
  const today = (s) => s && dayOf(s.session.start) === dayOf(slot.session.start);
  const before = today(uses[i - 1]) ? uses[i - 1] : null;
  const after = today(uses[i + 1]) ? uses[i + 1] : null;
  const first = slot.players[0];
  const last = slot.players.at(-1);
  const home = !gear.home || /^club room$/i.test(gear.home) ? 'the club room' : gear.home;
  const holder = holdAt(state, gear, slot.session.start, now);
  const keeper = holdAt(state, gear, slot.session.end, now);

  let from;
  if (before) {
    const giver = before.players.at(-1);
    from = same(giver, first) ? `Keep it from ${before.session.title}` : `Get it from ${giver} after ${before.session.title}`;
  } else if (holder) from = same(holder.who, first) ? 'You already have it' : `${holder.who} brings it`;
  else if (gear.owner) from = same(gear.owner, first) ? 'Bring your own' : `Get it from ${gear.owner}`;
  else from = `Pick it up from ${home}`;

  let to;
  if (after) {
    const taker = after.players[0];
    to = same(taker, last)
      ? `Keep it for ${after.session.title} at ${fmtTime(after.session.start)}`
      : `Hand it to ${taker} for ${after.session.title} at ${fmtTime(after.session.start)}, ${after.session.place}`;
  } else if (keeper) to = same(keeper.who, last) ? 'Take it with you' : `${keeper.who} takes it`;
  else if (gear.owner) to = same(gear.owner, last) ? 'Take it home' : `Give it back to ${gear.owner}`;
  else to = `Return it to ${home}`;

  return { gear, from, to };
}

/** Everything one person carries, in order. */
export function listFor(state, p, person, now) {
  const items = [];
  for (const slot of p.slots) {
    if (slot.past) continue;
    const at = slot.players.findIndex((x) => same(x, person));
    if (at < 0) continue;
    const stops = stopsFor(state, p, slot, now);
    const prev = slot.players[at - 1];
    const next = slot.players[at + 1];
    items.push({
      slot,
      gear: stops?.gear || null,
      from: !stops ? '' : prev ? `${prev} hands it to you in the room` : stops.from,
      to: !stops ? '' : next ? `Hand it to ${next} in the room` : stops.to,
    });
  }
  return items;
}

export const everyone = (state) =>
  [
    ...new Set([
      ...state.songs.flatMap((s) => s.parts.map((x) => x.player)),
      ...state.gear.map((g) => g.owner),
      ...state.holds.map((h) => h.who),
    ]),
  ]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
