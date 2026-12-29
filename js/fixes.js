// Fixes are never guessed. Each candidate is applied to a copy of the club, everything is
// planned again, and only changes that really close gaps are offered.

import { addMin, dayOf, fmtDay, fmtTime, fmtWhen, toMin } from './time.js';
import { plan, stillOut } from './planner.js';
import { gapScore, gapsOf, reasonsFor } from './issues.js';
import { counted } from './html.js';

const EFFORT = { back: 0, early: 1, move: 2, less: 3 };
const SHIFTS = [
  ...Array.from({ length: 12 }, (_, i) => (i + 1) * 30),
  ...Array.from({ length: 7 }, (_, i) => (i + 1) * 1440),
].flatMap((m) => [m, -m]);

export const patchBooking = (state, id, patch) => ({
  ...state,
  bookings: state.bookings.map((b) => (b.id === id ? { ...b, ...patch } : b)),
});

export const linesText = (lines) => lines.map((l) => counted(l.count, l.kind)).join(' and ');

function reasonable(start, end, now) {
  const inHours = (t) => t.slice(11) >= '08:00' && t.slice(11) <= '23:00';
  return toMin(start) > toMin(now) && inHours(start) && inHours(end);
}

/** Up to three changes that close gaps in one booking, the most useful first. */
export function fixesFor(state, bookingId, now, limit = 3) {
  const before = plan(state, now);
  const gaps = gapsOf(before).filter((s) => s.booking.id === bookingId);
  if (!gaps.length) return [];
  const { booking } = gaps[0];
  const kinds = [...new Set(gaps.map((g) => g.kind))];
  const startScore = gapScore(before);
  const nameOf = (id) => state.items.find((i) => i.id === id)?.name;

  const test = (fix) => {
    const after = plan(fix.next, now);
    const score = gapScore(after);
    if (score >= startScore) return [];
    const left = gapsOf(after);
    return [{
      ...fix,
      score,
      closes: gapsOf(before).length - left.length,
      leavesHere: left.filter((s) => s.booking.id === bookingId).length,
    }];
  };

  const loans = [];
  const seen = new Set();
  for (const kind of kinds) {
    for (const { code, booking: loan } of reasonsFor(state, booking, kind, now)) {
      if (!loan || seen.has(loan.id)) continue;
      const items = stillOut(loan).filter((id) => state.items.find((i) => i.id === id)?.kind === kind);
      const names = items.map(nameOf).join(' and ');
      if (code === 'late') {
        seen.add(loan.id);
        loans.push({
          kind: 'back', size: 0, confirm: 'It is back',
          title: `Get ${names} back from ${loan.who}`,
          message: `Hi ${loan.who}, ${names} was due back ${fmtWhen(loan.end)}. Could you return it before ${fmtWhen(booking.start)}? ${booking.who} has it booked next.`,
          next: takeBack(state, loan.id, items, now),
        });
      } else if (code === 'out' && toMin(booking.start) > toMin(now)) {
        seen.add(loan.id);
        loans.push({
          kind: 'early', size: 0, confirm: `${loan.who} said yes`,
          title: `Ask ${loan.who} to return ${names} by ${fmtWhen(booking.start)}`,
          message: `Hi ${loan.who}, could you return ${names} by ${fmtWhen(booking.start)} instead of ${fmtWhen(loan.end)}? ${booking.who} needs it then.`,
          next: patchBooking(state, loan.id, { end: booking.start }),
        });
      }
    }
  }

  const moves = SHIFTS.map((m) => ({ m, start: addMin(booking.start, m), end: addMin(booking.end, m) }))
    .filter(({ start, end }) => reasonable(start, end, now))
    .map(({ m, start, end }) => ({
      kind: 'move', size: Math.abs(m), confirm: 'Move it',
      title: `Move the booking to ${dayOf(start) === dayOf(booking.start) ? fmtTime(start) : fmtWhen(start)}`,
      message: `Hi ${booking.who}, we are short of ${kinds.join(' and ').toLowerCase()} on ${fmtDay(booking.start)}. Could you take it from ${fmtWhen(start)} to ${fmtWhen(end)} instead?`,
      next: patchBooking(state, booking.id, { start, end }),
    }))
    .flatMap(test)
    .sort((a, b) => a.score - b.score || a.size - b.size)
    .slice(0, 1);

  const lines = booking.lines
    .map((l) => ({ ...l, count: l.count - gaps.filter((g) => g.kind === l.kind).length }))
    .filter((l) => l.count > 0);
  const less = lines.length
    ? test({
        kind: 'less', size: 0, confirm: `${booking.who} agrees`,
        title: `Lend ${linesText(lines)} instead`,
        message: `Hi ${booking.who}, we can give you ${linesText(lines)} from ${fmtWhen(booking.start)}, not ${linesText(booking.lines)}. Is that enough?`,
        next: patchBooking(state, booking.id, { lines }),
      })
    : [];

  return [...loans.flatMap(test), ...moves, ...less]
    .sort((a, b) => a.score - b.score || EFFORT[a.kind] - EFFORT[b.kind])
    .slice(0, limit);
}

/** Take items back. The loan is over once the last one is in. */
export function takeBack(state, bookingId, itemIds, now, places = {}) {
  const loan = state.bookings.find((b) => b.id === bookingId);
  const back = [...new Set([...loan.back, ...itemIds])];
  const done = loan.given.every((id) => back.includes(id));
  const next = patchBooking(state, bookingId, { back, ...(done && { status: 'returned', returnedAt: now }) });
  return { ...next, items: next.items.map((i) => (itemIds.includes(i.id) ? { ...i, place: places[i.id] ?? i.home } : i)) };
}
