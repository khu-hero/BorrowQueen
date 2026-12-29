// Ties the pieces together: state in, markup out, clicks back into new state.

import { html } from './html.js';
import { addMin, dayOf, fmtWhen, localNow, toMin } from './time.js';
import { review as reviewOf } from './issues.js';
import { fixesFor, patchBooking } from './fixes.js';
import { freeCount, stillOut } from './planner.js';
import { KEY, createStore, load, newId, pack, unpack } from './store.js';
import { emptyClub, sampleClub } from './sample.js';
import { board } from './views/board.js';
import { badWindow, borrow, desk, items, mine } from './views/pages.js';
import { DIALOGS, sampleNote, sharedNote } from './views/dialogs.js';
import { button } from './views/parts.js';

const PAGES = { board: ['Board', board], borrow: ['Borrow', borrow], desk: ['Desk', desk], loans: ['My loans', mine], items: ['Items', items] };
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

  // The request someone is putting together on the Borrow page.
  const tomorrow = addMin(dayOf(localNow()) + 'T10:00', 1440);
  const draft = { start: tomorrow, end: addMin(tomorrow, 480), counts: {}, who: '', purpose: '' };

  const pageName = () => (PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'board');

  function render() {
    const { state } = store;
    const now = localNow();
    const page = pageName();
    const focus = document.activeElement?.id;
    const scroll = $('board-scroll')?.scrollLeft || 0;
    const view = { state, now, readonly, person, draft, review: reviewOf(state, now) };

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

  /** The Borrow form, checked again against what is free right now. */
  function sendRequest(form) {
    const { state } = store;
    const now = localNow();
    const problem = badWindow(state, now, draft);
    const lines = Object.entries(draft.counts).filter(([, n]) => n > 0).map(([kind, count]) => ({ kind, count }));
    const over = lines.find((l) => freeCount(state, now, l.kind, draft.start, draft.end) < l.count);
    const error = problem || (!lines.length && 'Choose at least one thing.') || (!draft.who.trim() && 'Add your name.') ||
      (over && `There is not enough ${over.kind.toLowerCase()} free at that time any more.`);
    if (error) {
      form.querySelector('.error').textContent = error;
      return;
    }
    person = draft.who.trim();
    const booking = { id: newId('b'), who: person, purpose: draft.purpose.trim(), start: draft.start, end: draft.end, lines, status: 'asked', given: [], back: [] };
    draft.counts = {};
    draft.purpose = '';
    commit({ ...state, bookings: [...state.bookings, booking] }, 'Request sent to the desk');
    location.hash = 'loans';
  }

  const actions = {
    undo() { store.undo(); toast('Undone'); },
    'close-dialog': () => $('dialog').close(),
    'apply-fix'({ booking, i }) {
      const fix = fixesFor(store.state, booking, localNow())[Number(i)];
      if (fix) commit(fix.next, `${fix.closes} ${fix.closes === 1 ? 'gap' : 'gaps'} closed`);
    },
    'show-fix'({ id }) {
      const el = $(id ? `fix-${id}` : 'to-sort');
      el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      el?.focus({ preventScroll: true });
    },
    'copy-fix'({ booking, i }) {
      const fix = fixesFor(store.state, booking, localNow())[Number(i)];
      if (fix) copy(fix.message);
    },
    'copy-reminder'({ id }) {
      const { state } = store;
      const b = state.bookings.find((x) => x.id === id);
      const names = stillOut(b).map((x) => state.items.find((i) => i.id === x)?.name).join(' and ');
      copy(`Hi ${b.who}, ${names} was due back ${fmtWhen(b.end)}. When can you bring it back?`);
    },
    'bring-home'({ id }) {
      const { state } = store;
      commit({ ...state, items: state.items.map((i) => (i.id === id ? { ...i, place: i.home } : i)) }, 'Back at home');
    },
    'use-time'({ start }) {
      const length = toMin(draft.end) - toMin(draft.start);
      draft.start = start;
      draft.end = addMin(start, length);
      render();
    },
    step({ kind, by }) {
      const free = freeCount(store.state, localNow(), kind, draft.start, draft.end);
      draft.counts[kind] = Math.max(0, Math.min(free, (draft.counts[kind] || 0) + Number(by)));
      render();
    },
    approve: ({ id }) => commit(patchBooking(store.state, id, { status: 'approved' }), 'Approved'),
    decline: ({ id }) => commit(patchBooking(store.state, id, { status: 'declined' }), 'Declined'),
    cancel: ({ id }) => commit({ ...store.state, bookings: store.state.bookings.filter((b) => b.id !== id) }, 'Cancelled'),
    'edit-item': (d) => open('edit-item', d),
    'edit-booking': (d) => open('edit-booking', d),
    'hand-out': (d) => open('hand-out', d),
    'take-back': (d) => open('take-back', d),
    'edit-club': () => open('edit-club'),
    remove({ list, id }) {
      $('dialog').close();
      commit({ ...store.state, [list]: store.state[list].filter((x) => x.id !== id) }, 'Deleted');
    },
    async share() {
      // A page inside another page, or a local file, has no address to send.
      const hosted = window.top === window && location.protocol.startsWith('http');
      const link = hosted ? `${location.href.split('#')[0]}#plan=${await pack(store.state)}` : '';
      open('share', { link });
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
      try { storage.setItem(KEY, JSON.stringify(mine)); } catch { return toast('This browser cannot save a copy.'); }
      location.hash = 'board';
      location.reload();
    },
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-do]');
    if (!el) return;
    const { do: name, ...data } = el.dataset;
    actions[name]?.(data, el);
  });
  document.addEventListener('change', (e) => {
    if ('window' in e.target.dataset) {
      draft.start = `${$('w-start-day').value}T${$('w-start-time').value}`;
      draft.end = `${$('w-end-day').value}T${$('w-end-time').value}`;
      render();
    }
    if ('person' in e.target.dataset) { person = e.target.value; render(); }
  });
  document.addEventListener('input', (e) => {
    if (e.target.form?.id === 'ask' && e.target.name in draft) draft[e.target.name] = e.target.value;
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'ask') return;
    e.preventDefault();
    sendRequest(e.target);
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
