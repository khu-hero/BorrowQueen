import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, makeLink, memberKeyOf, openLive, parseLink } from '../js/live.js';
import { patchBooking } from '../js/fixes.js';
import { freeCount, stillOut } from '../js/planner.js';
import { DIALOGS } from '../js/views/dialogs.js';
import { sampleClub } from '../js/sample.js';
import { startServer } from './fake-supabase.js';

const NOW = '2027-01-04T12:00';
let fake;
let server;
const open = [];

before(async () => {
  fake = await startServer();
  server = createServer({ url: 'https://club.test', key: 'public' }, fake.net);
});
after(async () => {
  open.forEach((s) => s.close());
  await fake.stop();
});

const hex = (id) => id.replace(/-/g, '');
async function club() {
  const made = await server.call('bq_create', { p_state: sampleClub(NOW) });
  const enter = async (key, memory) => {
    const store = await openLive(server, { id: made.id, key }, memory);
    open.push(store);
    return store;
  };
  return { ...made, enter };
}
const until = async (what, ms = 1500) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (what()) return true;
    await new Promise((r) => setTimeout(r, 10));
  }
  return false;
};
const request = (over = {}) => ({ who: 'Zoe', purpose: 'Talk', start: '2027-01-12T10:00', end: '2027-01-12T18:00', lines: [{ kind: 'Camera', count: 1 }], ...over });
const fits = () => '';
const byWho = (store, who) => store.state.bookings.find((b) => b.who === who);

test('a request on one phone shows on the other, and so does the answer', async () => {
  const c = await club();
  const desk = await c.enter(c.desk_key);
  const phone = await c.enter(c.member_key, new Map());
  assert.deepEqual([desk.role, phone.role], ['desk', 'member']);
  assert.equal(await memberKeyOf(c.desk_key), c.member_key);
  let told = 0;
  desk.subscribe(() => told++);

  await phone.ask(request(), fits);
  assert.ok(await until(() => byWho(desk, 'Zoe')), 'the desk sees the request');
  assert.equal(byWho(desk, 'Zoe').status, 'asked');
  assert.ok(told > 0);

  const { id } = byWho(desk, 'Zoe');
  await desk.commit((s) => patchBooking(s, id, { status: 'approved' }));
  assert.ok(await until(() => byWho(phone, 'Zoe').status === 'approved'), 'the phone sees the answer');
});

test('the tables are closed, and only a right key opens a club', async () => {
  const c = await club();
  for (const sql of ['select * from bq.clubs', 'delete from bq.clubs', "update bq.clubs set rev = 0", "select bq.hash('x')"]) {
    await assert.rejects(fake.asAnon(sql), { code: '42501' }, sql);
  }
  assert.equal(await server.call('bq_open', { p_id: c.id, p_key: 'f'.repeat(32) }), null);
  await assert.rejects(openLive(server, { id: c.id, key: c.member_key.slice(1) }), /refused/);
  const other = await club();
  assert.equal(await server.call('bq_open', { p_id: other.id, p_key: c.desk_key }), null, 'a key opens its own club only');
  const { rows } = await fake.db.query('select member_hash, desk_hash, state from bq.clubs');
  assert.ok(!JSON.stringify(rows).includes(c.desk_key), 'keys are not stored');
});

test('a member cannot change, approve or delete', async () => {
  const c = await club();
  const phone = await c.enter(c.member_key, new Map());
  await assert.rejects(phone.commit((s) => patchBooking(s, 'b-luca', { status: 'approved' })), /refused/);
  await assert.rejects(phone.remove(), /refused/);
  await assert.rejects(phone.cancel('b-luca'), /refused/);
  const { state, rev } = await server.call('bq_open', { p_id: c.id, p_key: c.member_key });
  assert.equal(rev, 1);
  assert.equal(state.bookings.find((b) => b.id === 'b-luca').status, 'asked');
});

test('a request is always only a request, whatever is sent', async () => {
  const c = await club();
  const send = (booking, token = 'x'.repeat(32)) => server.call('bq_ask', { p_id: c.id, p_key: c.member_key, p_rev: 1, p_booking: booking, p_token: token });
  for (const [bad, why] of [
    [{ who: ' ' }, 'no name'], [{ who: 'x'.repeat(81) }, 'long name'], [{ end: '2027-01-12T09:00' }, 'ends first'],
    [{ end: '2027-03-12T09:00' }, 'too long'], [{ start: 'soon' }, 'no date'], [{ lines: [] }, 'nothing'],
    [{ lines: [{ kind: 'Camera', count: 3 }] }, 'more than the club has'], [{ lines: [{ kind: 'Yacht', count: 1 }] }, 'unknown kind'],
    [{ lines: 'all' }, 'not a list'], [{ start: '2027-13-45T10:00', end: '2027-13-46T10:00' }, 'impossible date'],
  ]) await assert.rejects(send(request(bad)), undefined, why);
  await assert.rejects(send(request(), 'short'));
  const ok = await send(request({ status: 'approved', given: ['cam-1'], id: 'b-luca', lock: 'mine' }));
  const made = ok.state.bookings.at(-1);
  assert.deepEqual([made.status, made.given, made.id === 'b-luca', made.lock === 'mine'], ['asked', [], false, false]);
});

test('you can take back your own request, and nobody else can', async () => {
  const c = await club();
  const mine = await c.enter(c.member_key, new Map());
  const other = await c.enter(c.member_key, new Map());
  await mine.ask(request(), fits);
  const { id } = byWho(mine, 'Zoe');
  await until(() => byWho(other, 'Zoe'));
  assert.deepEqual([mine.canCancel({ id }), other.canCancel({ id })], [true, false]);
  await assert.rejects(server.call('bq_cancel', { p_id: c.id, p_key: c.member_key, p_booking: id, p_token: 'y'.repeat(32) }), /refused/);
  await mine.cancel(id);
  assert.ok(await until(() => !byWho(other, 'Zoe')));
});

test('two people ask for the last one at the same moment, and one gets it', async () => {
  const c = await club();
  const a = await c.enter(c.member_key, new Map());
  const b = await c.enter(c.member_key, new Map());
  const last = request({ lines: [{ kind: 'Projector', count: 1 }] });
  const check = (s) => (freeCount(s, NOW, 'Projector', last.start, last.end) < 1 ? 'taken' : '');
  const results = await Promise.allSettled([a.ask({ ...last, who: 'Ann' }, check), b.ask({ ...last, who: 'Ben' }, check)]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(results.find((r) => r.status === 'rejected').reason.message, 'taken');
});

test('two desks change different things at the same moment, and both changes stay', async () => {
  const c = await club();
  const a = await c.enter(c.desk_key);
  const b = await c.enter(c.desk_key);
  await Promise.all([
    a.commit((s) => patchBooking(s, 'b-luca', { status: 'approved' })),
    b.commit((s) => patchBooking(s, 'b-dev', { status: 'declined' })),
  ]);
  const { state } = await server.call('bq_open', { p_id: c.id, p_key: c.desk_key });
  assert.deepEqual(['b-luca', 'b-dev'].map((id) => state.bookings.find((x) => x.id === id).status), ['approved', 'declined']);
});

test('undo works until someone else changes the club', async () => {
  const c = await club();
  const desk = await c.enter(c.desk_key);
  await desk.commit((s) => patchBooking(s, 'b-luca', { status: 'approved' }));
  assert.ok(desk.canUndo);
  await desk.undo();
  assert.equal(desk.state.bookings.find((b) => b.id === 'b-luca').status, 'asked');

  await desk.commit((s) => patchBooking(s, 'b-luca', { status: 'approved' }));
  const phone = await c.enter(c.member_key, new Map());
  await phone.ask(request(), fits);
  await until(() => byWho(desk, 'Zoe'));
  assert.equal(desk.canUndo, false);
});

test('a lost connection is shown, changes nothing, and heals by itself', async () => {
  const c = await club();
  const desk = await c.enter(c.desk_key);
  await until(() => desk.online);
  fake.setDown(true);
  await assert.rejects(desk.commit((s) => patchBooking(s, 'b-luca', { status: 'approved' })), /offline/);
  assert.equal(desk.state.bookings.find((b) => b.id === 'b-luca').status, 'asked');
  fake.setDown(false);
  // Someone changes the club while this page is not listening.
  await server.call('bq_ask', { p_id: c.id, p_key: c.member_key, p_rev: 1, p_booking: request(), p_token: 'x'.repeat(32) });
  assert.ok(await until(() => byWho(desk, 'Zoe'), 5000), 'the page catches up after it reconnects');
});

test('a deleted club is gone for everyone', async () => {
  const c = await club();
  const desk = await c.enter(c.desk_key);
  await desk.remove();
  assert.equal(await server.call('bq_open', { p_id: c.id, p_key: c.member_key }), null);
});

test('the server refuses what is not a club, and too many new ones', async () => {
  for (const bad of [{}, [], { version: 2, items: [], bookings: {} }, { version: 2, items: [], bookings: [], x: 'y'.repeat(200001) }]) {
    await assert.rejects(server.call('bq_create', { p_state: bad }));
  }
  let made = 0;
  await assert.rejects(async () => {
    for (; made < 70; made++) await server.call('bq_create', { p_state: { version: 2, items: [], bookings: [] } });
  }, /too many/);
  assert.ok(made <= 60);
  await fake.db.exec("update bq.clubs set created_at = created_at - interval '2 hours'"); // the next hour
});

test('links hold the club and the key, and nothing else is accepted', () => {
  const id = '0b9f3c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
  const key = 'a'.repeat(32);
  assert.deepEqual(parseLink(new URL(makeLink('https://x.test/app/', id, key)).hash), { id: hex(id), key });
  for (const bad of ['#live=', '#live=1.2', `#live=${hex(id)}.${key}x`, '#board']) assert.equal(parseLink(bad), null);
});

test('links with and without dashes open the same live club', async () => {
  const c = await club();
  const desk = await c.enter(c.desk_key);
  const { id, key } = parseLink(makeLink('https://x.test/', c.id, c.member_key).slice('https://x.test/'.length));
  const phone = await openLive(server, { id, key });
  open.push(phone);
  await new Promise((r) => setTimeout(r, 50)); // both sockets are up
  await desk.commit((s) => ({ ...s, name: 'Renamed' }));
  assert.ok(await until(() => phone.state.name === 'Renamed'));
});

test('open pages learn that their club was deleted', async () => {
  const c = await club();
  const desk = await c.enter(c.desk_key);
  const phone = await c.enter(c.member_key);
  await new Promise((r) => setTimeout(r, 50));
  await desk.remove();
  assert.ok(await until(() => phone.gone));
});

test('a form filled in on an old club cannot lend an item twice', async () => {
  const c = await club();
  const [one, two] = [await c.enter(c.desk_key), await c.enter(c.desk_key)];
  const id = 'b-race';
  const twin = 'b-twin';
  const item = one.state.items.find((i) => i.state === 'ok' && !one.state.bookings.some((b) => stillOut(b).includes(i.id)));
  const base = { who: 'Ana', purpose: '', start: '2027-01-04T13:00', end: '2027-01-04T18:00', lines: [{ kind: item.kind, count: 1 }], status: 'approved', given: [], back: [] };
  await one.commit((s) => ({ ...s, bookings: [...s.bookings, { ...base, id }, { ...base, id: twin }] }));
  assert.ok(await until(() => two.state.bookings.some((b) => b.id === twin)));

  const form = new FormData();
  form.set('i0', item.id);
  const hand = (booking) => (s) => DIALOGS['hand-out'](s, NOW, { id: booking }).read(form);
  const results = await Promise.allSettled([one.commit(hand(id)), two.commit(hand(twin))]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  assert.ok(await until(() => one.state.bookings.length === two.state.bookings.length && one.state.bookings.filter((b) => stillOut(b).includes(item.id)).length === 1));
  await assert.rejects(async () => one.commit(hand(one.state.bookings.find((b) => stillOut(b).includes(item.id)).id)), /busy/);
});

test('a change still arrives when the socket opens but stays silent', async () => {
  fake.setSilent(true);
  const c = await club();
  const desk = await c.enter(c.desk_key);
  const phone = await openLive(server, { id: c.id, key: c.member_key }, {}, 40);
  open.push(phone);
  await new Promise((r) => setTimeout(r, 30));
  await desk.commit((s) => ({ ...s, name: 'Heard anyway' }));
  assert.ok(await until(() => phone.state.name === 'Heard anyway'));
  fake.setSilent(false);
});
