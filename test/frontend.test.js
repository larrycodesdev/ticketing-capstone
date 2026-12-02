// The browser modules that have no DOM work can be tested in Node directly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, nairaToKobo, formatCountdown } from '../public/js/ui.js';
import { tokenizeCard, TEST_CARDS } from '../public/js/payments.js';
import { listEvents, getEvent, createBooking, pay } from '../public/js/api.js';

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

test('the mock API keeps the real API shapes and error codes', async () => {
  const { events, count } = await listEvents({ sort: 'price' });
  assert.equal(count, events.length);
  assert.deepEqual(Object.keys(events[0]).sort(), ['city', 'id', 'minPriceCents', 'seatsLeft', 'startsAt', 'status', 'tierCount', 'title', 'venue']);
  const event = await getEvent('evt-lagos-tech');
  const vip = event.tiers.find((t) => t.name === 'VIP');
  await assert.rejects(createBooking({ tierId: vip.id, quantity: 1 }), (e) => e.code === 'SOLD_OUT' && e.status === 409);
  await assert.rejects(createBooking({ tierId: vip.id, quantity: 11 }), (e) => e.code === 'VALIDATION');
  const booking = await createBooking({ tierId: event.tiers[0].id, quantity: 2 });
  assert.equal(booking.status, 'pending');
  await assert.rejects(pay(booking.reference, { paymentToken: 'tok_declined' }), (e) => e.code === 'PAYMENT_DECLINED');
  assert.equal((await pay(booking.reference, { paymentToken: 'tok_ok' })).status, 'paid');
  await assert.rejects(pay(booking.reference, { paymentToken: 'tok_ok' }), (e) => e.code === 'INVALID_TRANSITION');
});

test('no page script uses innerHTML or calls fetch directly', async () => {
  const { readFile, readdir } = await import('node:fs/promises');
  const dir = new URL('../public/js/pages/', import.meta.url);
  for (const name of await readdir(dir)) {
    const source = await readFile(new URL(name, dir), 'utf8');
    assert.doesNotMatch(source, /innerHTML|outerHTML|insertAdjacentHTML/, name);
    assert.doesNotMatch(source, /\bfetch\(/, name);
  }
});
