// The browser modules that have no DOM work can be tested in Node directly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, nairaToKobo, formatCountdown } from '../public/js/ui.js';
import { tokenizeCard, TEST_CARDS } from '../public/js/payments.js';
import { safeNext } from '../public/js/session.js';
import { toLagosInput, fromLagosInput } from '../public/js/ui.js';

test('formatMoney: whole kobo in, naira out, in one place', () => {
  assert.equal(formatMoney(250_000), '₦2,500');
  assert.equal(formatMoney(250_050), '₦2,500.50');
  assert.equal(formatMoney(1_500_000_00), '₦1,500,000');
  assert.equal(formatMoney(5), '₦0.05');
  assert.equal(formatMoney(0), 'Free');
  assert.equal(formatMoney(12.5), '', 'a fraction of a kobo is a bug, not a price');
});

test('nairaToKobo: what a person types becomes whole kobo, with no floating-point drift', () => {
  assert.equal(nairaToKobo('2,500'), 250_000);
  assert.equal(nairaToKobo('₦ 5000'), 500_000);
  assert.equal(nairaToKobo('19.99'), 1999, '19.99 * 100 is 1998.9999999999998 in floating point');
  assert.equal(nairaToKobo('0.1'), 10);
  for (const bad of ['abc', '-5', '1.234', '', '1e5']) assert.equal(nairaToKobo(bad), null, bad);
});

test('formatCountdown', () => {
  assert.equal(formatCountdown(600_000), '10:00');
  assert.equal(formatCountdown(61_001), '1:02');
  assert.equal(formatCountdown(-5), '0:00');
});

test('tokenizeCard: the card number never leaves this function, only a token does', () => {
  const card = { expiry: '12/29', cvc: '123' };
  const now = new Date('2026-12-02T00:00:00Z');
  assert.deepEqual(tokenizeCard({ ...card, number: TEST_CARDS.approve }, now), { token: 'tok_ok' });
  assert.deepEqual(tokenizeCard({ ...card, number: TEST_CARDS.decline }, now), { token: 'tok_declined' });
  assert.equal(tokenizeCard({ ...card, number: '4242 4242 4242 4241' }, now).field, 'number', 'fails the Luhn check');
  assert.equal(tokenizeCard({ ...card, number: TEST_CARDS.approve, expiry: '13/29' }, now).field, 'expiry');
  assert.equal(tokenizeCard({ ...card, number: TEST_CARDS.approve, expiry: '11/26' }, now).field, 'expiry', 'expired last month');
  assert.ok(tokenizeCard({ ...card, number: TEST_CARDS.approve, expiry: '12/26' }, now).token, 'valid until the end of its month');
  assert.equal(tokenizeCard({ ...card, number: TEST_CARDS.approve, cvc: '12' }, now).field, 'cvc');
});

test('safeNext only allows same-site paths after login (no open redirect)', () => {
  assert.equal(safeNext('/tickets.html?x=1'), '/tickets.html?x=1');
  for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', null]) {
    assert.equal(safeNext(bad, '/'), '/', String(bad));
  }
});

test('Lagos time in a datetime-local input round-trips to the same instant', () => {
  assert.equal(toLagosInput('2027-01-16T16:00:00.000Z'), '2027-01-16T17:00');
  assert.equal(new Date(fromLagosInput('2027-01-16T17:00')).toISOString(), '2027-01-16T16:00:00.000Z');
});

test('no page script uses innerHTML or calls fetch directly', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const dir = new URL('../public/js/pages/', import.meta.url);
  for (const name of await readdir(dir)) {
    const source = await readFile(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML/, name);
    assert.doesNotMatch(source, /\bfetch\(/, name);
    assert.doesNotMatch(source, /localStorage/, `${name}: only session.js touches storage`);
  }
});
