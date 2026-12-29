import { count, html } from '../html.js';
import { dayOf, daysBetween, fmtDay, fmtTime, fmtWhen, toMin } from '../time.js';
import { isOverdue } from '../planner.js';
import { everyone, listFor, stopsFor } from '../itinerary.js';
import { article, button, empty, tapeOf } from './parts.js';

const songTitles = (state, s) => s.songIds.map((id) => state.songs.find((x) => x.id === id)?.title).filter(Boolean).join(', ');

function sessionCard(view, session) {
  const { state, now, review, readonly } = view;
  const slots = review.plan.slots.filter((s) => s.session === session);
  const past = Boolean(session.packed);
  const away = daysBetween(now, session.start);
  return html`
    <article class="session ${session.kind}" id="session-${session.id}">
      <div class="date"><b>${fmtDay(session.start)}</b><span>${past ? 'Done' : away === 0 ? 'Today' : away === 1 ? 'Tomorrow' : `In ${away} days`}</span></div>
      <div>
        <h3>${session.title}</h3>
        <p class="when">${fmtTime(session.start)} to ${fmtTime(session.end)}, ${session.place || 'no place yet'}</p>
        <p class="why">${songTitles(state, session) || 'No songs yet, so nothing is needed.'}</p>
        ${slots.length > 0 && html`<ul class="needs">${slots.map((slot) => {
          const gear = state.gear.find((g) => g.id === slot.gearId);
          const tape = html`<span class="tape ${gear ? tapeOf(state, slot.type) : 'none'}">${gear ? gear.name : `No ${slot.type.toLowerCase()}`}</span>`;
          if (past) {
            const seen = Boolean(state.checks[session.id]?.[slot.gearId]);
            return html`<li>${tape}<span>${slot.players.join(', then ')}</span>
              ${gear && html`<label class="check"><input type="checkbox" id="check-${session.id}-${gear.id}" data-check="${session.id}" data-gear="${gear.id}" ${seen && 'checked'} ${readonly && 'disabled'}> Back in place</label>`}</li>`;
          }
          const stops = stopsFor(state, review.plan, slot, now);
          return html`<li>${tape}<span><b>${slot.players.join(', then ')}</b>${stops ? html`<br>${stops.from}. ${stops.to}.` : ''}</span></li>`;
        })}</ul>`}
        ${!readonly && html`<div class="row">${button('Edit', 'edit-session', { id: session.id })}</div>`}
      </div>
    </article>`;
}

export function rehearsals(view) {
  const { state, readonly } = view;
  const add = !readonly && button('Add a session', 'edit-session', {}, 'main');
  if (!state.sessions.length) return html`<div class="wrap">${empty('No sessions yet', 'Add a rehearsal or the show, and pick its songs.', add)}</div>`;
  const sorted = [...state.sessions].sort((a, b) => toMin(a.start) - toMin(b.start));
  const done = sorted.filter((s) => s.packed).reverse();
  return html`<div class="wrap">
    <div class="title"><h1>Rehearsals and the show</h1>${add}</div>
    ${sorted.filter((s) => !s.packed).map((s) => sessionCard(view, s))}
    ${done.length > 0 && html`<h2>Finished</h2><p class="note">Tick each instrument once you see it back. Anything left unticked shows on the board.</p>${done.map((s) => sessionCard(view, s))}`}
  </div>`;
}

export function mylist(view) {
  const { state, now, review, person } = view;
  const people = everyone(state);
  if (!people.length) return html`<div class="wrap">${empty('Nobody here yet', 'Names come from the players in your songs.')}</div>`;
  const items = person ? listFor(state, review.plan, person, now) : [];
  const keeping = state.holds.filter((h) => !h.returned && h.who === person);
  const lending = review.plan.slots.filter((s) => !s.past && s.gearId && state.gear.find((g) => g.id === s.gearId)?.owner === person && !s.players.includes(person));
  const days = [...new Set(items.map((x) => dayOf(x.slot.session.start)))];
  return html`<div class="wrap">
    <div class="title"><h1>${person ? `What ${person} carries` : 'What do you carry?'}</h1>
      <label class="pick">Your name <select id="person" data-person><option value="">Choose a name</option>
        ${people.map((p) => html`<option ${p === person && 'selected'}>${p}</option>`)}</select></label></div>
    ${!person && html`<p class="lead">Choose your name to see what to pick up, who gives it to you, and who has it next.</p>`}
    ${keeping.map((h) => html`<p class="notice">You have <b>${state.gear.find((g) => g.id === h.gearId)?.name}</b>. ${isOverdue(h, now) ? 'It was due back' : 'Bring it back by'} ${fmtWhen(h.end)}.</p>`)}
    ${lending.map((s) => html`<p class="notice">${s.players.join(' and ')} will use your <b>${state.gear.find((g) => g.id === s.gearId).name}</b> at ${s.session.title}, ${fmtWhen(s.session.start)}.</p>`)}
    ${person && !items.length && html`<p class="lead">Nothing to carry before the show.</p>`}
    ${days.map((d) => html`<h2>${fmtDay(d)}</h2><ul class="steps">${items.filter((x) => dayOf(x.slot.session.start) === d).map((x) => html`
      <li>
        <span class="tape ${x.gear ? tapeOf(state, x.slot.type) : 'none'}">${x.gear ? x.gear.name : `No ${x.slot.type.toLowerCase()}`}</span>
        <div><b>${x.slot.session.title}, ${fmtTime(x.slot.session.start)}, ${x.slot.session.place}</b>
        ${x.gear ? html`<p>${x.from}.</p><p>Afterwards: ${x.to.charAt(0).toLowerCase() + x.to.slice(1)}.</p>` : html`<p>Nobody has ${article(x.slot.type)} for you yet.</p>`}</div>
      </li>`)}</ul>`)}
  </div>`;
}

export function songs(view) {
  const { state, readonly } = view;
  const add = !readonly && button('Add a song', 'edit-song', {}, 'main');
  if (!state.songs.length) return html`<div class="wrap">${empty('No songs yet', 'For each song, say who plays and what they need.', add)}</div>`;
  const teams = [...new Set(state.songs.map((s) => s.team))];
  return html`<div class="wrap">
    <div class="title"><h1>Songs and what they need</h1>${add}</div>
    ${teams.map((team) => html`<h2>${team || 'No team'}</h2><div class="cards">${state.songs.filter((s) => s.team === team).map((s) => html`
      <article class="card plain">
        <h3>${s.title}</h3>
        <ul class="parts">${s.parts.map((p) => html`<li><span class="tape ${tapeOf(state, p.type)}">${p.type}</span> ${p.player}</li>`)}</ul>
        ${!readonly && html`<div class="row">${button('Edit', 'edit-song', { id: s.id })}</div>`}
      </article>`)}</div>`)}
  </div>`;
}

export function gear(view) {
  const { state, now, review, readonly } = view;
  const add = !readonly && button('Add gear', 'edit-gear', {}, 'main');
  if (!state.gear.length) return html`<div class="wrap">${empty('No instruments yet', 'Start with what the club owns, then add the ones people bring.', add)}</div>`;
  const whereNow = (g) => {
    const hold = state.holds.find((h) => h.gearId === g.id && !h.returned && toMin(h.start) <= toMin(now));
    if (hold) return isOverdue(hold, now) ? html`<strong class="late">Late: with ${hold.who} since ${fmtDay(hold.start)}</strong>` : `With ${hold.who} until ${fmtWhen(hold.end)}`;
    const lost = review.unseen.find((u) => u.gear.id === g.id);
    if (lost) return html`<strong class="late">Not checked in since ${fmtDay(lost.slot.session.end)}</strong>`;
    return g.owner ? `With ${g.owner}` : g.home || 'Club room';
  };
  const lend = { yes: 'lends it freely', ask: 'ask first', no: 'keeps it' };
  const holds = state.holds.filter((h) => !h.returned && state.gear.some((g) => g.id === h.gearId)).sort((a, b) => toMin(a.start) - toMin(b.start));
  const types = [...new Set(state.gear.map((g) => g.type))];
  return html`<div class="wrap">
    <div class="title"><h1>Instruments</h1><div class="row">${!readonly && button('Lend one out', 'edit-hold')}${add}</div></div>
    ${holds.length > 0 && html`<h2>${count(holds.length, 'loan')} on the list</h2><ul class="rows">${holds.map((h) => html`<li>
      <span class="tape ${tapeOf(state, state.gear.find((g) => g.id === h.gearId).type)}">${state.gear.find((g) => g.id === h.gearId).name}</span>
      <span><b>${h.who}</b>, ${fmtWhen(h.start)} to ${fmtWhen(h.end)}${isOverdue(h, now) && html` <strong class="late">Late</strong>`}</span>
      ${!readonly && html`<span class="row">${button('It is back', 'hold-back', { id: h.id })}${button('Edit', 'edit-hold', { id: h.id })}</span>`}</li>`)}</ul>`}
    ${types.map((t) => html`<h2>${t}</h2><ul class="rows">${state.gear.filter((g) => g.type === t).map((g) => html`<li>
      <span class="tape ${tapeOf(state, t)}">${g.name}</span>
      <span>${whereNow(g)}<br>${g.owner ? `${g.owner}'s own, ${lend[g.lend]}` : 'Club gear'}</span>
      ${!readonly && html`<span class="row">${button('Edit', 'edit-gear', { id: g.id })}</span>`}</li>`)}</ul>`)}
  </div>`;
}
