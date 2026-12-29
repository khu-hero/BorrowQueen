import { html } from '../html.js';

// Each gear type gets its own colour of stage tape, in the order the types appear.
const TAPES = 6;
export function tapeOf(state, type) {
  const types = [...new Set([...state.gear.map((g) => g.type), ...state.songs.flatMap((s) => s.parts.map((p) => p.type))])];
  return 'tape-' + (Math.max(0, types.indexOf(type)) % TAPES);
}

export const button = (label, action, data = {}, look = '') => html`
  <button type="button" class="${look}" data-do="${action}" ${Object.entries(data).map(([k, v]) => html` data-${k}="${v}"`)}>${label}</button>`;

export const empty = (title, text, action = '') => html`
  <div class="empty"><h2>${title}</h2><p>${text}</p>${action}</div>`;

export const article = (type) => (/^[aeiou]/i.test(type) ? 'an ' : 'a ') + type.toLowerCase();
