// Forms. Each one returns markup and a `read` function that turns the form into a new club,
// or into a message that says what to correct.

import { html } from '../html.js';
import { addMin, dayOf, fmtDay, fmtTime, timeOf, toMin } from '../time.js';
import { everyone, stopsFor } from '../itinerary.js';
import { newId } from '../store.js';
import { button } from './parts.js';

const COMMON_TYPES = ['Guitar', 'Bass', 'Keyboard', 'Amp', 'Drums', 'Cajon', 'Mic'];
const options = (id, values) => html`<datalist id="${id}">${[...new Set(values)].filter(Boolean).map((v) => html`<option value="${v}">`)}</datalist>`;
const typesOf = (state) => [...state.gear.map((g) => g.type), ...state.songs.flatMap((s) => s.parts.map((p) => p.type)), ...COMMON_TYPES];
const upsert = (rows, row) => (rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row]);
const val = (form, name) => String(form.get(name) || '').trim();

const frame = (title, body, { save = 'Save', remove = null } = {}) => html`
  <form method="dialog" novalidate>
    <h2 id="dialog-title">${title}</h2>
    ${body}
    <p class="error" role="alert"></p>
    <div class="row foot">
      <button class="main" value="save">${save}</button>
      ${button('Cancel', 'close-dialog')}
      ${remove && button('Delete', 'remove', remove, 'danger')}
    </div>
  </form>`;

function editSession(state, now, { id }) {
  const old = state.sessions.find((s) => s.id === id);
  const start = old?.start || addMin(dayOf(now) + 'T19:00', 1440);
  const s = old || { kind: 'rehearsal', title: '', start, end: addMin(start, 120), place: state.sessions.at(-1)?.place || '', songIds: [] };
  return {
    markup: frame(old ? 'Edit session' : 'Add a session', html`
      <fieldset class="choice"><legend>What is it?</legend>
        <label><input type="radio" name="kind" value="rehearsal" ${s.kind === 'rehearsal' && 'checked'}> Rehearsal</label>
        <label><input type="radio" name="kind" value="show" ${s.kind === 'show' && 'checked'}> Show</label></fieldset>
      <label>Name <input name="title" value="${s.title}" placeholder="Static Socks practice" maxlength="80"></label>
      <div class="pair">
        <label>Day <input type="date" name="day" value="${dayOf(s.start)}"></label>
        <label>From <input type="time" name="from" value="${timeOf(s.start)}"></label>
        <label>To <input type="time" name="to" value="${timeOf(s.end)}"></label>
      </div>
      <label>Place <input name="place" value="${s.place}" list="places" maxlength="80"></label>
      ${options('places', state.sessions.map((x) => x.place))}
      <fieldset><legend>Songs</legend>
        ${state.songs.length ? state.songs.map((x) => html`<label class="tick"><input type="checkbox" name="songs" value="${x.id}" ${s.songIds.includes(x.id) && 'checked'}> ${x.title}${x.team && html` <small>${x.team}</small>`}</label>`) : html`<p>Add songs first, then pick them here.</p>`}
      </fieldset>`, { remove: old && { list: 'sessions', id } }),
    read(form) {
      const day = val(form, 'day');
      const row = {
        id: old?.id || newId('s'), kind: val(form, 'kind') || 'rehearsal',
        title: val(form, 'title') || (val(form, 'kind') === 'show' ? 'The show' : 'Rehearsal'),
        start: `${day}T${val(form, 'from')}`, end: `${day}T${val(form, 'to')}`,
        place: val(form, 'place'), songIds: form.getAll('songs'),
      };
      if (!day || row.start.length !== 16 || row.end.length !== 16) return 'Fill in the day and both times.';
      if (toMin(row.end) <= toMin(row.start)) return 'The end must be later than the start.';
      if (old?.packed && toMin(row.end) <= toMin(now)) row.packed = old.packed;
      return { ...state, sessions: upsert(state.sessions, row) };
    },
  };
}

export const partRow = (part = { player: '', type: '' }) => html`
  <div class="part">
    <input name="player" value="${part.player}" list="people" placeholder="Player" aria-label="Player" maxlength="80">
    <input name="type" value="${part.type}" list="types" placeholder="Needs" aria-label="Instrument" maxlength="80">
    ${button('Remove', 'remove-part')}
  </div>`;

function editSong(state, now, { id }) {
  const old = state.songs.find((s) => s.id === id);
  const s = old || { title: '', team: state.songs.at(-1)?.team || '', parts: [undefined, undefined] };
  return {
    markup: frame(old ? 'Edit song' : 'Add a song', html`
      <label>Title <input name="title" value="${s.title}" maxlength="80"></label>
      <label>Team <input name="team" value="${s.team}" list="teams" maxlength="80"></label>
      <fieldset><legend>Who plays, and what they need</legend>
        <div id="parts">${s.parts.map(partRow)}</div>${button('Add a player', 'add-part')}</fieldset>
      ${options('teams', state.songs.map((x) => x.team))}${options('people', everyone(state))}${options('types', typesOf(state))}`,
    { remove: old && { list: 'songs', id } }),
    read(form) {
      const types = form.getAll('type').map((t) => String(t).trim());
      const known = typesOf(state);
      const parts = form.getAll('player').map((p, i) => ({
        player: String(p).trim(),
        type: known.find((t) => t.toLowerCase() === types[i].toLowerCase()) || types[i],
      }));
      if (!val(form, 'title')) return 'Give the song a title.';
      if (parts.some((p) => Boolean(p.player) !== Boolean(p.type))) return 'Each line needs both a player and an instrument.';
      const row = { id: old?.id || newId('m'), title: val(form, 'title'), team: val(form, 'team'), parts: parts.filter((p) => p.player) };
      return { ...state, songs: upsert(state.songs, row) };
    },
  };
}

function editGear(state, now, { id, type = '' }) {
  const old = state.gear.find((g) => g.id === id);
  const g = old || { name: '', type, owner: '', lend: 'ask', home: 'Club room' };
  return {
    markup: frame(old ? 'Edit instrument' : 'Add gear', html`
      <label>Name <input name="name" value="${g.name}" placeholder="Red guitar" maxlength="80"></label>
      <label>Type <input name="type" value="${g.type}" list="types" placeholder="Guitar" maxlength="80"></label>
      <label>Owner <input name="owner" value="${g.owner}" list="people" placeholder="Leave empty for club gear" maxlength="80"></label>
      <label>If someone owns it, can others use it?
        <select name="lend">${[['yes', 'Yes, any time'], ['ask', 'Ask each time'], ['no', 'No, only the owner plays it']].map(([v, t]) => html`<option value="${v}" ${g.lend === v && 'selected'}>${t}</option>`)}</select></label>
      <label>Where it is kept <input name="home" value="${g.home}" maxlength="80"></label>
      ${options('people', everyone(state))}${options('types', typesOf(state))}`, { remove: old && { list: 'gear', id } }),
    read(form) {
      const t = val(form, 'type');
      if (!val(form, 'name') || !t) return 'Fill in the name and the type.';
      const owner = val(form, 'owner');
      const row = {
        id: old?.id || newId('g'), name: val(form, 'name'),
        type: typesOf(state).find((x) => x.toLowerCase() === t.toLowerCase()) || t,
        owner, lend: owner ? val(form, 'lend') : 'yes', home: val(form, 'home'),
      };
      return { ...state, gear: upsert(state.gear, row) };
    },
  };
}

function editHold(state, now, { id, gear = '', who = '' }) {
  const old = state.holds.find((h) => h.id === id);
  const start = now.slice(0, 14) + '00';
  const h = old || { gearId: gear, who, start, end: addMin(start, 1440) };
  return {
    markup: frame(old ? 'Edit loan' : 'Lend one out', html`
      <label>Instrument <select name="gear">${state.gear.map((g) => html`<option value="${g.id}" ${g.id === h.gearId && 'selected'}>${g.name}</option>`)}</select></label>
      <label>Who has it <input name="who" value="${h.who}" list="people" maxlength="80"></label>
      <label>From <input type="datetime-local" name="start" value="${h.start}"></label>
      <label>Back by <input type="datetime-local" name="end" value="${h.end}"></label>
      ${options('people', everyone(state))}`, { remove: old && { list: 'holds', id } }),
    read(form) {
      const row = { id: old?.id || newId('h'), gearId: val(form, 'gear'), who: val(form, 'who'), start: val(form, 'start').slice(0, 16), end: val(form, 'end').slice(0, 16), returned: false };
      if (!row.gearId) return 'Add an instrument first.';
      if (!row.who) return 'Say who has it.';
      if (row.start.length !== 16 || row.end.length !== 16) return 'Fill in both dates.';
      if (toMin(row.end) <= toMin(row.start)) return 'It must come back after it goes out.';
      return { ...state, holds: upsert(state.holds, row) };
    },
  };
}

function editClub(state) {
  return {
    markup: frame('Club settings', html`
      <label>Club name <input name="name" value="${state.name}" maxlength="80"></label>
      <label>Minutes to carry gear between two places <input type="number" name="travel" min="0" max="240" step="5" value="${state.travelMin}"></label>
      <div class="row">${button('Start an empty club', 'start-empty')}${button('Load the sample club', 'start-sample')}</div>`),
    read(form) {
      const travelMin = Math.round(Number(form.get('travel')));
      if (!(travelMin >= 0 && travelMin <= 240)) return 'Use 0 to 240 minutes.';
      return { ...state, name: val(form, 'name') || 'My band club', travelMin };
    },
  };
}

/** The plan as a chat message, because that is where the club already talks. */
export function asMessage(state, review, now) {
  const lines = [`${state.name}: who brings what`];
  for (const s of [...state.sessions].filter((x) => !x.packed).sort((a, b) => toMin(a.start) - toMin(b.start))) {
    const slots = review.plan.slots.filter((x) => x.session === s);
    if (!slots.length) continue;
    lines.push('', `${s.title}, ${fmtDay(s.start)}, ${fmtTime(s.start)}, ${s.place}`);
    for (const x of slots) {
      const stops = stopsFor(state, review.plan, x, now);
      lines.push(stops ? `• ${stops.gear.name}: ${x.players.join(', then ')}` : `• MISSING ${x.type.toLowerCase()} for ${x.players.join(', then ')}`);
    }
  }
  return lines.join('\n');
}

function share(state, now, { link, review }) {
  return {
    markup: html`<form method="dialog">
      <h2 id="dialog-title">Share the plan</h2>
      ${link
        ? html`<label>Link to a read-only copy <input id="share-link" readonly value="${link}"></label>
          <p class="note">The whole plan is inside the link, so nothing is uploaded. Anyone who has the link can read the names in it. Send a new link after you change something.</p>
          <div class="row">${button('Copy link', 'copy-field', { from: 'share-link' }, 'main')}</div>`
        : html`<p class="note">Links work once the app is on its own web address. The message below works anywhere.</p>`}
      <label>Message for the group chat <textarea id="share-text" rows="9" readonly>${asMessage(state, review, now)}</textarea></label>
      <div class="row foot">${button('Copy message', 'copy-field', { from: 'share-text' }, link ? '' : 'main')}${button('Close', 'close-dialog')}</div>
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
  'edit-session': editSession, 'edit-song': editSong, 'edit-gear': editGear,
  'edit-hold': editHold, 'edit-club': editClub, share, 'copy-by-hand': copyByHand,
};

export const sharedNote = (state) => html`
  <p class="banner"><span>This is a read-only copy of ${state.name}'s plan.</span> ${button('Make it my own', 'adopt')}</p>`;

export const sampleNote = () => html`
  <p class="banner"><span>You are looking at a sample club. The names are made up, and you can change anything.</span> ${button('Start my own', 'start-empty')}</p>`;

