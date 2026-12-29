import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, createStore, load, pack, unpack } from '../js/store.js';
import { sampleClub, emptyClub } from '../js/sample.js';
import { counted, html } from '../js/html.js';

const NOW = '2027-01-04T12:00';

test('a shared link brings back the same club', async () => {
  const club = sampleClub(NOW);
  const code = await pack(club);
  assert.match(code, /^[\w-]+$/);
  assert.ok(code.length < 4000, `link is ${code.length} characters`);
  const back = await unpack(code);
  assert.deepEqual({ ...back, bookings: back.bookings.map((b) => b.id) }, { ...club, bookings: club.bookings.map((b) => b.id) });
  assert.deepEqual(back.bookings.find((b) => b.id === 'b-mina'), club.bookings.find((b) => b.id === 'b-mina'));
});

test('a broken or foreign link gives nothing', async () => {
  for (const code of ['not-a-plan', '']) assert.equal(await unpack(code), null);
  for (const raw of [null, 7, { version: 1 }]) assert.equal(clean(raw), null);
});

test('bad rows are dropped and the rest is kept', () => {
  const club = clean({
    version: 2, maxDays: 'lots',
    items: [{ id: 'a', name: 'Tent', kind: 'Tent', state: 'gone' }, { id: 'b' }, 7],
    bookings: [
      { id: 'x', who: 'Mina', status: 'out', start: '2027-01-05T10:00', end: '2027-01-06T10:00', given: ['a', 'ghost'], lines: [{ kind: 'Tent', count: 1e9 }] },
      { id: 'y', who: 'Jo', status: 'out', start: '2027-01-07T10:00', end: '2027-01-06T10:00' },
      { id: 'z', who: 'Jo', status: 'magic', start: '2027-01-05T10:00', end: '2027-01-06T10:00' },
    ],
  });
  assert.equal(club.maxDays, 14);
  assert.deepEqual(club.items.map((i) => [i.id, i.state]), [['a', 'ok']]);
  assert.deepEqual(club.bookings.map((b) => [b.id, b.given, b.back, b.lines[0].count]), [['x', ['a'], [], 99]]);
});

test('undo restores the club and saving survives a reload', async () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  const store = createStore(emptyClub(), storage);
  await store.commit((s) => ({ ...s, name: 'Basement' }));
  assert.equal(load(storage).name, 'Basement');
  await store.undo();
  assert.equal(load(storage).name, 'My club');
  assert.equal(store.canUndo, false);
});

test('a full or blocked storage does not stop the app', async () => {
  const store = createStore(emptyClub(), { setItem() { throw new Error('full'); } });
  await store.commit((s) => ({ ...s, name: 'Still here' }));
  assert.equal(store.state.name, 'Still here');
});

test('typed names are escaped, and kinds are counted', () => {
  assert.equal(String(html`<b title="${'"x'}">${'<img onerror=1>'}</b>${[html`<i>ok</i>`]}`), '<b title="&quot;x">&lt;img onerror=1&gt;</b><i>ok</i>');
  assert.deepEqual([counted(1, 'Tent'), counted(2, 'Tent'), counted(2, 'Glasses')], ['1 tent', '2 tents', '2 glasses']);
});
