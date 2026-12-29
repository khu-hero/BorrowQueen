// Fixes are never guessed. Each candidate is applied to a copy of the club, the whole
// plan is worked out again, and only changes that really close gaps are offered.

import { addMin, dayOf, fmtDay, fmtTime, fmtWhen, toMin } from './time.js';
import { plan } from './planner.js';
import { clashesOf, gapScore, gapsOf, reasonsFor } from './issues.js';

const EFFORT = { returned: 0, ask: 1, early: 2, move: 3 };
const HALF_HOURS = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [n * 30, n * -30]);
const DAYS = [1, 2, 3].flatMap((n) => [n * 1440, n * -1440]);

const change = (state, list, id, patch) => ({
  ...state,
  [list]: state[list].map((x) => (x.id === id ? { ...x, ...patch } : x)),
});

export function moveSession(state, session, minutes) {
  return change(state, 'sessions', session.id, {
    start: addMin(session.start, minutes),
    end: addMin(session.end, minutes),
  });
}

function reasonable(session, minutes, now) {
  const start = addMin(session.start, minutes);
  const end = addMin(session.end, minutes);
  return (
    toMin(start) > toMin(now) &&
    start.slice(11) >= '09:00' &&
    dayOf(end) === dayOf(start) &&
    end.slice(11) <= '23:00'
  );
}

function moves(state, session, now) {
  if (session.kind === 'show') return [];
  const show = state.sessions.find((s) => s.kind === 'show' && toMin(s.start) > toMin(session.start));
  return [...HALF_HOURS, ...DAYS]
    .filter((m) => reasonable(session, m, now))
    .filter((m) => !show || toMin(session.end) + m <= toMin(show.start))
    .map((minutes) => {
      const start = addMin(session.start, minutes);
      const sameDay = dayOf(start) === dayOf(session.start);
      return {
        kind: 'move',
        size: Math.abs(minutes),
        sessionId: session.id,
        title: `Move ${session.title} to ${sameDay ? fmtTime(start) : fmtWhen(start)}`,
        message: `Hi everyone, could we move ${session.title} from ${fmtWhen(session.start)} to ${fmtWhen(start)}? That way every instrument is free.`,
        next: moveSession(state, session, minutes),
      };
    });
}

/** Up to three changes that close gaps in one session, the most useful first. */
export function fixesFor(state, sessionId, now, limit = 3) {
  const before = plan(state, now);
  const slots = gapsOf(before).filter((s) => s.session.id === sessionId);
  if (!slots.length) return [];
  const session = slots[0].session;
  const clashCount = clashesOf(state, now).length;
  const seen = new Set();
  const candidates = [];
  const rivals = new Set();

  for (const slot of slots) {
    for (const { gear, code, hold, session: rival } of reasonsFor(state, before, slot, now)) {
      if (rival && rival.kind !== 'show' && !rival.packed) rivals.add(rival);
      if (seen.has(gear.id)) continue;
      if (code === 'ask') {
        seen.add(gear.id);
        candidates.push({
          kind: 'ask',
          size: 0,
          title: `Ask ${gear.owner} to lend ${gear.name}`,
          confirm: `${gear.owner} said yes`,
          message: `Hi ${gear.owner}, could we borrow ${gear.name} for ${session.title}? It is ${fmtWhen(session.start)} to ${fmtTime(session.end)} at ${session.place}, and ${slot.players.join(' and ')} would play it.`,
          next: { ...state, loans: [...state.loans, { gearId: gear.id, sessionId }] },
        });
      }
      if (code === 'overdue') {
        seen.add(gear.id);
        candidates.push({
          kind: 'returned',
          size: 0,
          title: `Get ${gear.name} back from ${hold.who}`,
          confirm: 'It is back',
          message: `Hi ${hold.who}, ${gear.name} was due back ${fmtWhen(hold.end)}. Could you bring it back before ${fmtWhen(session.start)}? ${slot.players.join(' and ')} need it for ${session.title}.`,
          next: change(state, 'holds', hold.id, { returned: true }),
        });
      }
      if (code === 'held' && toMin(hold.start) < toMin(session.start)) {
        seen.add(gear.id);
        candidates.push({
          kind: 'early',
          size: 0,
          title: `Ask ${hold.who} to bring ${gear.name} back by ${fmtWhen(session.start)}`,
          confirm: `${hold.who} said yes`,
          message: `Hi ${hold.who}, could you bring ${gear.name} back by ${fmtWhen(session.start)} instead of ${fmtDay(hold.end)}? ${slot.players.join(' and ')} need it for ${session.title}.`,
          next: change(state, 'holds', hold.id, { end: session.start }),
        });
      }
    }
  }

  const startScore = gapScore(before);
  const quick = (fix) => {
    const score = gapScore(plan(fix.next, now, { gapsOnly: true }));
    return score < startScore && clashesOf(fix.next, now).length <= clashCount ? { ...fix, score } : null;
  };
  const inFull = (fix) => {
    const after = plan(fix.next, now);
    const score = gapScore(after);
    if (score >= startScore) return null;
    const left = gapsOf(after);
    return {
      ...fix,
      score,
      closes: gapsOf(before).length - left.length,
      leavesHere: left.filter((s) => s.session.id === sessionId).length,
    };
  };

  const good = candidates.map(quick).filter(Boolean);
  // One move per session is enough: the one that closes most, then the smallest shift.
  for (const s of [session, ...rivals]) {
    const [best] = moves(state, s, now).map(quick).filter(Boolean).sort((a, b) => a.score - b.score || a.size - b.size);
    if (best) good.push(best);
  }
  return good
    .sort((a, b) => a.score - b.score || EFFORT[a.kind] - EFFORT[b.kind] || a.size - b.size)
    .slice(0, limit)
    .map(inFull)
    .filter(Boolean);
}
