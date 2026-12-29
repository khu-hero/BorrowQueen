// Ties the pieces together: state in, markup out, clicks back into new state.

import { html } from './html.js';
import { localNow, dayOf } from './time.js';
import { review as reviewOf } from './issues.js';
import { fixesFor } from './fixes.js';
import { createStore, load, pack, unpack } from './store.js';
import { emptyClub, sampleClub } from './sample.js';
import { board } from './views/board.js';
import { gear, mylist, rehearsals, songs } from './views/lists.js';
import { DIALOGS, partRow, sampleNote, sharedNote } from './views/dialogs.js';
import { button } from './views/parts.js';

const PAGES = { board: ['Board', board], rehearsals: ['Rehearsals', rehearsals], mylist: ['My list', mylist], songs: ['Songs', songs], gear: ['Gear', gear] };
const $ = (id) => document.getElementById(id);

let storage = null;
try { storage = window.localStorage; storage.getItem('x'); } catch { storage = null; }

const start = async () => {
  const code = location.hash.match(/^#plan=([\w-]+)$/)?.[1];
  const shared = code ? await unpack(code) : null;
  let readonly = Boolean(shared);
  let person = '';
  const store = createStore(shared || load(storage) || sampleClub(localNow()), readonly ? null : storage);
  let editing = null;

  const pageName = () => (PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'board');

  function render() {
    const { state } = store;
    const now = localNow();
    const page = pageName();
    const focus = document.activeElement?.id;
    const scroll = $('board-scroll')?.scrollLeft || 0;
    const view = { state, now, readonly, person, review: reviewOf(state, now) };

    $('nav').innerHTML = html`${Object.entries(PAGES).map(([key, [label]]) => html`<a href="#${key}" ${key === page && html`aria-current="page"`}>${label}</a>`)}`;
    $('tools').innerHTML = readonly ? '' : html`
      ${store.canUndo && button('Undo', 'undo')}${button('Share', 'share')}${button('Settings', 'edit-club')}`;
    $('main').innerHTML = html`${readonly ? sharedNote(state) : state.sample ? sampleNote() : ''}${PAGES[page][1](view)}`;

    document.title = `${PAGES[page][0]} · BorrowQueen`;
    if ($('board-scroll')) $('board-scroll').scrollLeft = scroll;
    if (focus && $(focus) && focus !== 'main') $(focus).focus({ preventScroll: true });
    return view;
  }

  function toast(message, undo = false) {
    $('toast').innerHTML = html`<span>${message}</span>${undo && button('Undo', 'undo')}`;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => ($('toast').innerHTML = ''), 7000);
  }

  function commit(next, message) {
    store.commit(next);
    toast(message, true);
  }

  function open(name, data = {}) {
    editing = DIALOGS[name](store.state, localNow(), data);
    $('dialog').innerHTML = editing.markup;
    if (!$('dialog').open) $('dialog').showModal();
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied');
    } catch {
      open('copy-by-hand', { text });
      $('hand-copy').select();
    }
  }

  /** Anything that pointed at a removed row goes with it. */
  function without(state, list, id) {
    const next = { ...state, [list]: state[list].filter((x) => x.id !== id) };
    if (list === 'gear') {
      next.holds = state.holds.filter((h) => h.gearId !== id);
      next.loans = state.loans.filter((l) => l.gearId !== id);
    }
    if (list === 'sessions') next.loans = state.loans.filter((l) => l.sessionId !== id);
    if (list === 'songs') next.sessions = state.sessions.map((s) => ({ ...s, songIds: s.songIds.filter((x) => x !== id) }));
    return next;
  }

  const actions = {
    undo() { store.undo(); toast('Undone'); },
    'close-dialog': () => $('dialog').close(),
    'apply-fix'({ session, i }) {
      const fix = fixesFor(store.state, session, localNow())[Number(i)];
      if (fix) commit(fix.next, `${fix.closes} ${fix.closes === 1 ? 'gap' : 'gaps'} closed`);
    },
    'show-fix'({ id }) {
      const el = $(id ? `fix-${id}` : 'to-sort');
      el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      el?.focus({ preventScroll: true });
    },
    'copy-fix'({ session, i }) {
      const fix = fixesFor(store.state, session, localNow())[Number(i)];
      if (fix) copy(fix.message);
    },
    'hold-back'({ id }) {
      const { state } = store;
      commit({ ...state, holds: state.holds.map((h) => (h.id === id ? { ...h, returned: true } : h)) }, 'Marked as back');
    },
    'check-in': ({ session, gear: id }) => check(session, id, true),
    'edit-session': (d) => open('edit-session', d),
    'edit-song': (d) => open('edit-song', d),
    'edit-gear': (d) => open('edit-gear', d),
    'edit-hold': (d) => open('edit-hold', d),
    'edit-club': () => open('edit-club'),
    remove({ list, id }) { $('dialog').close(); commit(without(store.state, list, id), 'Deleted'); },
    'add-part'() {
      $('parts').insertAdjacentHTML('beforeend', partRow());
      $('parts').lastElementChild.querySelector('input').focus();
    },
    'remove-part': (_, el) => el.closest('.part').remove(),
    async share() {
      // A page inside another page, or a local file, has no address to send.
      const hosted = window.top === window && location.protocol.startsWith('http');
      const link = hosted ? `${location.href.split('#')[0]}#plan=${await pack(store.state)}` : '';
      open('share', { link, review: reviewOf(store.state, localNow()) });
    },
    'copy-field'({ from }) { copy($(from).value); },
    'start-empty'() { $('dialog').close(); commit(emptyClub(), 'Started an empty club'); location.hash = 'board'; },
    'start-sample'() { $('dialog').close(); commit(sampleClub(localNow()), 'Loaded the sample club'); location.hash = 'board'; },
    adopt() {
      // Write over the saved club only after someone chose to.
      const mine = { ...store.state, sample: false };
      if (load(storage) && !load(storage).sample && !actions.adopt.sure) {
        actions.adopt.sure = true;
        return toast('You already have a club in this browser. Press again to replace it.');
      }
      try { storage.setItem('borrowqueen.club.v1', JSON.stringify(mine)); } catch { return toast('This browser cannot save a copy.'); }
      location.hash = 'board';
      location.reload();
    },
  };

  function check(session, id, on) {
    const { state } = store;
    const items = { ...state.checks[session], [id]: on };
    if (!on) delete items[id];
    commit({ ...state, checks: { ...state.checks, [session]: items } }, on ? 'Checked in' : 'Not checked in');
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (!el) return;
    const { do: name, ...data } = el.dataset;
    actions[name]?.(data, el);
  });
  document.addEventListener('change', (e) => {
    const { check: session, gear: id } = e.target.dataset;
    if (session) check(session, id, e.target.checked);
    if ('person' in e.target.dataset) { person = e.target.value; render(); }
  });
  $('dialog').addEventListener('submit', (e) => {
    e.preventDefault();
    const next = editing.read(new FormData(e.target));
    if (typeof next === 'string') {
      e.target.querySelector('.error').textContent = next;
      return;
    }
    $('dialog').close();
    if (next !== store.state) commit(next, 'Saved');
  });
  addEventListener('hashchange', () => {
    if (/^#plan=/.test(location.hash)) return location.reload();
    render();
    $('main').focus({ preventScroll: true });
    scrollTo(0, 0);
  });

  store.subscribe(render);
  render();

  // Keep "today" right on a phone that stays open overnight, but never redraw under an open form.
  let day = dayOf(localNow());
  setInterval(() => {
    if (dayOf(localNow()) !== day && !$('dialog').open) { day = dayOf(localNow()); render(); }
  }, 60_000);
};

start();
