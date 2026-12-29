import test from 'node:test';
import assert from 'node:assert/strict';
import { clean, createStore, load, pack, unpack } from '../js/store.js';
import { sampleClub, emptyClub } from '../js/sample.js';
import { html } from '../js/html.js';

const NOW = '2027-01-04T12:00';

test('a shared link brings back the same club', async () => {
  const club = sampleClub(NOW);
  const code = await pack(club);
  assert.match(code, /^[\w-]+$/);
  assert.ok(code.length < 4000, `link is ${code.length} characters`);
  assert.deepEqual(await unpack(code), club);
});

test('a broken or foreign link gives nothing', async () => {
  assert.equal(await unpack('not-a-plan'), null);
  assert.equal(await unpack(''), null);
  assert.equal(clean({ version: 2 }), null);
  assert.equal(clean(null), null);
});

test('bad rows are dropped and the rest is kept', () => {
  const club = clean({
    version: 1, travelMin: 'lots',
    gear: [{ id: 'a', name: 'Bass', type: 'Bass', lend: 'maybe' }, { id: 'b' }, 7],
    sessions: [{ id: 's', start: '2027-01-05T19:00', end: '2027-01-05T18:00' }, { id: 't', start: 'soon', end: 'later' }],
  });
  assert.equal(club.travelMin, 30);
  assert.deepEqual(club.gear.map((g) => [g.id, g.lend]), [['a', 'yes']]);
  assert.deepEqual(club.sessions, []);
});

test('undo restores the club and saving survives a reload', () => {
  const box = new Map();
  const storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  const store = createStore(emptyClub(), storage, () => NOW);
  store.commit({ ...store.state, name: 'Basement' });
  assert.equal(load(storage).name, 'Basement');
  store.undo();
  assert.equal(store.state.name, 'My band club');
  assert.equal(load(storage).name, 'My band club');
  assert.equal(store.canUndo, false);
});

test('a full or blocked storage does not stop the app', () => {
  const store = createStore(emptyClub(), { setItem() { throw new Error('full'); } }, () => NOW);
  store.commit({ ...store.state, name: 'Still here' });
  assert.equal(store.state.name, 'Still here');
});

test('typed names are escaped in templates', () => {
  assert.equal(String(html`<b title="${'"x'}">${'<img onerror=1>'}</b>${[html`<i>ok</i>`]}`),
    '<b title="&quot;x">&lt;img onerror=1&gt;</b><i>ok</i>');
});
