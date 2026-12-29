import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, freeCount, costOf, busyUntil, waiting, weightOf, COST } from '../js/planner.js';
import { gapScore, gapsOf } from '../js/issues.js';
import { fromMin, toMin } from '../js/time.js';

const NOW = '2027-01-04T12:00';
const tent = (id, more = {}) => ({ id, name: id, kind: 'Tent', home: 'Room', place: 'Room', state: 'ok', ...more });
const book = (id, start, end, count = 1, status = 'approved', given = []) => ({
  id, who: id, purpose: '', start: `2027-01-${start}`, end: `2027-01-${end}`, lines: [{ kind: 'Tent', count }], status, given, back: [],
});
const club = (items, bookings) => ({ version: 2, maxDays: 14, items, bookings });
const picks = (state) => Object.fromEntries(plan(state, NOW).slots.map((s) => [s.booking.id, s.itemId]));

test('one item cannot cover two bookings at once, but can follow on', () => {
  assert.equal(gapsOf(plan(club([tent('a')], [book('x', '05T10:00', '05T12:00'), book('y', '05T11:00', '05T13:00')]), NOW)).length, 1);
  assert.equal(gapsOf(plan(club([tent('a')], [book('x', '05T10:00', '05T12:00'), book('y', '05T12:00', '05T13:00')]), NOW)).length, 0);
});

test('a late item is not counted on, and neither is one in repair', () => {
  const late = book('late', '01T10:00', '03T10:00', 1, 'out', ['a']);
  assert.equal(picks(club([tent('a')], [late, book('x', '08T10:00', '08T12:00')])).x, null);
  assert.equal(picks(club([tent('a')], [{ ...late, end: '2027-01-05T10:00' }, book('x', '08T10:00', '08T12:00')])).x, 'a');
  assert.equal(picks(club([tent('a', { state: 'repair' })], [book('x', '08T10:00', '08T12:00')])).x, null);
});

test('a loan that is partly back only keeps the rest', () => {
  const loan = { ...book('l', '01T10:00', '03T10:00', 2, 'out', ['a', 'b']), back: ['a'] };
  assert.equal(picks(club([tent('a'), tent('b')], [loan, book('x', '05T10:00', '05T12:00')])).x, 'a');
});

test('an approved booking wins over a request', () => {
  const state = club([tent('a')], [book('ask', '05T10:00', '05T12:00', 1, 'asked'), book('yes', '05T11:00', '05T13:00')]);
  assert.deepEqual(picks(state), { ask: null, yes: 'a' });
});

test('one gap is accepted when it prevents two', () => {
  const state = club([tent('a')], [book('long', '05T10:00', '05T20:00'), book('x', '05T11:00', '05T12:00'), book('y', '05T13:00', '05T14:00')]);
  assert.deepEqual(picks(state), { long: null, x: 'a', y: 'a' });
});

test('a rested item is preferred to one that has just come back', () => {
  const state = club([tent('a'), tent('b')], [book('out', '01T10:00', '05T10:00', 1, 'out', ['a']), book('x', '05T10:30', '05T12:00')]);
  assert.equal(picks(state).x, 'b');
});

test('declined, returned and past bookings take nothing', () => {
  const state = club([tent('a')], [
    book('no', '05T10:00', '05T12:00', 1, 'declined'),
    book('old', '03T10:00', '03T12:00'),
    book('done', '03T10:00', '06T12:00', 1, 'returned', ['a']),
    book('x', '05T10:00', '05T12:00'),
  ]);
  assert.deepEqual(picks(state), { x: 'a' });
});

function random(seed) {
  let x = seed * 7919 + 1;
  return (n) => ((x = (x * 1103515245 + 12345) % 2147483648), Math.floor((x / 2147483648) * n));
}

function randomClub(seed) {
  const r = random(seed);
  const base = toMin(NOW);
  const items = Array.from({ length: 1 + r(4) }, (_, i) => tent('t' + i, { state: r(8) ? 'ok' : 'repair' }));
  const bookings = Array.from({ length: 2 + r(4) }, (_, i) => {
    const start = base + 30 * (1 + r(30));
    return { ...book('b' + i, '05T10:00', '05T11:00', 1 + r(2), r(3) ? 'approved' : 'asked'), start: fromMin(start), end: fromMin(start + 30 * (1 + r(12))) };
  });
  if (r(2)) bookings.push({ ...book('o', '01T10:00', '05T11:00', 1, 'out', ['t0']), end: fromMin(base + 30 * (r(16) - 4)) });
  return club(items, bookings);
}

function cheapestByHand(state) {
  const until = busyUntil(state, NOW);
  const free = state.items.filter((i) => i.state === 'ok').map((i) => until.get(i.id) ?? -Infinity);
  const slots = waiting(state, NOW).sort((a, b) => toMin(a.start) - toMin(b.start)).flatMap((b) => b.lines.flatMap((l) => Array(l.count).fill(b)));
  let best = Infinity;
  (function walk(i, cost) {
    if (i === slots.length) return void (best = Math.min(best, cost));
    walk(i + 1, cost + COST.gap * weightOf(slots[i]));
    for (let k = 0; k < free.length; k++) {
      const c = costOf(free[k], toMin(slots[i].start));
      if (c === null) continue;
      const was = free[k];
      free[k] = toMin(slots[i].end);
      walk(i + 1, cost + c);
      free[k] = was;
    }
  })(0, 0);
  return best;
}

test('matches an exhaustive search on 400 random clubs', () => {
  let withGaps = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const state = randomClub(seed);
    const p = plan(state, NOW);
    assert.equal(p.cost, cheapestByHand(state), `club ${seed}`);
    assert.ok(p.exact);
    if (gapsOf(p).length) withGaps++;
  }
  assert.ok(withGaps > 50 && withGaps < 350, `the sample should be mixed, got ${withGaps}`);
});

test('no plan ever gives one item to two people at once', () => {
  for (let seed = 401; seed <= 900; seed++) {
    const used = plan(randomClub(seed), NOW).slots.filter((s) => s.itemId);
    for (const a of used) for (const b of used) {
      if (a === b || a.itemId !== b.itemId) continue;
      assert.ok(toMin(a.booking.end) <= toMin(b.booking.start) || toMin(b.booking.end) <= toMin(a.booking.start), `club ${seed}`);
    }
  }
});

test('what the app calls free can always be booked, and one more cannot', () => {
  for (let seed = 1; seed <= 400; seed++) {
    const state = randomClub(seed);
    const before = gapScore(plan(state, NOW));
    const free = freeCount(state, NOW, 'Tent', '2027-01-04T16:00', '2027-01-04T19:00');
    const withMore = (count) => gapScore(plan({ ...state, bookings: [...state.bookings, book('new', '04T16:00', '04T19:00', count)] }, NOW));
    if (free) assert.equal(withMore(free), before, `club ${seed}`);
    // Where something is short already, the app holds back what those people still hope for.
    if (!before) assert.ok(withMore(free + 1) > 0, `club ${seed}`);
  }
});

test('a busy club with 60 bookings still gets the best plan', () => {
  const base = toMin('2027-01-05T08:00');
  const bookings = Array.from({ length: 60 }, (_, i) => {
    const start = base + ((i * 37) % 336) * 60;
    return { ...book('b' + String(i).padStart(2, '0'), '05T10:00', '05T11:00', 1 + (i % 3)), start: fromMin(start), end: fromMin(start + 60 * (2 + (i * 7) % 40)) };
  });
  assert.ok(plan(club(Array.from({ length: 8 }, (_, i) => tent('t' + i)), bookings), NOW).exact);
});
