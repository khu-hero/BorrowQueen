// Ties the pieces together: state in, markup out, clicks back into new state.
// The club lives either in this browser or online. Both stores have the same methods.

import { html } from './html.js';
import { addMin, dayOf, fmtWhen, localNow, toMin } from './time.js';
import { review as reviewOf } from './issues.js';
import { fixesFor, patchBooking } from './fixes.js';
import { freeCount, stillOut } from './planner.js';
import { KEY, createStore, load, pack, unpack } from './store.js';
import { WORDS, createServer, makeLink, memberKeyOf, openLive, parseLink } from './live.js';
import { SERVER } from './config.js';
import { emptyClub, sampleClub } from './sample.js';
import { board } from './views/board.js';
import { badWindow, borrow, desk, items, mine } from './views/pages.js';
import { DIALOGS, goneNote, sampleNote, sharedNote } from './views/dialogs.js';
import { button } from './views/parts.js';

const PAGES = { board: ['Board', board], borrow: ['Borrow', borrow], desk: ['Desk', desk], loans: ['My loans', mine], items: ['Items', items] };
const LIVE_KEY = 'borrowqueen.live.v1';
const TOKENS_KEY = 'borrowqueen.requests.v1';
const $ = (id) => document.getElementById(id);

let storage = null;
try { storage = window.localStorage; storage.getItem('x'); } catch { storage = null; }
const readJson = (key) => { try { return JSON.parse(storage.getItem(key)); } catch { return null; } };
const writeJson = (key, value) => { try { storage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };

const server = SERVER.url ? createServer(SERVER) : null;
/** What lets this phone take back the requests it sent. */
const tokens = {
  get: (id) => readJson(TOKENS_KEY)?.[id],
  set: (id, token) => writeJson(TOKENS_KEY, { ...readJson(TOKENS_KEY), [id]: token }),
};

const start = async () => {
  let store;
  let copy = false; // looking at a read-only copy from a link
  let person = '';
  let editing = null;
  let waiting = false; // a redraw that waits until someone has finished typing a date

  const localStore = () => createStore(load(storage) || sampleClub(localNow()), storage);
  function use(next) {
    store?.close?.();
    store = next;
    store.subscribe(() => store === next && render());
  }

  // The request someone is putting together on the Borrow page.
  const tomorrow = addMin(dayOf(localNow()) + 'T10:00', 1440);
  const draft = { start: tomorrow, end: addMin(tomorrow, 480), counts: {}, who: '', purpose: '' };

  const pageName = () => {
    const name = location.hash.slice(1);
    return PAGES[name] && (name !== 'desk' || store.role === 'desk') ? name : 'board';
  };

  function render() {
    const active = document.activeElement;
    waiting = active?.dataset?.window !== undefined;
    if (waiting) return;
    const { state } = store;
    const now = localNow();
    const page = pageName();
    const focus = active?.id;
    const caret = active?.form?.id === 'ask' ? [active.selectionStart, active.selectionEnd] : null;
    const scroll = $('board-scroll')?.scrollLeft || 0;
    const view = {
      state, now, person, draft, review: reviewOf(state, now),
      readonly: copy || store.role !== 'desk' || Boolean(store.gone), // may not run the desk
      canAsk: !copy && !store.gone,
      canCancel: (b) => !copy && !store.gone && store.canCancel(b),
    };

    $('nav').innerHTML = html`${Object.entries(PAGES).filter(([key]) => key !== 'desk' || store.role === 'desk').map(([key, [label]]) =>
      html`<a href="#${key}" ${key === page && html`aria-current="page"`}>${label}</a>`)}`;
    $('tools').innerHTML = html`
      ${store.live && html`<span class="chip ${!store.online && 'off'}" role="status">${store.online ? 'Live' : 'Offline'}</span>`}
      ${view.canAsk && store.canUndo && button('Undo', 'undo')}${view.canAsk && button('Share', 'share')}${!view.readonly && button('Settings', 'edit-club')}`;
    const note = copy ? sharedNote(state) : store.gone ? goneNote() : state.sample && !store.live ? sampleNote() : '';
    $('main').innerHTML = html`${note}${PAGES[page][1](view)}`;

    document.title = `${PAGES[page][0]} · BorrowQueen`;
    if ($('board-scroll')) $('board-scroll').scrollLeft = scroll;
    if (focus && $(focus) && focus !== 'main') {
      $(focus).focus({ preventScroll: true });
      if (caret) $(focus).setSelectionRange?.(...caret);
    }
  }

  function toast(message, undo = false) {
    $('toast').innerHTML = html`<span>${message}</span>${undo && button('Undo', 'undo')}`;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => ($('toast').innerHTML = ''), 7000);
  }

  /** Run work that may take a moment or fail, in the order it was asked for. Says whether it worked. */
  let queue = Promise.resolve();
  let running = 0;
  function attempt(work, message, undo = false) {
    document.body.classList.toggle('saving', ++running > 0);
    queue = queue.then(async () => {
      try {
        await work();
        if (message) toast(message, undo);
        return true;
      } catch (e) {
        toast(WORDS[e.message] || e.message);
        render();
        return false;
      } finally {
        document.body.classList.toggle('saving', --running > 0);
      }
    });
    return queue;
  }

  /** `change` may run again on a newer club, so it must not remember the old one. */
  const commit = (change, message) => attempt(() => store.commit((s) => {
    try { return change(s); } catch { return null; } // what it wanted to change is gone
  }), message, true);

  function open(name, data = {}) {
    editing = { name, data };
    $('dialog').innerHTML = DIALOGS[name](store.state, localNow(), data).markup;
    if (!$('dialog').open) $('dialog').showModal();
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied');
    } catch {
      open('copy-by-hand', { text });
      $('hand-copy').select();
    }
  }

  /** The Borrow form, checked against what is free right now, and again if the club changes on the way. */
  async function sendRequest(form) {
    if (running) return;
    const lines = Object.entries(draft.counts).filter(([, n]) => n > 0).map(([kind, count]) => ({ kind, count }));
    const booking = { who: draft.who.trim(), purpose: draft.purpose.trim(), start: draft.start, end: draft.end, lines };
    const check = (state) => {
      const now = localNow();
      const problem = badWindow(state, now, booking);
      const over = !problem && lines.find((l) => freeCount(state, now, l.kind, booking.start, booking.end) < l.count);
      return problem || (!lines.length && 'Choose at least one thing.') || (!booking.who && 'Add your name.') ||
        (over && `There is not enough ${over.kind.toLowerCase()} free at that time any more.`) || '';
    };
    const problem = check(store.state);
    if (problem) {
      form.querySelector('.error').textContent = problem;
      return;
    }
    if (!await attempt(() => store.ask(booking, check), 'Request sent to the desk')) return;
    person = booking.who;
    draft.counts = {};
    draft.purpose = '';
    location.hash = 'loans';
  }

  const base = () => location.href.split('#')[0];
  // A page inside another page, or a local file, has no address to send.
  const hosted = window.top === window && location.protocol.startsWith('http');

  async function join({ id, key }) {
    use(await openLive(server, { id, key }, tokens));
    writeJson(LIVE_KEY, { id, key, role: store.role });
  }
  function leave() {
    writeJson(LIVE_KEY, null);
    use(localStore());
    $('dialog').close();
    location.hash = 'board';
    render();
  }

  /** Two people can be at the desk. The first answer counts, and the other person is told. */
  const answer = (s, id, status) => (s.bookings.find((b) => b.id === id)?.status === 'asked' ? patchBooking(s, id, { status }) : null);
  const fixAt = (booking, i) => fixesFor(store.state, booking, localNow())[Number(i)];

  const actions = {
    undo: () => attempt(() => store.undo(), 'Undone'),
    'close-dialog': () => $('dialog').close(),
    'apply-fix'({ booking, i }) {
      const fix = fixAt(booking, i);
      if (!fix) return;
      const again = (s) => fixesFor(s, booking, localNow()).find((f) => f.title === fix.title).next;
      commit(again, `${fix.closes} ${fix.closes === 1 ? 'gap' : 'gaps'} closed`);
    },
    'show-fix'({ id }) {
      const el = $(id ? `fix-${id}` : 'to-sort');
      el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      el?.focus({ preventScroll: true });
    },
    'copy-fix'({ booking, i }) {
      const fix = fixAt(booking, i);
      if (fix) copyText(fix.message);
    },
    'copy-reminder'({ id }) {
      const { state } = store;
      const b = state.bookings.find((x) => x.id === id);
      const names = stillOut(b).map((x) => state.items.find((i) => i.id === x)?.name).join(' and ');
      copyText(`Hi ${b.who}, ${names} was due back ${fmtWhen(b.end)}. When can you bring it back?`);
    },
    'bring-home': ({ id }) => commit((s) => ({ ...s, items: s.items.map((i) => (i.id === id ? { ...i, place: i.home } : i)) }), 'Back at home'),
    'use-time'({ start: from }) {
      const length = toMin(draft.end) - toMin(draft.start);
      draft.start = from;
      draft.end = addMin(from, length);
      render();
    },
    step({ kind, by }) {
      const free = freeCount(store.state, localNow(), kind, draft.start, draft.end);
      draft.counts[kind] = Math.max(0, Math.min(free, (draft.counts[kind] || 0) + Number(by)));
      render();
    },
    approve: ({ id }) => commit((s) => answer(s, id, 'approved'), 'Approved'),
    decline: ({ id }) => commit((s) => answer(s, id, 'declined'), 'Declined'),
    cancel: ({ id }) => attempt(() => store.cancel(id), 'Cancelled', store.role === 'desk'),
    'edit-item': (d) => open('edit-item', d),
    'edit-booking': (d) => open('edit-booking', d),
    'hand-out': (d) => open('hand-out', d),
    'take-back': (d) => open('take-back', d),
    'edit-club': () => open('edit-club', { live: store.live }),
    'delete-club': () => open('delete-club'),
    async 'delete-for-everyone'() {
      if (await attempt(() => store.remove(), 'The online club is deleted')) leave();
    },
    remove({ list, id }) {
      $('dialog').close();
      // Never delete what someone has with them.
      const isOut = (s) => s.bookings.some((b) => (list === 'items' ? stillOut(b).includes(id) : b.id === id && b.status === 'out'));
      commit((s) => (isOut(s) ? null : { ...s, [list]: s[list].filter((x) => x.id !== id) }), 'Deleted');
    },
    async share() {
      if (store.live) {
        const isDesk = store.role === 'desk';
        const members = makeLink(base(), store.id, isDesk ? await memberKeyOf(store.key) : store.key);
        return open('share-live', { members, desk: isDesk ? makeLink(base(), store.id, store.key) : '' });
      }
      return open('share', { link: hosted ? `${base()}#plan=${await pack(store.state)}` : '', canGoLive: Boolean(server && hosted) });
    },
    async 'go-online'() {
      if (running) return;
      const done = await attempt(async () => {
        const made = await server.call('bq_create', { p_state: { ...store.state, sample: false } });
        await join({ id: made.id, key: made.desk_key });
      }, 'Your club is online');
      if (!done) return;
      render();
      actions.share();
    },
    leave,
    'copy-field'({ from }) { copyText($(from).value); },
    'start-empty'() { $('dialog').close(); location.hash = 'board'; commit(() => emptyClub(), 'Started an empty club'); },
    'start-sample'() { $('dialog').close(); location.hash = 'board'; commit(() => sampleClub(localNow()), 'Loaded the sample club'); },
    adopt() {
      // Write over the saved club only after someone chose to.
      const saved = load(storage);
      if (saved && !saved.sample && !actions.adopt.sure) {
        actions.adopt.sure = true;
        return toast('You already have a club in this browser. Press again to replace it.');
      }
      try { storage.setItem(KEY, JSON.stringify({ ...store.state, sample: false })); } catch { return toast('This browser cannot save a copy.'); }
      copy = false;
      use(localStore());
      location.hash = 'board';
      return render();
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
      const { id } = e.target;
      e.target.blur();
      render();
      $(id)?.focus({ preventScroll: true });
    }
    if ('person' in e.target.dataset) { person = e.target.value; render(); }
  });
  document.addEventListener('focusout', () => setTimeout(() => waiting && render()));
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
    const { name, data } = editing;
    const form = new FormData(e.target);
    const read = (s) => DIALOGS[name](s, localNow(), data).read(form);
    let next = null;
    try { next = read(store.state); } catch { /* it was deleted on another phone; commit says so */ }
    if (typeof next === 'string') {
      e.target.querySelector('.error').textContent = next;
      return;
    }
    $('dialog').close();
    if (next !== store.state) commit(read, 'Saved');
  });
  addEventListener('hashchange', () => {
    if (/^#(plan|live)=/.test(location.hash)) return location.reload();
    render();
    $('main').focus({ preventScroll: true });
    scrollTo(0, 0);
  });

  // Where to start: a link to an online club, a read-only copy, the online club this phone joined, or the local one.
  const link = parseLink(location.hash);
  const code = location.hash.match(/^#plan=([\w-]+)$/)?.[1];
  const shared = code ? await unpack(code) : null;
  if (link) history.replaceState(null, '', `${base()}#board`); // the key does not stay in the address bar
  let known = readJson(LIVE_KEY);
  // Someone who runs the desk stays at the desk when they open their own members' link.
  if (link && !(known?.id === link.id && known.role === 'desk')) known = link;
  use(shared ? createStore(shared) : localStore());
  copy = Boolean(shared);
  if (known && server && !shared) {
    try {
      await join(known);
    } catch (e) {
      toast(e.message === 'offline' ? 'The online club cannot be reached now. This is the club in this browser.' : 'This link does not open a club any more.');
    }
  } else if (link) toast('Online clubs are not set up in this copy of the app.');
  render();

  // Keep "today" right on a phone that stays open overnight, but never redraw under an open form.
  let day = dayOf(localNow());
  setInterval(() => {
    if (dayOf(localNow()) !== day && !$('dialog').open) { day = dayOf(localNow()); render(); }
  }, 60_000);
};

start();
