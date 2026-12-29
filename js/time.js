// Times are local wall-clock strings such as "2027-01-15T19:00".
// The planner compares them as whole minutes, so no time zone is involved.

// The planner asks for the same few times over and over while it searches.
const known = new Map();

/** @param {string} s @returns {number} minutes on a zone-free clock */
export function toMin(s) {
  let min = known.get(s);
  if (min === undefined) {
    if (known.size > 5000) known.clear();
    known.set(s, (min = parse(s)));
  }
  return min;
}

function parse(s) {
  const [d, t = '00:00'] = s.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [h, min] = t.split(':').map(Number);
  return Date.UTC(y, m - 1, day, h, min) / 60000;
}

const two = (n) => String(n).padStart(2, '0');

/** @param {number} min @returns {string} */
export function fromMin(min) {
  const d = new Date(min * 60000);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}T${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** The device's own clock, as a local string. */
export function localNow(d = new Date()) {
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}

export const dayOf = (s) => s.slice(0, 10);
export const timeOf = (s) => s.slice(11, 16);
export const addMin = (s, n) => fromMin(toMin(s) + n);
export const overlaps = (a, b) => toMin(a.start) < toMin(b.end) && toMin(b.start) < toMin(a.end);

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtDay(s) {
  const d = new Date(toMin(s) * 60000);
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function fmtTime(s) {
  const [h, m] = timeOf(s).split(':').map(Number);
  return `${h % 12 || 12}:${two(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

export const fmtWhen = (s) => `${fmtDay(s)}, ${fmtTime(s)}`;

/** Whole calendar days from one local string to another. */
export const daysBetween = (a, b) => (toMin(dayOf(b)) - toMin(dayOf(a))) / 1440;
