// A small template tag. Every value is escaped unless it is itself a template result,
// so names typed by people can never become markup.

class Safe {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ENT[c]);

const show = (v) => {
  if (v === null || v === undefined || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(show).join('');
  return v instanceof Safe ? v.text : esc(v);
};

export const html = (parts, ...values) =>
  new Safe(parts.reduce((out, part, i) => out + part + (i < values.length ? show(values[i]) : ''), ''));

export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export const list = (names) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** "Tent" becomes "tents". Kinds that already end in s stay as they are. */
export const plural = (kind) => kind.toLowerCase().replace(/([^s])$/, '$1s');

/** "Tent" and 2 become "2 tents". */
export const counted = (n, kind) => `${n} ${n === 1 ? kind.toLowerCase() : plural(kind)}`;
