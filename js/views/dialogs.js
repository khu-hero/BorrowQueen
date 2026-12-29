// Forms. Each one returns markup and a `read` function that turns the form into a new club,
// or into a message that says what to correct. Online, the club may have changed since the form
// was opened. `read` then runs on the newest club, and throws when the form no longer fits it.

import { html } from '../html.js';
import { dayOf, fmtTime, fmtWhen, toMin } from '../time.js';
import { isLate, plan, stillOut } from '../planner.js';
import { linesText, patchBooking, takeBack } from '../fixes.js';
import { newId } from '../store.js';
import { qrPath } from '../qr.js';
import { button, kindsOf, tape } from './parts.js';
import { peopleOf } from './pages.js';

const COMMON_KINDS = ['Camera', 'Tent', 'Speaker', 'Guitar', 'Projector', 'Folding table', 'Board game', 'Tripod'];
const options = (id, values) => html`<datalist id="${id}">${[...new Set(values)].filter(Boolean).map((v) => html`<option value="${v}">`)}</datalist>`;
const val = (form, name) => String(form.get(name) || '').trim();

const frame = (title, body, { save = 'Save', remove = null, removeLabel = 'Delete' } = {}) => html`
  <form method="dialog" novalidate>
    <h2 id="dialog-title">${title}</h2>
    ${body}
    <p class="error" role="alert"></p>
    <div class="row foot">
      <button class="main" value="save">${save}</button>
      ${button('Cancel', 'close-dialog')}
      ${remove && button(removeLabel, 'remove', remove, 'danger')}
    </div>
  </form>`;

function editItem(state, now, { id }) {
  const old = state.items.find((i) => i.id === id);
  if (id && !old) throw new Error('busy');
  const last = state.items.at(-1);
  const i = old || { name: '', kind: '', home: last?.home || 'Club room', state: 'ok' };
  const isOut = state.bookings.some((b) => stillOut(b).includes(id));
  return {
    markup: frame(old ? 'Edit item' : 'Add an item', html`
      <label>Kind <input name="kind" value="${i.kind}" list="kinds" placeholder="Tent" maxlength="80"></label>
      <label>Name <input name="name" value="${i.name}" placeholder="Tent 1" maxlength="80"></label>
      ${!old && html`<label>How many? <input type="number" name="count" value="1" min="1" max="50"></label>
        <p class="note">With more than one, they are numbered: Tent 1, Tent 2.</p>`}
      <label>Where it is kept <input name="home" value="${i.home}" list="homes" maxlength="80"></label>
      ${old && html`<label class="tick"><input type="checkbox" name="repair" ${i.state === 'repair' && 'checked'}> In repair, do not lend it</label>`}
      ${isOut && html`<p class="note">This item is out now, so it cannot be deleted.</p>`}
      ${options('kinds', [...kindsOf(state), ...COMMON_KINDS])}${options('homes', state.items.map((x) => x.home))}`,
    { remove: old && !isOut && { list: 'items', id } }),
    read(form) {
      const typed = val(form, 'kind');
      if (!typed) return 'Say what kind of thing it is.';
      const kind = [...kindsOf(state), ...COMMON_KINDS].find((k) => k.toLowerCase() === typed.toLowerCase()) || typed;
      const name = val(form, 'name') || kind;
      const home = val(form, 'home');
      if (old) {
        const row = { ...old, name, kind, home, place: old.place === old.home ? home : old.place, state: form.get('repair') ? 'repair' : 'ok' };
        return { ...state, items: state.items.map((x) => (x.id === id ? row : x)) };
      }
      const n = Math.round(Number(form.get('count')));
      if (!(n >= 1 && n <= 50)) return 'Add 1 to 50 at a time.';
      const base = name.replace(/\s*\d+$/, '');
      const first = Number(name.match(/(\d+)$/)?.[1] || state.items.filter((x) => x.kind === kind).length + 1);
      const rows = Array.from({ length: n }, (_, k) => ({ id: newId('i'), name: n === 1 ? name : `${base} ${first + k}`, kind, home, place: home, state: 'ok' }));
      return { ...state, items: [...state.items, ...rows] };
    },
  };
}

function editBooking(state, now, { id }) {
  const b = state.bookings.find((x) => x.id === id);
  const isOut = b.status === 'out';
  return {
    markup: frame(isOut ? 'Change the return time' : 'Change the booking', html`
      <p class="note">${b.who}, ${linesText(b.lines)}</p>
      ${!isOut && html`<label>From <input type="datetime-local" name="start" value="${b.start}"></label>`}
      <label>${isOut ? 'Back by' : 'Until'} <input type="datetime-local" name="end" value="${b.end}"></label>
      ${!isOut && html`<fieldset><legend>How many</legend>${b.lines.map((l, i) => html`<label class="amount">${l.kind} <input type="number" name="n${i}" value="${l.count}" min="0" max="99"></label>`)}</fieldset>
      <label>What is it for? <input name="purpose" value="${b.purpose}" maxlength="200"></label>`}`,
    { remove: !isOut && { list: 'bookings', id }, removeLabel: 'Delete booking' }),
    read(form) {
      const start = isOut ? b.start : val(form, 'start').slice(0, 16);
      const end = val(form, 'end').slice(0, 16);
      if (start.length !== 16 || end.length !== 16) return 'Fill in both dates.';
      if (toMin(end) <= toMin(start)) return 'It must come back after it goes out.';
      if (toMin(end) <= toMin(now)) return 'The return time must be later than now.';
      if (isOut) return patchBooking(state, id, { end });
      const lines = b.lines.map((l, i) => ({ ...l, count: Math.round(Number(form.get('n' + i))) })).filter((l) => l.count > 0);
      if (!lines.length) return 'Keep at least one thing, or delete the booking.';
      return patchBooking(state, id, { start, end, lines, purpose: val(form, 'purpose') });
    },
  };
}

function handOut(state, now, { id }) {
  const b = state.bookings.find((x) => x.id === id);
  const planned = plan(state, now).slots.filter((s) => s.booking.id === id);
  const gone = new Set(state.bookings.flatMap(stillOut));
  const here = (kind) => state.items.filter((i) => i.kind === kind && i.state === 'ok' && !gone.has(i.id));
  // The planned item may still be out if this is early, so fall back to anything that is here.
  const used = new Set();
  const rows = planned.map((s) => {
    const list = here(s.kind);
    const pick = list.find((i) => i.id === s.itemId && !used.has(i.id)) || list.find((i) => !used.has(i.id));
    if (pick) used.add(pick.id);
    return { kind: s.kind, list, pick };
  });
  return {
    markup: frame(`Hand out to ${b.who}`, html`
      <p class="note">Until ${fmtWhen(b.end)}. Check the label on each item.</p>
      ${rows.map((r, i) => html`<label>${r.kind} <select name="i${i}"><option value="">Not handed out</option>
        ${r.list.map((x) => html`<option value="${x.id}" ${x === r.pick && 'selected'}>${x.name}${x.place && x.place !== x.home ? ` (at ${x.place})` : ''}</option>`)}</select></label>`)}`, { save: 'Hand out' }),
    read(form) {
      if (b.status !== 'approved') throw new Error('busy');
      const given = [...form].filter(([name]) => /^i\d+$/.test(name)).map(([, x]) => x).filter(Boolean);
      if (!given.length) return 'Choose at least one item.';
      if (new Set(given).size !== given.length) return 'The same item is chosen twice.';
      const taken = given.find((g) => gone.has(g) || state.items.find((i) => i.id === g)?.state !== 'ok');
      if (taken) return `${state.items.find((i) => i.id === taken)?.name || 'That item'} cannot be lent any more. Choose another.`;
      const lines = kindsOf(state).map((kind) => ({ kind, count: given.filter((g) => state.items.find((i) => i.id === g).kind === kind).length })).filter((l) => l.count);
      const start = toMin(b.start) > toMin(now) ? now : b.start;
      return patchBooking(state, id, { status: 'out', given, back: [], lines, start });
    },
  };
}

function takeBackForm(state, now, { id }) {
  const b = state.bookings.find((x) => x.id === id);
  const rows = stillOut(b).map((x) => state.items.find((i) => i.id === x)).filter(Boolean);
  return {
    markup: frame(`Take back from ${b.who}`, html`
      ${isLate(b, now) && html`<p class="late">Due ${fmtWhen(b.end)}</p>`}
      ${rows.map((i) => html`<fieldset class="back"><label class="tick"><input type="checkbox" name="back" value="${i.id}" checked> ${tape(state, i)}</label>
        <label>Where is it now? <input name="place-${i.id}" value="${i.home}" list="homes" maxlength="80"></label></fieldset>`)}
      <p class="note">Untick anything that is not back yet.</p>
      ${options('homes', state.items.flatMap((x) => [x.home, x.place]))}`, { save: 'Take back' }),
    read(form) {
      if (!form.getAll('back').length) return 'Tick at least one item.';
      const ids = form.getAll('back').filter((x) => stillOut(b).includes(x));
      if (!ids.length) throw new Error('busy');
      return takeBack(state, id, ids, now, Object.fromEntries(ids.map((x) => [x, val(form, 'place-' + x)])));
    },
  };
}

function editClub(state, now, { live }) {
  return {
    markup: frame('Club settings', html`
      <label>Club name <input name="name" value="${state.name}" maxlength="80"></label>
      <label>Longest loan, in days <input type="number" name="max" min="1" max="90" value="${state.maxDays}"></label>
      <div class="row">${live
        ? button('Delete the online club', 'delete-club', {}, 'danger')
        : [button('Start an empty club', 'start-empty'), button('Load the sample club', 'start-sample')]}</div>`),
    read(form) {
      const maxDays = Math.round(Number(form.get('max')));
      if (!(maxDays >= 1 && maxDays <= 90)) return 'Use 1 to 90 days.';
      return { ...state, name: val(form, 'name') || 'My club', maxDays };
    },
  };
}

const deleteClub = (state) => ({
  markup: html`<form method="dialog"><h2 id="dialog-title">Delete ${state.name} for everyone?</h2>
    <p>Every item, booking and name in it is removed from the server. All links stop working. This cannot be undone.</p>
    <div class="row foot">${button('Delete for everyone', 'delete-for-everyone', {}, 'danger first')}${button('Keep it', 'close-dialog', {}, 'main')}</div></form>`,
  read: () => state,
});

/** The state of the club as a chat message, because that is where the club already talks. */
export function asMessage(state, now) {
  const nameOf = (id) => state.items.find((i) => i.id === id)?.name;
  const lines = [`${state.name}, ${fmtWhen(now)}`];
  const part = (title, rows) => rows.length && lines.push('', title, ...rows.map((r) => '• ' + r));
  const byStart = (a, b) => toMin(a.start) - toMin(b.start);
  part('Out now', state.bookings.filter((b) => b.status === 'out').map((b) => `${stillOut(b).map(nameOf).join(', ')}: ${b.who}, ${isLate(b, now) ? 'LATE, was due' : 'until'} ${fmtWhen(b.end)}`));
  part('Coming up', state.bookings.filter((b) => b.status === 'approved' && toMin(b.end) > toMin(now)).sort(byStart).map((b) =>
    `${linesText(b.lines)}: ${b.who}, ${fmtWhen(b.start)} to ${dayOf(b.start) === dayOf(b.end) ? fmtTime(b.end) : fmtWhen(b.end)}`));
  part('Waiting for an answer', state.bookings.filter((b) => b.status === 'asked' && toMin(b.end) > toMin(now)).sort(byStart).map((b) => `${linesText(b.lines)}: ${b.who}, ${fmtWhen(b.start)}`));
  return lines.join('\n');
}

const chatMessage = (state, now, look = '') => html`
  <label>Message for the group chat <textarea id="share-text" rows="7" readonly>${asMessage(state, now)}</textarea></label>
  <div class="row foot">${button('Copy message', 'copy-field', { from: 'share-text' }, look)}${button('Close', 'close-dialog')}</div>`;

function share(state, now, { link, canGoLive }) {
  return {
    markup: html`<form method="dialog">
      <h2 id="dialog-title">Share who has what</h2>
      ${canGoLive && html`<p>Put the club online, and everyone can ask from their own phone and see the answer at once.</p>
        <p class="note">The club and the names in it are then kept on the app's server. Only people with a link can open it.</p>
        <div class="row">${button('Put it online', 'go-online', {}, 'main')}</div>`}
      ${link && html`<label>Or send a read-only copy <input id="share-link" readonly value="${link}"></label>
          <p class="note">A copy holds everything inside the link and does not change later.</p>
          <div class="row">${button('Copy link', 'copy-field', { from: 'share-link' }, canGoLive ? '' : 'main')}</div>`}
      ${!link && html`<p class="note">Links and online clubs work once the app is on its own web address. The message below works anywhere.</p>`}
      ${chatMessage(state, now, link ? '' : 'main')}
    </form>`,
    read: () => state,
  };
}

function shareLive(state, now, { members, desk }) {
  const code = qrPath(members);
  return {
    markup: html`<form method="dialog">
      <h2 id="dialog-title">Invite people to ${state.name}</h2>
      ${code && html`<svg class="qr" viewBox="0 0 ${code.size} ${code.size}" role="img" aria-label="QR code with the members' link"><path d="${code.d}"/></svg>`}
      <label>Link for members <input id="member-link" readonly value="${members}"></label>
      <p class="note">Anyone with it can see the club, with its names, and ask for things.</p>
      <div class="row">${button('Copy link', 'copy-field', { from: 'member-link' }, 'main')}</div>
      ${desk && html`<label>Link for the desk <input id="desk-link" readonly value="${desk}"></label>
        <p class="note">Anyone with it can approve, change and delete everything. Give it only to people who run the club, and keep it: it is the only way back in.</p>
        <div class="row">${button('Copy desk link', 'copy-field', { from: 'desk-link' })}</div>`}
      ${chatMessage(state, now)}
      <div class="row">${button('Leave this club on this device', 'leave', {}, 'link')}</div>
    </form>`,
    read: () => state,
  };
}

const copyByHand = (state, now, { text }) => ({
  markup: html`<form method="dialog"><h2 id="dialog-title">Copy this message</h2>
    <label>Message <textarea id="hand-copy" rows="7" readonly>${text}</textarea></label>
    <div class="row foot">${button('Close', 'close-dialog')}</div></form>`,
  read: () => state,
});

export const DIALOGS = {
  'edit-item': editItem, 'edit-booking': editBooking, 'hand-out': handOut, 'take-back': takeBackForm,
  'edit-club': editClub, 'delete-club': deleteClub, share, 'share-live': shareLive, 'copy-by-hand': copyByHand,
};

export const sharedNote = (state) => html`
  <p class="banner"><span>This is a read-only copy of ${state.name}.</span> ${button('Make it my own', 'adopt')}</p>`;

export const sampleNote = () => html`
  <p class="banner"><span>You are looking at a sample club. The names are made up, and you can change anything.</span> ${button('Start my own', 'start-empty')}</p>`;

export const goneNote = () => html`
  <p class="banner"><span>This online club was deleted.</span> ${button('Back to the club in this browser', 'leave')}</p>`;
