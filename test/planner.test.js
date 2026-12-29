import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, needsOf, costOf, freezePast, COST, gapWeight } from '../js/planner.js';
import { fromMin, toMin } from '../js/time.js';

export const NOW = '2027-01-04T12:00';
export const make = (over = {}) => ({
  travelMin: 30, gear: [], songs: [], sessions: [], holds: [], loans: [], checks: {}, ...over,
});
const bass = (id, more = {}) => ({ id, name: id, type: 'Bass', owner: '', lend: 'yes', home: 'Club room', ...more });
const song = (id, ...parts) => ({ id, title: id, team: '', parts: parts.map(([player, type]) => ({ player, type })) });
const session = (id, start, end, songIds, more = {}) => ({
  id, kind: 'rehearsal', title: id, start: `2027-01-${start}`, end: `2027-01-${end}`, place: 'Room A', songIds, ...more,
});
const picks = (p) => Object.fromEntries(p.slots.map((s) => [s.session.id + '/' + s.players.join('+'), s.gearId]));

test('players in different songs share one item', () => {
  const state = make({ songs: [song('one', ['Mina', 'Bass']), song('two', ['Jo', 'Bass'])] });
  const needs = needsOf(state, session('r', '05T19:00', '05T21:00', ['one', 'two']), NOW);
  assert.deepEqual(needs, [{ type: 'Bass', players: ['Mina', 'Jo'] }]);
});

test('players in the same song need one each', () => {
  const state = make({ songs: [song('one', ['Mina', 'Guitar'], ['Jo', 'Guitar']), song('two', ['Sam', 'Guitar'])] });
  const needs = needsOf(state, session('r', '05T19:00', '05T21:00', ['one', 'two']), NOW);
  assert.deepEqual(needs.map((n) => n.players), [['Mina', 'Sam'], ['Jo']]);
});

test('overlapping sessions cannot use the same item', () => {
  const state = make({
    gear: [bass('club')],
    songs: [song('one', ['Mina', 'Bass']), song('two', ['Jo', 'Bass'])],
    sessions: [session('a', '05T19:00', '05T21:00', ['one']), session('b', '05T20:00', '05T22:00', ['two'], { place: 'Room B' })],
  });
  assert.equal(plan(state, NOW).slots.filter((s) => !s.gearId).length, 1);
});

test('back-to-back works in one place, but another place needs travel time', () => {
  const at = (place, start) =>
    make({
      gear: [bass('club')],
      songs: [song('one', ['Mina', 'Bass'])],
      sessions: [session('a', '05T19:00', '05T20:00', ['one']), session('b', start, '05T22:00', ['one'], { place })],
    });
  const gaps = (s) => plan(s, NOW).slots.filter((x) => !x.gearId).length;
  assert.equal(gaps(at('Room A', '05T20:00')), 0);
  assert.equal(gaps(at(' room a ', '05T20:00')), 0);
  assert.equal(gaps(at('Room B', '05T20:00')), 1);
  assert.equal(gaps(at('Room B', '05T20:30')), 0);
});

test('a held item is out, unless its holder plays it', () => {
  const state = make({
    gear: [bass('club')],
    songs: [song('one', ['Mina', 'Bass']), song('two', ['Jo', 'Bass'])],
    sessions: [session('a', '06T19:00', '06T20:00', ['one']), session('b', '07T19:00', '07T20:00', ['two'])],
    holds: [{ id: 'h', gearId: 'club', who: 'Mina', start: '2027-01-05T10:00', end: '2027-01-08T10:00' }],
  });
  assert.deepEqual(picks(plan(state, NOW)), { 'a/Mina': 'club', 'b/Jo': null });
});

test('a holder who plays in the session brings the item for everyone', () => {
  const state = make({
    gear: [bass('club')],
    songs: [song('one', ['Mina', 'Bass']), song('two', ['Jo', 'Bass'])],
    sessions: [session('a', '06T19:00', '06T20:00', ['one', 'two'])],
    holds: [{ id: 'h', gearId: 'club', who: 'Jo', start: '2027-01-05T10:00', end: '2027-01-08T10:00' }],
  });
  assert.deepEqual(picks(plan(state, NOW)), { 'a/Mina+Jo': 'club' });
});

test('an overdue item is not counted on until it is back', () => {
  const hold = { id: 'h', gearId: 'club', who: 'Sam', start: '2027-01-01T10:00', end: '2027-01-03T10:00' };
  const state = make({
    gear: [bass('club')],
    songs: [song('one', ['Mina', 'Bass'])],
    sessions: [session('a', '06T19:00', '06T20:00', ['one'])],
    holds: [hold],
  });
  assert.equal(plan(state, NOW).slots[0].gearId, null);
  assert.equal(plan({ ...state, holds: [{ ...hold, returned: true }] }, NOW).slots[0].gearId, 'club');
});

test('an owner who must be asked lends only after a yes for that session', () => {
  const state = make({
    gear: [bass('theo', { owner: 'Theo', lend: 'ask' })],
    songs: [song('one', ['Mina', 'Bass'])],
    sessions: [session('a', '06T19:00', '06T20:00', ['one']), session('b', '07T19:00', '07T20:00', ['one'])],
    loans: [{ gearId: 'theo', sessionId: 'b' }],
  });
  assert.deepEqual(picks(plan(state, NOW)), { 'a/Mina': null, 'b/Mina': 'theo' });
});

test('owners bring their own instrument and leave club gear free', () => {
  const state = make({
    gear: [bass('club'), bass('mine', { owner: 'Mina', lend: 'no' })],
    songs: [song('one', ['Mina', 'Bass']), song('two', ['Jo', 'Bass'])],
    sessions: [session('a', '06T19:00', '06T21:00', ['one', 'two'])],
  });
  assert.deepEqual(picks(plan(state, NOW)), { 'a/Mina': 'mine', 'a/Jo': 'club' });
});

test('show night wins when only one session can have the item', () => {
  const state = make({
    gear: [bass('club')],
    songs: [song('one', ['Mina', 'Bass']), song('two', ['Jo', 'Bass'])],
    sessions: [
      session('late', '05T17:00', '05T19:00', ['one']),
      session('show', '05T18:00', '05T21:00', ['two'], { kind: 'show', place: 'Hall' }),
    ],
  });
  assert.deepEqual(picks(plan(state, NOW)), { 'late/Mina': null, 'show/Jo': 'club' });
});

test('one gap is accepted when it prevents two', () => {
  const state = make({
    gear: [bass('club')],
    songs: [song('one', ['Mina', 'Bass'])],
    sessions: [
      session('long', '05T10:00', '05T20:00', ['one']),
      session('x', '05T11:00', '05T12:00', ['one']),
      session('y', '05T13:00', '05T14:00', ['one']),
    ],
  });
  assert.deepEqual(picks(plan(state, NOW)), { 'long/Mina': null, 'x/Mina': 'club', 'y/Mina': 'club' });
});

test('ended sessions are frozen and later edits do not change them', () => {
  const state = make({
    gear: [bass('club')],
    songs: [song('one', ['Mina', 'Bass'])],
    sessions: [session('old', '03T19:00', '03T20:00', ['one'])],
  });
  const frozen = freezePast(state, NOW);
  assert.deepEqual(frozen.sessions[0].packed, [{ type: 'Bass', players: ['Mina'], gearId: 'club' }]);
  const edited = { ...frozen, songs: [song('one', ['Jo', 'Bass'])] };
  assert.deepEqual(plan(edited, NOW).slots[0].players, ['Mina']);
  assert.equal(freezePast(frozen, NOW), frozen);
});

// The planner's answer against every possible plan, on small random clubs.
function random(seed) {
  let x = seed;
  return (n) => ((x = (x * 1103515245 + 12345) % 2147483648), Math.floor((x / 2147483648) * n));
}

function randomClub(seed) {
  const r = random(seed * 7919 + 1);
  const people = ['Mina', 'Jo', 'Sam', 'Theo'];
  const gear = Array.from({ length: 1 + r(3) }, (_, i) =>
    bass('g' + i, r(3) ? {} : { owner: people[r(4)], lend: ['yes', 'ask', 'no'][r(3)] }));
  const songs = Array.from({ length: 3 }, (_, i) =>
    song('s' + i, ...Array.from({ length: 1 + r(2) }, (_, k) => [people[(i + k + r(2)) % 4], 'Bass'])));
  const base = toMin('2027-01-05T10:00');
  const sessions = Array.from({ length: 2 + r(3) }, (_, i) => {
    const start = base + 30 * r(24);
    return {
      id: 'r' + i, kind: r(5) ? 'rehearsal' : 'show', title: '', place: 'Room ' + r(2),
      start: fromMin(start), end: fromMin(start + 60 + 30 * r(4)), songIds: ['s' + r(3), 's' + r(3)],
    };
  });
  const holds = r(2) ? [{ id: 'h', gearId: 'g0', who: people[r(4)], start: fromMin(base), end: fromMin(base + 30 * r(20)) }] : [];
  const loans = [{ gearId: 'g' + r(3), sessionId: 'r0' }];
  return make({ gear, songs, sessions, holds, loans });
}

function cheapestByHand(state) {
  const { slots } = plan(state, NOW);
  let best = Infinity;
  const last = new Map();
  (function walk(i, cost) {
    if (i === slots.length) return void (best = Math.min(best, cost));
    walk(i + 1, cost + COST.gap * gapWeight(slots[i].session));
    for (const g of state.gear) {
      const before = last.get(g.id) || null;
      const c = costOf(state, g, slots[i], before, NOW);
      if (c === null) continue;
      last.set(g.id, slots[i]);
      walk(i + 1, cost + c);
      last.set(g.id, before);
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
    const score = (x) => x.slots.filter((s) => !s.gearId).reduce((n, s) => n + gapWeight(s.session), 0);
    assert.equal(score(plan(state, NOW, { gapsOnly: true })), score(p), `gaps of club ${seed}`);
    if (p.slots.some((s) => !s.gearId)) withGaps++;
  }
  assert.ok(withGaps > 50 && withGaps < 390, `the sample should be mixed, got ${withGaps}`);
});

test('no plan ever puts one item in two places at once', () => {
  for (let seed = 401; seed <= 900; seed++) {
    const state = randomClub(seed);
    const used = plan(state, NOW).slots.filter((s) => s.gearId);
    for (const a of used) for (const b of used) {
      if (a === b || a.gearId !== b.gearId) continue;
      const [x, y] = toMin(a.session.start) <= toMin(b.session.start) ? [a, b] : [b, a];
      const travel = x.session.place === y.session.place ? 0 : 30;
      assert.ok(toMin(x.session.end) + travel <= toMin(y.session.start), `club ${seed}`);
    }
  }
});

test('four of each item, 20 rehearsals and 30 players still get the best plan', () => {
  const base = toMin('2027-01-05T10:00');
  const types = ['Guitar', 'Bass', 'Amp'];
  const state = make({
    gear: types.flatMap((type) => [1, 2, 3, 4].map((n) => ({ id: type + n, name: type + n, type, owner: '', lend: 'yes', home: '' }))),
    songs: Array.from({ length: 12 }, (_, i) =>
      song('m' + i, ...types.flatMap((t) => [0, 1].map((k) => ['P' + ((i * 3 + k * 7 + t.length) % 30), t])))),
    sessions: Array.from({ length: 20 }, (_, i) => {
      const start = base + (i % 14) * 1440 + (i % 4) * 60;
      return { id: 's' + i, kind: 'rehearsal', title: '', place: 'R' + (i % 3), start: fromMin(start), end: fromMin(start + 120), songIds: ['m' + (i % 12), 'm' + ((i + 5) % 12)] };
    }),
  });
  assert.ok(plan(state, NOW).exact);
});
