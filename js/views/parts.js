import { html } from '../html.js';

// Each kind of item gets its own colour of tape, in the order the kinds appear.
const TAPES = 8;
export const kindsOf = (state) => [...new Set(state.items.map((i) => i.kind))];
export const tapeOf = (state, kind) => 'tape-' + (Math.max(0, kindsOf(state).indexOf(kind)) % TAPES);
export const tape = (state, item) => html`<span class="tape ${tapeOf(state, item.kind)}">${item.name}</span>`;

export const button = (label, action, data = {}, look = '') => html`
  <button type="button" class="${look}" data-do="${action}" ${Object.entries(data).map(([k, v]) => html` data-${k}="${v}"`)}>${label}</button>`;

export const empty = (title, text, action = '') => html`
  <div class="empty"><h2>${title}</h2><p>${text}</p>${action}</div>`;
