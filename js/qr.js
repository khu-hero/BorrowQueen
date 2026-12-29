// A small QR code maker, so that a phone can join a club from a screen or a poster.
// Bytes only, error level M, versions 1 to 10: enough for a link of 213 characters.

// Per version: error bytes in each block, then [blocks, data bytes in each] pairs.
const BLOCKS = [
  null, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]],
  [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]],
];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

// Arithmetic in the field with 256 elements that QR error correction uses.
const EXP = [];
const LOG = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function errorBytes(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = [...gen, 0];
    gen.forEach((g, k) => (next[k + 1] ^= times(g, EXP[i])));
    gen = next;
  }
  const rest = [...data, ...Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rest[i];
    if (f) gen.forEach((g, k) => (rest[i + k] ^= times(g, f)));
  }
  return rest.slice(data.length);
}

function codewords(bytes, version) {
  const [ec, ...groups] = BLOCKS[version];
  const total = groups.reduce((n, [count, size]) => n + count * size, 0);
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  put(0, Math.min(4, total * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < total; pad ^= 0xec ^ 0x11) data.push(pad);

  const blocks = [];
  let at = 0;
  for (const [count, size] of groups) for (let i = 0; i < count; i++) blocks.push(data.slice(at, (at += size)));
  const errors = blocks.map((b) => errorBytes(b, ec));
  const out = [];
  const weave = (list) => {
    for (let i = 0; i < Math.max(...list.map((b) => b.length)); i++) for (const b of list) if (i < b.length) out.push(b[i]);
  };
  weave(blocks);
  weave(errors);
  return out;
}

/** The 15 format bits, or the 18 version bits, with their own error correction. */
function guarded(value, extra, poly) {
  let rest = value << extra;
  const top = 31 - Math.clz32(poly);
  while (rest && 31 - Math.clz32(rest) >= top) rest ^= poly << (31 - Math.clz32(rest) - top);
  return (value << extra) | rest;
}

function penalty(m) {
  const n = m.length;
  let score = 0;
  const lines = [...m, ...m.map((_, c) => m.map((row) => row[c]))];
  for (const line of lines) {
    const text = line.map((x) => (x ? 1 : 0)).join('');
    for (const run of text.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
    for (const p of ['10111010000', '00001011101']) for (let i = text.indexOf(p); i >= 0; i = text.indexOf(p, i + 1)) score += 40;
  }
  let dark = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    dark += m[r][c] ? 1 : 0;
    if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) score += 3;
  }
  return score + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** @returns {boolean[][]|null} dark squares by row, or null when the text is too long */
export function qr(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const version = BLOCKS.findIndex((b, v) => b && b.slice(1).reduce((n, [c, s]) => n + c * s, 0) >= bytes.length + (v < 10 ? 2 : 3));
  if (version < 0) return null;
  const n = version * 4 + 17;
  const grid = Array.from({ length: n }, () => Array(n).fill(null));
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < n && c < n) grid[r][c] = Boolean(v); };

  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r < 8; r++) for (let c = -1; c < 8; c++) {
      const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      set(r0 + r, c0 + c, ring !== 2 && ring < 4);
    }
  }
  for (const r0 of ALIGN[version]) for (const c0 of ALIGN[version]) {
    if (grid[r0][c0] !== null) continue;
    for (let r = -2; r < 3; r++) for (let c = -2; c < 3; c++) set(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }

  const format = (mask) => {
    const bits = guarded(mask, 10, 0x537) ^ 0x5412; // level M is 00
    for (let i = 0; i < 15; i++) {
      const v = (bits >> i) & 1;
      set(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, v);
      set(8, i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, v);
    }
    set(n - 8, 8, 1);
  };
  format(0); // keeps these squares free of data
  if (version >= 7) {
    const bits = guarded(version, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const v = (bits >> i) & 1;
      set(Math.floor(i / 3), n - 11 + (i % 3), v);
      set(n - 11 + (i % 3), Math.floor(i / 3), v);
    }
  }

  const stream = codewords(bytes, version).flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >> i) & 1));
  const free = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--;
    for (let i = 0; i < n; i++) for (const c of [right, right - 1]) {
      const r = up ? n - 1 - i : i;
      if (grid[r][c] === null) free.push([r, c]);
    }
  }
  let best = null;
  MASKS.forEach((mask, k) => {
    free.forEach(([r, c], i) => set(r, c, (stream[i] || 0) ^ (mask(r, c) ? 1 : 0)));
    format(k);
    const score = penalty(grid);
    if (!best || score < best.score) best = { score, grid: grid.map((row) => row.slice()) };
  });
  return best.grid;
}

/** An SVG path of the dark squares, with the quiet edge that scanners need. */
export function qrPath(text) {
  const grid = qr(text);
  if (!grid) return null;
  const d = grid.flatMap((row, r) => row.map((on, c) => (on ? `M${c + 4} ${r + 4}h1v1h-1z` : ''))).join('');
  return { size: grid.length + 8, d };
}
