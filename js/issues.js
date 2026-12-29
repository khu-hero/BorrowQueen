// Everything that needs someone's attention, found from the plan and the records.

import { addMin, toMin } from './time.js';
import { isLate, plan, stillOut, waiting, weightOf, freeCount } from './planner.js';

export const gapsOf = (p) => p.slots.filter((s) => !s.itemId);
export const gapScore = (p) => gapsOf(p).reduce((n, s) => n + weightOf(s.booking), 0);

const same = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

/** Why there is not enough of a kind for this booking. */
export function reasonsFor(state, booking, kind, now) {
  const reasons = [];
  for (const item of state.items.filter((i) => i.kind === kind)) {
    if (item.state !== 'ok') reasons.push({ code: 'repair', item });
    const loan = state.bookings.find((b) => stillOut(b).includes(item.id));
    if (loan && isLate(loan, now)) reasons.push({ code: 'late', item, booking: loan });
    else if (loan && toMin(loan.end) > toMin(booking.start)) reasons.push({ code: 'out', item, booking: loan });
  }
  for (const b of waiting(state, now)) {
    const line = b.lines.find((l) => l.kind === kind);
    if (b.id !== booking.id && line && toMin(b.start) < toMin(booking.end) && toMin(booking.start) < toMin(b.end)) {
      reasons.push({ code: 'booked', booking: b, count: line.count });
    }
  }
  return reasons;
}

/** The first time, in half-hour steps, when `lines` fit for the same length of loan. */
export function nextFree(state, now, lines, start, end, ignoreId = '', days = 14) {
  const length = toMin(end) - toMin(start);
  for (let shift = 30; shift <= days * 1440; shift += 30) {
    const s = addMin(start, shift);
    if (s.slice(11) < '08:00' || s.slice(11) > '21:00') continue;
    const e = addMin(s, length);
    if (lines.every((l) => freeCount(state, now, l.kind, s, e, ignoreId) >= l.count)) return s;
  }
  return null;
}

/** The whole picture for one moment. */
export function review(state, now) {
  const p = plan(state, now);
  const gaps = gapsOf(p);
  const short = new Map();
  for (const { booking, kind } of gaps) {
    if (!short.has(booking)) short.set(booking, new Map());
    short.get(booking).set(kind, (short.get(booking).get(kind) || 0) + 1);
  }
  const outIds = new Set(state.bookings.flatMap(stillOut));
  return {
    plan: p,
    gaps,
    short: [...short].map(([booking, kinds]) => ({
      booking,
      missing: [...kinds].map(([kind, count]) => ({ kind, count, reasons: reasonsFor(state, booking, kind, now) })),
    })),
    late: state.bookings.filter((b) => isLate(b, now)),
    stray: state.items.filter((i) => !outIds.has(i.id) && i.place && !same(i.place, i.home)),
    asked: waiting(state, now).filter((b) => b.status === 'asked'),
    outIds,
  };
}
