import { count, counted, html } from '../html.js';
import { addMin, dayOf, fmtDay, fmtTime, fmtWhen, toMin } from '../time.js';
import { isLate } from '../planner.js';
import { fixesFor } from '../fixes.js';
import { button, empty, kindsOf, tapeOf } from './parts.js';

const DAYS = 10;

function headline({ state, review }, todo) {
  const { late, short, outIds, asked } = review;
  const broken = state.items.filter((i) => i.state !== 'ok').length;
  const inside = state.items.length - outIds.size - broken;
  const title = short.length
    ? `${count(short.length, 'booking')} will come up short`
    : late.length ? `${count(late.length, 'loan')} should be back by now` : 'Every booking is covered';
  return html`
    <h1>${title}</h1>
    <p class="lead">${count(inside, 'item')} in, ${outIds.size} out, ${broken} in repair. ${asked.length ? html`<strong>${count(asked.length, 'request')} waiting for an answer.</strong>` : ''}</p>
    <div class="row">${todo > 0 && button('Show what to fix', 'show-fix', {}, 'main')}<a class="btn" href="#borrow">Borrow something</a></div>`;
}

const reasonText = ({ code, item, booking, count: n }, kind) =>
  ({
    late: `${item?.name} was due back from ${booking?.who}`,
    out: `${booking?.who} has ${item?.name} until ${booking && fmtWhen(booking.end)}`,
    repair: `${item?.name} is in repair`,
    booked: `${booking?.who} has booked ${n && counted(n, kind)}`,
  })[code];

function shortCard({ state, now, readonly }, { booking, missing }) {
  const fixes = readonly ? [] : fixesFor(state, booking.id, now);
  return html`
    <article class="card" id="fix-${booking.id}" tabindex="-1">
      <h3>${booking.who}: ${booking.purpose || 'booking'}</h3>
      <p class="when">${fmtWhen(booking.start)} to ${fmtWhen(booking.end)}</p>
      <ul class="missing">${missing.map((m) => html`<li><b>${counted(m.count, m.kind)} short</b> of ${booking.lines.find((l) => l.kind === m.kind)?.count}</li>`)}</ul>
      <p class="why">${missing.flatMap((m) => m.reasons.map((r) => reasonText(r, m.kind))).map((t) => html`${t}. `)}
        ${missing.some((m) => !state.items.some((i) => i.kind === m.kind)) && 'The club no longer has this on its list.'}</p>
      ${!readonly && (fixes.length
        ? html`<ul class="fixes">${fixes.map((f, i) => html`
            <li>
              <p><b>${f.title}</b><br>Closes ${count(f.closes, 'gap')}${f.leavesHere ? `, ${f.leavesHere} left here` : ''}</p>
              <div class="row">
                ${button(f.confirm, 'apply-fix', { booking: booking.id, i }, 'main')}
                ${button('Copy message', 'copy-fix', { booking: booking.id, i })}
              </div>
            </li>`)}</ul>`
        : html`<p class="why">No single change covers this.</p><div class="row">${button('Change the booking', 'edit-booking', { id: booking.id }, 'main')}</div>`)}
    </article>`;
}

function otherCards({ state, review, readonly }) {
  const nameOf = (id) => state.items.find((i) => i.id === id)?.name;
  return [
    ...review.late.map((b) => html`
      <article class="card" id="fix-${b.id}" tabindex="-1">
        <h3>${b.given.filter((id) => !b.back.includes(id)).map(nameOf).join(' and ')} is late</h3>
        <p class="when">${b.who} had it until ${fmtWhen(b.end)}</p>
        <p class="why">Nothing new is planned on it until it is back.</p>
        ${!readonly && html`<div class="row">${button('Take it back', 'take-back', { id: b.id }, 'main')}${button('Give more time', 'edit-booking', { id: b.id })}${button('Copy reminder', 'copy-reminder', { id: b.id })}</div>`}
      </article>`),
    ...review.stray.map((i) => html`
      <article class="card">
        <h3>${i.name} is not at home</h3>
        <p class="when">Last seen: ${i.place}</p>
        <p class="why">Its place: ${i.home || 'not set'}.</p>
        ${!readonly && html`<div class="row">${button('It is home now', 'bring-home', { id: i.id }, 'main')}</div>`}
      </article>`),
  ];
}

const short = (t) => fmtTime(t).replace(':00', '');

/** What to write on the tape for one day of a booking. */
function hours(b, day) {
  const starts = dayOf(b.start) === day;
  const ends = dayOf(b.end) === day;
  if (starts && ends) return `${short(b.start)} to ${short(b.end)}`;
  return starts ? `from ${short(b.start)}` : ends ? `until ${short(b.end)}` : '';
}

function table({ state, now, review }) {
  const today = dayOf(now) + 'T00:00';
  const days = Array.from({ length: DAYS }, (_, i) => addMin(today, i * 1440));
  const covers = (slot, day) => {
    const from = toMin(day);
    const end = slot.out && isLate(slot.booking, now) ? Infinity : toMin(slot.booking.end);
    return toMin(slot.booking.start) < from + 1440 && end > from;
  };
  const strip = (slot, day) => {
    const b = slot.booking;
    if (slot.out && isLate(b, now)) return html`<span class="strip is-late">${b.who}<small>${toMin(day) <= toMin(now) ? 'late' : 'not back yet'}</small></span>`;
    return html`<span class="strip ${tapeOf(state, slot.kind)} is-${b.status}">${b.who}<small>${[b.status === 'asked' ? 'asked' : '', hours(b, dayOf(day))].filter(Boolean).join(', ')}</small></span>`;
  };
  const { slots } = review.plan;
  const kinds = [...new Set([...kindsOf(state), ...slots.map((s) => s.kind)])].filter(Boolean);
  return html`
    <div class="scroll" id="board-scroll" tabindex="0" role="region" aria-label="Who has what">
      <table class="board">
        <thead><tr><th scope="col">Item</th>${days.map((d, i) => html`<th scope="col" class="${i === 0 && 'today'}"><b>${i === 0 ? 'Today' : fmtDay(d).split(', ')[0]}</b>${fmtDay(d).split(', ')[1]}</th>`)}</tr></thead>
        ${kinds.map((kind) => {
          const lost = slots.filter((s) => s.kind === kind && !s.itemId && days.some((d) => covers(s, d)));
          return html`<tbody>
            <tr class="group"><th scope="colgroup" colspan="${DAYS + 1}"><span>${kind}</span></th></tr>
            ${state.items.filter((i) => i.kind === kind).map((item) => html`<tr><th scope="row">${item.name}</th>${days.map((d) => html`<td>${
              item.state === 'repair' ? html`<span class="out">in repair</span>` : slots.filter((s) => s.itemId === item.id && covers(s, d)).map((s) => strip(s, d))}</td>`)}</tr>`)}
            ${lost.length > 0 && html`<tr class="lost"><th scope="row">Short</th>${days.map((d) => html`<td>${lost.filter((s) => covers(s, d)).map((s) => html`
              <button type="button" class="gap" data-do="show-fix" data-id="${s.booking.id}" aria-label="${kind} missing for ${s.booking.who} on ${fmtDay(d)}. Show the fixes.">${s.booking.who}</button>`)}</td>`)}</tr>`}
          </tbody>`;
        })}
      </table>
    </div>`;
}

export function board(view) {
  const { state, review, readonly } = view;
  if (!state.items.length) {
    return html`<div class="wrap">${empty('What does your club share?', 'Add the things people borrow, like cameras, tents or guitars.', !readonly && button('Add an item', 'edit-item', {}, 'main'))}</div>`;
  }
  const cards = [...otherCards(view), ...review.short.map((s) => shortCard(view, s))];
  return html`
    <section class="hero"><div class="wrap">${headline(view, cards.length)}</div></section>
    <div class="wrap">
      ${table(view)}
      <p class="note">People book a kind, like two tents, and the plan picks which ones. A pale strip is a request that nobody has answered yet.
        ${review.plan.exact ? '' : 'This club is very busy, so the plan may not be the best possible one.'}</p>
      ${cards.length ? html`<h2 id="to-sort" tabindex="-1">${count(cards.length, 'thing')} to fix</h2><div class="cards">${cards}</div>` : ''}
    </div>`;
}

