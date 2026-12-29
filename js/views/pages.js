import { count, html } from '../html.js';
import { dayOf, daysBetween, fmtDay, fmtTime, fmtWhen, timeOf, toMin } from '../time.js';
import { freeCount, isLate, stillOut } from '../planner.js';
import { nextFree } from '../issues.js';
import { linesText } from '../fixes.js';
import { button, empty, kindsOf, tape, tapeOf } from './parts.js';

const span = (b) => `${fmtWhen(b.start)} to ${dayOf(b.start) === dayOf(b.end) ? fmtTime(b.end) : fmtWhen(b.end)}`;
export const peopleOf = (state) => [...new Set(state.bookings.map((b) => b.who))].sort((a, b) => a.localeCompare(b));

/** What is wrong with the chosen time, or an empty string. */
export function badWindow(state, now, { start, end }) {
  if (start.length !== 16 || end.length !== 16) return 'Fill in both dates and times.';
  if (toMin(start) < toMin(now)) return 'The start is in the past.';
  if (toMin(end) <= toMin(start)) return 'It must come back after it goes out.';
  if (toMin(end) - toMin(start) > state.maxDays * 1440) return `This club lends for up to ${count(state.maxDays, 'day')}.`;
  return '';
}

export function borrow({ state, now, readonly, draft }) {
  if (!state.items.length) return html`<div class="wrap">${empty('Nothing to borrow yet', 'The club has no items on its list.')}</div>`;
  const problem = badWindow(state, now, draft);
  const rows = kindsOf(state).map((kind) => {
    const all = state.items.filter((i) => i.kind === kind).length;
    const free = problem ? 0 : freeCount(state, now, kind, draft.start, draft.end);
    const want = Math.min(draft.counts[kind] || 0, free);
    const next = !problem && !free ? nextFree(state, now, [{ kind, count: 1 }], draft.start, draft.end) : null;
    return { kind, all, free, want, next };
  });
  const lines = rows.filter((r) => r.want).map((r) => ({ kind: r.kind, count: r.want }));
  return html`<div class="wrap">
    <div class="title"><h1>What do you need, and when?</h1></div>
    <div class="window">
      <label>From, day <input type="date" id="w-start-day" data-window value="${dayOf(draft.start)}"></label>
      <label>Time <input type="time" id="w-start-time" data-window step="900" value="${timeOf(draft.start)}"></label>
      <label>Until, day <input type="date" id="w-end-day" data-window value="${dayOf(draft.end)}"></label>
      <label>Time <input type="time" id="w-end-time" data-window step="900" value="${timeOf(draft.end)}"></label>
    </div>
    <p class="error" role="alert">${problem}</p>
    <ul class="shelf">${rows.map((r) => html`<li class="${!r.free && 'none-free'}">
      <span class="tape ${tapeOf(state, r.kind)}">${r.kind}</span>
      <span>${problem ? `${r.all} in the club` : html`<b>${r.free} of ${r.all} free</b>`}${r.next && html`<br>Free from ${fmtWhen(r.next)} ${button('Use this time', 'use-time', { start: r.next }, 'link')}`}</span>
      ${!readonly && html`<span class="stepper">
        <button type="button" id="less-${tapeOf(state, r.kind)}-${r.kind}" data-do="step" data-kind="${r.kind}" data-by="-1" aria-label="One ${r.kind.toLowerCase()} fewer" ${!r.want && 'disabled'}>−</button>
        <output aria-label="${r.kind}, chosen">${r.want}</output>
        <button type="button" id="more-${tapeOf(state, r.kind)}-${r.kind}" data-do="step" data-kind="${r.kind}" data-by="1" aria-label="One ${r.kind.toLowerCase()} more" ${r.want >= r.free && 'disabled'}>+</button></span>`}
    </li>`)}</ul>
    ${!readonly && html`<form id="ask" class="ask" novalidate>
      <h2>${lines.length ? `Ask for ${linesText(lines)}` : 'Choose at least one thing'}</h2>
      <div class="pair two">
        <label>Your name <input id="ask-who" name="who" value="${draft.who}" list="people" maxlength="80" autocomplete="name"></label>
        <label>What is it for? <input id="ask-purpose" name="purpose" value="${draft.purpose}" maxlength="200"></label>
      </div>
      <datalist id="people">${peopleOf(state).map((p) => html`<option value="${p}">`)}</datalist>
      <p class="error" role="alert"></p>
      <button class="main" ${!lines.length && 'disabled'}>Send the request</button>
    </form>`}
  </div>`;
}

const plannedItems = (view, b) => view.review.plan.slots.filter((s) => s.booking.id === b.id && !s.out);

function bookingRow(view, b, actions, extra = '') {
  const { state, readonly } = view;
  const planned = plannedItems(view, b);
  const lost = planned.filter((s) => !s.itemId).length;
  const items = (b.status === 'out' ? stillOut(b) : planned.map((s) => s.itemId)).map((id) => state.items.find((i) => i.id === id)).filter(Boolean);
  return html`<li>
    <div><b>${b.who}</b>, ${linesText(b.lines)}${b.purpose && html`<br>${b.purpose}`}</div>
    <div><p class="when">${span(b)}</p>${items.length > 0 && html`<p class="tapes">${items.map((i) => tape(state, i))}</p>`}
      ${lost > 0 && html`<p class="late">${lost} short for this time</p>`}${extra}</div>
    ${!readonly && html`<div class="row">${actions}</div>`}
  </li>`;
}

export function desk(view) {
  const { state, now, review } = view;
  const by = (f) => state.bookings.filter(f).sort((a, b) => toMin(a.start) - toMin(b.start));
  const live = (b) => toMin(b.end) > toMin(now);
  const today = (b) => daysBetween(now, b.start) <= 0;
  const asked = by((b) => b.status === 'asked' && live(b));
  const hand = by((b) => b.status === 'approved' && live(b) && today(b));
  const out = state.bookings.filter((b) => b.status === 'out').sort((a, b) => toMin(a.end) - toMin(b.end));
  const later = by((b) => b.status === 'approved' && live(b) && !today(b));
  const done = state.bookings.filter((b) => b.status === 'returned').sort((a, b) => toMin(b.returnedAt || b.end) - toMin(a.returnedAt || a.end)).slice(0, 10);
  const part = (title, rows, none) => html`<h2>${title}</h2>${rows.length ? html`<ul class="desk">${rows}</ul>` : html`<p class="note">${none}</p>`}`;
  return html`<div class="wrap">
    <div class="title"><h1>At the desk</h1></div>
    ${part('Waiting for an answer', asked.map((b) => bookingRow(view, b, [button('Approve', 'approve', { id: b.id }, 'main'), button('Decline', 'decline', { id: b.id }), button('Change', 'edit-booking', { id: b.id })])), 'No new requests.')}
    ${part('Hand out today', hand.map((b) => bookingRow(view, b, [button('Hand out', 'hand-out', { id: b.id }, 'main'), button('Change', 'edit-booking', { id: b.id })])), 'Nobody is due to pick anything up.')}
    ${part('Out now', out.map((b) => bookingRow(view, b, [button('Take back', 'take-back', { id: b.id }, 'main'), button('Change', 'edit-booking', { id: b.id })], isLate(b, now) && html`<p class="late">Late since ${fmtWhen(b.end)}</p>`)), 'Everything is in.')}
    ${part('Coming up', later.map((b) => bookingRow(view, b, [button('Hand out early', 'hand-out', { id: b.id }), button('Change', 'edit-booking', { id: b.id })])), 'No approved bookings ahead.')}
    ${done.length > 0 && part('Finished', done.map((b) => html`<li><div><b>${b.who}</b>, ${linesText(b.lines)}</div><div>Back ${fmtWhen(b.returnedAt || b.end)}</div></li>`), '')}
  </div>`;
}

export function mine(view) {
  const { state, now, person, readonly } = view;
  const people = peopleOf(state);
  const all = state.bookings.filter((b) => b.who === person).sort((a, b) => toMin(a.start) - toMin(b.start));
  const with_ = all.filter((b) => b.status === 'out');
  const next = all.filter((b) => b.status === 'approved' && toMin(b.end) > toMin(now));
  const asked = all.filter((b) => b.status === 'asked' && toMin(b.end) > toMin(now));
  const no = all.filter((b) => b.status === 'declined' && toMin(b.end) > toMin(now));
  const homes = (b) => [...new Set(plannedItems(view, b).map((s) => state.items.find((i) => i.id === s.itemId)?.place).filter(Boolean))].join(' and ');
  return html`<div class="wrap">
    <div class="title"><h1>${person ? `${person}'s loans` : 'My loans'}</h1>
      <label class="pick">Your name <select id="person" data-person><option value="">Choose a name</option>
        ${people.map((p) => html`<option ${p === person && 'selected'}>${p}</option>`)}</select></label></div>
    ${!person && html`<p class="lead">Choose your name to see what you have, when it is due back, and what you can pick up next.</p>`}
    ${person && !with_.length && !next.length && !asked.length && !no.length && html`<p class="lead">Nothing right now. <a href="#borrow">Borrow something</a></p>`}
    ${with_.length > 0 && html`<h2>You have</h2><ul class="desk">${with_.map((b) => html`<li>
      <div><p class="tapes">${stillOut(b).map((id) => tape(state, state.items.find((i) => i.id === id)))}</p></div>
      <div>${isLate(b, now) ? html`<p class="late">This was due back ${fmtWhen(b.end)}</p>` : html`<p class="when">Bring it back by ${fmtWhen(b.end)}</p>`}
      <p>To ${[...new Set(stillOut(b).map((id) => state.items.find((i) => i.id === id)?.home).filter(Boolean))].join(' and ') || 'the club'}</p></div></li>`)}</ul>`}
    ${next.length > 0 && html`<h2>Ready for you</h2><ul class="desk">${next.map((b) => bookingRow(view, b, button('Cancel it', 'cancel', { id: b.id }), homes(b) && html`<p>Pick up at ${homes(b)}</p>`))}</ul>`}
    ${asked.length > 0 && html`<h2>Waiting for an answer</h2><ul class="desk">${asked.map((b) => bookingRow(view, b, button('Cancel it', 'cancel', { id: b.id })))}</ul>`}
    ${no.length > 0 && html`<h2>Not this time</h2><ul class="desk">${no.map((b) => html`<li><div>${linesText(b.lines)}</div><div>${span(b)}</div>${!readonly && html`<div class="row"><a class="btn" href="#borrow">Try another time</a></div>`}</li>`)}</ul>`}
  </div>`;
}

export function items(view) {
  const { state, now, readonly } = view;
  const add = !readonly && button('Add an item', 'edit-item', {}, 'main');
  if (!state.items.length) return html`<div class="wrap">${empty('No items yet', 'Add the things people borrow, like cameras, tents or guitars.', add)}</div>`;
  const where = (i) => {
    const loan = state.bookings.find((b) => stillOut(b).includes(i.id));
    if (loan) return isLate(loan, now) ? html`<strong class="late">Late from ${loan.who}, due ${fmtDay(loan.end)}</strong>` : `With ${loan.who} until ${fmtWhen(loan.end)}`;
    if (i.state === 'repair') return html`<strong class="late">In repair</strong>`;
    return i.place && i.place !== i.home ? html`<strong class="late">Left at ${i.place}</strong>` : i.home || 'In the club';
  };
  return html`<div class="wrap">
    <div class="title"><h1>What the club shares</h1>${add}</div>
    ${kindsOf(state).map((kind) => html`<h2>${kind}</h2><ul class="rows">${state.items.filter((i) => i.kind === kind).map((i) => html`<li>
      ${tape(state, i)}<span>${where(i)}</span>
      ${!readonly && html`<span class="row">${button('Edit', 'edit-item', { id: i.id })}</span>`}</li>`)}</ul>`)}
  </div>`;
}

