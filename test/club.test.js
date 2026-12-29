import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleClub } from '../js/sample.js';
import { review } from '../js/issues.js';
import { fixesFor, moveSession } from '../js/fixes.js';
import { listFor, stopsFor } from '../js/itinerary.js';

const NOW = '2027-01-04T12:00';
const club = () => sampleClub(NOW);
const gapList = (r) => r.gaps.map((s) => `${s.session.id} ${s.type}`);

test('the sample club starts with an overdue keyboard, a missing guitar and gaps', () => {
  const r = review(club(), NOW);
  assert.deepEqual(gapList(r), ['s2 Amp', 's2 Bass', 's3 Keyboard', 's6 Bass', 's6 Keyboard']);
  assert.deepEqual(r.overdue.map((h) => h.who), ['Ari']);
  assert.deepEqual(r.unseen.map((u) => u.gear.name), ['Red guitar']);
  assert.deepEqual(r.clashes, []);
  assert.ok(r.plan.exact);
});

test('every offered fix closes at least one gap when it is applied', () => {
  const state = club();
  const before = review(state, NOW);
  for (const { session } of before.gapsBySession) {
    const fixes = fixesFor(state, session.id, NOW);
    assert.ok(fixes.length, session.id);
    for (const f of fixes) {
      assert.equal(before.gaps.length - review(f.next, NOW).gaps.length, f.closes);
      assert.ok(f.closes > 0);
    }
  }
});

test('three fixes take the sample club to no gaps', () => {
  let state = club();
  state = fixesFor(state, 's3', NOW).find((f) => f.kind === 'returned').next;
  assert.equal(review(state, NOW).gaps.length, 4);
  const half = fixesFor(state, 's6', NOW).find((f) => f.sessionId === 's6');
  assert.match(half.title, /7:30 PM/);
  state = half.next;
  assert.equal(review(state, NOW).gaps.length, 2);
  state = fixesFor(state, 's2', NOW)[0].next;
  assert.equal(review(state, NOW).gaps.length, 0);
});

test('a move that double-books a person is not offered', () => {
  const state = club();
  // Priya also joins the late rehearsal that would be next to the free time.
  state.songs.find((s) => s.id === 'keymat').parts.push({ player: 'Priya', type: 'Mic' });
  state.gear.push({ id: 'm', name: 'Mic', type: 'Mic', owner: '', lend: 'yes', home: '' });
  for (const { session } of review(state, NOW).gapsBySession) {
    for (const f of fixesFor(state, session.id, NOW)) assert.equal(review(f.next, NOW).clashes.length, 0);
  }
});

test('reviews report people and rooms booked twice', () => {
  const state = moveSession(club(), club().sessions.find((s) => s.id === 's6'), -60);
  state.sessions.find((s) => s.id === 's6').place = 'practice room a';
  const kinds = review(state, NOW).clashes.map((c) => c.kind);
  assert.deepEqual(kinds, ['place']);
});

test('handovers on one day name the next person', () => {
  let state = club();
  state = fixesFor(state, 's6', NOW).find((f) => f.kind === 'returned')?.next || { ...state, holds: [] };
  state = fixesFor(state, 's6', NOW).find((f) => f.sessionId === 's6').next;
  const { plan } = review(state, NOW);
  const slot = plan.slots.find((s) => s.session.id === 's5' && s.type === 'Bass');
  assert.equal(stopsFor(state, plan, slot, NOW).to, 'Hand it to Noor for Second Floor practice at 7:30 PM, Practice Room B');
  const noor = listFor(state, plan, 'noor', NOW).find((x) => x.slot.session.id === 's6');
  assert.equal(noor.from, 'Get it from Jo after Late Returns practice');
  assert.equal(noor.to, 'Return it to the club room');
});

test('an owner is asked by name and gets the item back', () => {
  const state = club();
  const ask = fixesFor(state, 's2', NOW).find((f) => f.kind === 'ask');
  assert.match(ask.message, /^Hi Theo, could we borrow Theo's bass/);
  const { plan } = review(ask.next, NOW);
  const slot = plan.slots.find((s) => s.gearId === 'b-theo');
  assert.equal(stopsFor(ask.next, plan, slot, NOW).to, 'Give it back to Theo');
});
