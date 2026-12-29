import { count, html, list } from '../html.js';
import { daysBetween, fmtDay, fmtTime, fmtWhen, toMin } from '../time.js';
import { blockingHolds } from '../planner.js';
import { fixesFor } from '../fixes.js';
import { article, button, empty, tapeOf } from './parts.js';

export function nextShow(state, now) {
  return state.sessions
    .filter((s) => s.kind === 'show' && toMin(s.end) > toMin(now))
    .sort((a, b) => toMin(a.start) - toMin(b.start))[0];
}

function headline({ state, now, review }, todo) {
  const show = nextShow(state, now);
  const before = show ? `before ${show.title}` : 'in the plan';
  const n = review.gaps.length;
  const days = show && daysBetween(now, show.start);
  const covered = review.needed - n;
  return html`
    <h1>${n ? `${count(n, 'instrument')} missing ${before}` : show ? `Every instrument is set for ${show.title}` : 'Every rehearsal is covered'}</h1>
    <p class="lead">
      ${show && html`<strong>${days === 0 ? 'The show is today.' : days === 1 ? 'The show is tomorrow.' : `${days} days to go.`}</strong>`}
      ${covered} of ${count(review.needed, 'need')} covered across ${count(state.sessions.filter((s) => !s.packed).length, 'session')}.
    </p>
    <div class="meter" role="img" aria-label="${covered} of ${review.needed} needs covered"><i style="width:${review.needed ? (100 * covered) / review.needed : 0}%"></i></div>
    ${todo > 0 && html`<div class="row">${button(n ? 'Show the fixes' : `Show ${count(todo, 'thing')} to sort out`, 'show-fix', {}, 'main')}</div>`}`;
}

const reasonText = ({ gear, code, session, hold, players }) =>
  ({
    ask: `${gear.name} belongs to ${gear.owner}, who has not been asked`,
    private: `${gear.owner} keeps ${gear.name} for themselves`,
    overdue: `${gear.name} was due back from ${hold?.who}`,
    held: `${hold?.who} has ${gear.name}`,
    busy: `${gear.name} is in use at ${session?.title}, ${session && fmtTime(session.start)}`,
    here: `${players && list(players)} already ${players?.length > 1 ? 'use' : 'uses'} ${gear.name} here`,
    travel: `${gear.name} cannot get here in time from ${session?.title}`,
    free: `${gear.name} is free`,
  })[code];

function gapCard(view, { session, slots }) {
  const { state, now, readonly } = view;
  const fixes = readonly ? [] : fixesFor(state, session.id, now);
  const reasons = [...new Set(slots.flatMap((s) => s.reasons.map((r) => reasonText(r))))];
  const none = [...new Set(slots.filter((s) => !s.reasons.length).map((s) => s.type))];
  return html`
    <article class="card" id="fix-${session.id}" tabindex="-1">
      <h3>${session.title}</h3>
      <p class="when">${fmtWhen(session.start)}, ${session.place}</p>
      <ul class="missing">${slots.map((s) => html`<li><b>No ${s.type.toLowerCase()}</b> for ${list(s.players)}</li>`)}</ul>
      <p class="why">${none.map((t) => html`The club has no ${t.toLowerCase()} on its list. `)}${reasons.map((r) => html`${r}. `)}</p>
      ${!readonly && (fixes.length
        ? html`<ul class="fixes">${fixes.map((f, i) => html`
            <li>
              <p><b>${f.title}</b><br>Closes ${count(f.closes, 'gap')}${f.leavesHere ? `, ${f.leavesHere} left here` : ''}</p>
              <div class="row">
                ${button(f.confirm || 'Move it', 'apply-fix', { session: session.id, i }, 'main')}
                ${button('Copy message', 'copy-fix', { session: session.id, i })}
              </div>
            </li>`)}</ul>`
        : html`<p class="why">No single change inside the club covers this. Add an instrument that you can borrow or rent.</p>
            <div class="row">${button('Add gear', 'edit-gear', { type: slots[0].type }, 'main')}</div>`)}
    </article>`;
}

function otherCards({ state, review, readonly }) {
  const gearName = (id) => state.gear.find((g) => g.id === id)?.name;
  return [
    ...review.overdue.map((h) => html`
      <article class="card">
        <h3>${gearName(h.gearId)} is late</h3>
        <p class="when">${h.who} had it until ${fmtWhen(h.end)}</p>
        <p class="why">The plan does not count on it until someone says it is back.</p>
        ${!readonly && html`<div class="row">${button('It is back', 'hold-back', { id: h.id }, 'main')}${button('Change the date', 'edit-hold', { id: h.id })}</div>`}
      </article>`),
    ...review.unseen.map(({ gear, slot }) => html`
      <article class="card">
        <h3>Where is ${gear.name}?</h3>
        <p class="when">Last with ${slot.players.at(-1)} at ${slot.session.place}, ${fmtDay(slot.session.end)}</p>
        <p class="why">Nobody has checked it in since ${slot.session.title}.</p>
        ${!readonly && html`<div class="row">
          ${button('It is back', 'check-in', { session: slot.session.id, gear: gear.id }, 'main')}
          ${button('Someone has it', 'edit-hold', { gear: gear.id, who: slot.players.at(-1) })}</div>`}
      </article>`),
    ...review.clashes.map((c) => html`
      <article class="card">
        <h3>${c.kind === 'place' ? `${c.place} is booked twice` : c.kind === 'people' ? `${list(c.people)} booked twice` : `${c.gear?.name} is promised twice`}</h3>
        ${c.kind === 'hold'
          ? html`<p class="why">${c.a.who} until ${fmtWhen(c.a.end)}, and ${c.b.who} from ${fmtWhen(c.b.start)}.</p>`
          : html`<p class="why">${c.a.title} and ${c.b.title} overlap on ${fmtDay(c.a.start)}.</p>`}
        ${!readonly && c.kind !== 'hold' && html`<div class="row">${button(`Change ${c.b.title}`, 'edit-session', { id: c.b.id }, 'main')}</div>`}
        ${!readonly && c.kind === 'hold' && html`<div class="row">${button(`Change ${c.b.who}'s dates`, 'edit-hold', { id: c.b.id }, 'main')}</div>`}
      </article>`),
  ];
}

function table({ state, now, review }) {
  const sessions = state.sessions.filter((s) => !s.packed).sort((a, b) => toMin(a.start) - toMin(b.start));
  const slots = review.plan.slots.filter((s) => !s.past);
  const types = [...new Set([...state.gear.map((g) => g.type), ...slots.map((s) => s.type)])];
  const at = (gearId, session) => slots.find((s) => s.gearId === gearId && s.session === session);

  const cell = (gear, session) => {
    const slot = at(gear.id, session);
    if (slot) return html`<td><span class="tape ${tapeOf(state, gear.type)}">${slot.players.join(', then ')}</span></td>`;
    const [hold] = blockingHolds(state, gear, session, [], now);
    return hold ? html`<td><span class="out">with ${hold.who}</span></td>` : html`<td></td>`;
  };

  return html`
    <div class="scroll" id="board-scroll" tabindex="0" role="region" aria-label="Instrument plan">
      <table class="board">
        <thead><tr><th scope="col">Instrument</th>
          ${sessions.map((s) => html`<th scope="col" class="${s.kind}">
            <b>${fmtDay(s.start)}</b>${fmtTime(s.start)}<span>${s.title}</span><span>${s.place}</span></th>`)}</tr></thead>
        ${types.map((type) => {
          const lost = sessions.map((s) => slots.filter((x) => x.session === s && x.type === type && !x.gearId));
          return html`<tbody>
            <tr class="group"><th scope="colgroup" colspan="${sessions.length + 1}"><span>${type}</span></th></tr>
            ${state.gear.filter((g) => g.type === type).map((g) => html`<tr><th scope="row">${g.name}</th>${sessions.map((s) => cell(g, s))}</tr>`)}
            ${lost.some((l) => l.length) && html`<tr class="lost"><th scope="row">Missing</th>
              ${lost.map((l, i) => html`<td>${l.map((x) => html`<button type="button" class="gap" data-do="show-fix" data-id="${sessions[i].id}" aria-label="No ${type.toLowerCase()} for ${list(x.players)} at ${sessions[i].title}, ${fmtDay(sessions[i].start)}. Show the fixes.">${x.players.join(', then ')}</button>`)}</td>`)}</tr>`}
          </tbody>`;
        })}
      </table>
    </div>`;
}

export function board(view) {
  const { state, review, readonly } = view;
  if (!state.gear.length || !state.songs.length || !state.sessions.length) {
    const step = !state.gear.length
      ? ['List your instruments', 'Start with what the club owns, then add the ones people bring.', 'Add gear', 'edit-gear']
      : !state.songs.length
        ? ['Add your songs', 'For each song, say who plays and what they need.', 'Add a song', 'edit-song']
        : ['Add your rehearsals and the show', 'Pick the songs, and the instruments follow from them.', 'Add a session', 'edit-session'];
    return html`<div class="wrap">${empty(step[0], step[1], !readonly && button(step[2], step[3], {}, 'main'))}</div>`;
  }
  const cards = [...otherCards(view), ...review.gapsBySession.map((g) => gapCard(view, g))];
  return html`
    <section class="hero"><div class="wrap">${headline(view, cards.length)}</div></section>
    <div class="wrap">
      ${table(view)}
      <p class="note">Each strip of tape is an instrument at a session, with the people who play it.
        “Mina, then Jo” is one instrument used in turn, because they play in different songs.
        ${review.plan.exact ? '' : 'This club is very large, so the plan may not be the best possible one.'}</p>
      ${cards.length ? html`<h2 id="to-sort" tabindex="-1">${count(cards.length, 'thing')} to sort out</h2><div class="cards">${cards}</div>` : ''}
    </div>`;
}
