import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleClub } from '../js/sample.js';
import { nextFree, review } from '../js/issues.js';
import { fixesFor, takeBack } from '../js/fixes.js';
import { freeCount } from '../js/planner.js';

const NOW = '2027-01-04T12:00';
const club = () => sampleClub(NOW);
const shortList = (r) => r.short.flatMap((s) => s.missing.map((m) => `${s.booking.who} ${m.count} ${m.kind}`));

test('the sample club starts with a late camera, a stray speaker and three gaps', () => {
  const r = review(club(), NOW);
  assert.deepEqual(r.late.map((b) => b.who), ['Ari']);
  assert.deepEqual(r.stray.map((i) => i.name), ['Speaker B']);
  assert.deepEqual(shortList(r), ['Kai 2 Camera', 'Dev 1 Tent']);
  assert.equal(r.gaps.length, 3);
  assert.ok(r.plan.exact);
});

test('every offered fix closes the gaps it promises', () => {
  const state = club();
  const before = review(state, NOW);
  for (const { booking } of before.short) {
    const fixes = fixesFor(state, booking.id, NOW);
    assert.ok(fixes.length, booking.who);
    for (const f of fixes) {
      assert.ok(f.closes > 0);
      assert.equal(before.gaps.length - review(f.next, NOW).gaps.length, f.closes, f.title);
    }
  }
});

test('three fixes take the sample club to no gaps', () => {
  let state = club();
  state = takeBack(state, 'b-ari', ['cam-1'], NOW);
  assert.equal(review(state, NOW).gaps.length, 2);
  for (const id of ['b-kai', 'b-dev']) state = fixesFor(state, id, NOW).find((f) => f.kind === 'move').next;
  assert.equal(review(state, NOW).gaps.length, 0);
});

test('taking back part of a loan keeps it open, and the place is remembered', () => {
  let state = takeBack(club(), 'b-mina', ['spk-a'], NOW, { 'spk-a': 'Hall' });
  assert.equal(state.bookings.find((b) => b.id === 'b-mina').status, 'out');
  assert.deepEqual(review(state, NOW).stray.map((i) => i.name), ['Speaker A', 'Speaker B']);
  state = takeBack(state, 'b-mina', ['gtr-r'], NOW);
  assert.equal(state.bookings.find((b) => b.id === 'b-mina').status, 'returned');
});

test('the next free time really is free', () => {
  const state = club();
  const lines = [{ kind: 'Camera', count: 1 }];
  const start = '2027-01-05T12:00';
  assert.equal(freeCount(state, NOW, 'Camera', start, '2027-01-05T14:00'), 0);
  const next = nextFree(state, NOW, lines, start, '2027-01-05T14:00');
  assert.equal(next, '2027-01-07T18:00');
});
