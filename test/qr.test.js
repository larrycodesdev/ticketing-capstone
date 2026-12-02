// The QR encoder in public/js/qr.js. Its output was also read back by an independent decoder
// (Apple CoreImage) for versions 1 to 10 when it was written; these tests pin that output down.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodeQr } from '../public/js/qr.js';

const matrix = (qr) => Array.from({ length: qr.size }, (_, y) => Array.from({ length: qr.size }, (_, x) => (qr.isDark(x, y) ? '1' : '0')).join('')).join('\n');

describe('QR encoder', () => {
  test('picks the smallest version that fits (level M, byte mode)', () => {
    assert.equal(encodeQr('A').version, 1);
    assert.equal(encodeQr('x'.repeat(14)).version, 1); // version 1-M holds 14 bytes
    assert.equal(encodeQr('x'.repeat(15)).version, 2);
    assert.equal(encodeQr('x'.repeat(213)).version, 10);
    assert.equal(encodeQr('x').size, 21);
    assert.equal(encodeQr('x'.repeat(213)).size, 57);
  });

  test('a ticket code fits comfortably', () => {
    const qr = encodeQr(`T1.ABCD-EFGH.1798761600.${'a'.repeat(43)}`);
    assert.ok(qr.version <= 5, `version ${qr.version}`);
  });

  test('draws the three finder patterns in the corners', () => {
    const qr = encodeQr('HELLO-1234');
    const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
    for (const [ox, oy] of [[0, 0], [qr.size - 7, 0], [0, qr.size - 7]]) {
      const got = finder.map((_, y) => Array.from({ length: 7 }, (_, x) => (qr.isDark(ox + x, oy + y) ? '1' : '0')).join(''));
      assert.deepEqual(got, finder, `finder at ${ox},${oy}`);
    }
  });

  test('timing patterns alternate dark and light', () => {
    const qr = encodeQr('timing');
    for (let i = 8; i < qr.size - 8; i += 1) {
      assert.equal(qr.isDark(i, 6), i % 2 === 0);
      assert.equal(qr.isDark(6, i), i % 2 === 0);
    }
  });

  test('the output is stable (matches what the independent decoder read)', () => {
    const digest = (text) => createHash('sha256').update(matrix(encodeQr(text))).digest('hex').slice(0, 16);
    assert.deepEqual(
      ['HELLO-1234', 'z'.repeat(120)].map(digest),
      GOLDEN,
    );
  });

  test('text that is too long is refused, not silently cut', () => {
    assert.throws(() => encodeQr('x'.repeat(214)), RangeError);
    assert.throws(() => encodeQr(42), TypeError);
  });
});

const GOLDEN = ['67a1323d0be2c10f', 'ec476540298f28bd'];
