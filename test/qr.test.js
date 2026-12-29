import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qr, qrPath } from '../js/qr.js';

test('a QR code has the size and corner marks of its version, and long text is refused', () => {
  const grid = qr('https://club.example/#live=' + 'a'.repeat(65));
  assert.equal(grid.length, 41); // version 6
  for (const [r, c] of [[0, 0], [0, 34], [34, 0]]) {
    assert.equal(grid.slice(r, r + 7).map((row) => row.slice(c, c + 7).map(Number).join('')).join(' '), '1111111 1000001 1011101 1011101 1011101 1000001 1111111');
  }
  assert.equal(qr('x'.repeat(213)).length, 57);
  assert.equal(qr('x'.repeat(214)), null);
  assert.equal(qrPath('x'.repeat(214)), null);
});

test('the code for a known link has not changed since two scanners read it', () => {
  const bits = qr('https://club.example/#live=0123').flat().map(Number).join('');
  assert.equal(createHash('sha256').update(bits).digest('hex').slice(0, 16), '888c706c1101a139');
});
