import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculateRefund } from '../src/domain/refundPolicy.js';
import { world, code } from './build8Helpers.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = new Date('2027-02-01T18:00:00Z');
const before = (ms) => new Date(START.getTime() - ms);
const refund = (ms, amountCents = 1_000_000) => calculateRefund({ amountCents, startsAt: START, now: before(ms) });

describe('refund policy boundaries (a pure function)', () => {
  for (const [label, ms, percent] of [
    ['30 days before', 30 * DAY, 100],
    ['exactly 7 days before (the better tier)', 7 * DAY, 100],
    ['6 days 23 hours before', 6 * DAY + 23 * HOUR, 50],
    ['6 days 23:59:59.999 before', 7 * DAY - 1, 50],
    ['exactly 2 days before (the better tier)', 2 * DAY, 50],
    ['1 day 23 hours before', DAY + 23 * HOUR, 0],
    ['1 minute before', 60_000, 0],
  ]) {
    test(`${label}: ${percent}%`, () => {
      assert.equal(refund(ms).percent, percent);
      assert.equal(refund(ms).refundCents, (1_000_000 * percent) / 100);
    });
  }

  test('at the start time, or after it, is EVENT_STARTED', () => {
    assert.throws(() => refund(0), code('EVENT_STARTED'));
    assert.throws(() => refund(-HOUR), code('EVENT_STARTED'));
  });

  test('cents are rounded down, never up', () => {
    assert.equal(refund(3 * DAY, 333).refundCents, 166); // 50% of 333 is 166.5
    assert.equal(refund(3 * DAY, 1).refundCents, 0);
    assert.ok(Number.isInteger(refund(3 * DAY, 999_999).refundCents));
  });
});

describe('S09: cancel a paid booking and get a refund by the policy', () => {
  for (const [days, percent, status] of [[10, 100, 'refunded'], [3, 50, 'refunded'], [1, 0, 'cancelled']]) {
    test(`event ${days} day(s) away: ${percent}% back, and the seats are released once`, async () => {
      const w = await world({ daysUntilEvent: days, capacity: 3, priceCents: 1_000_000 });
      const booking = await w.paidBooking('ada', 2);
      assert.equal(await w.seats(), 2);

      const quote = await w.bookingService.quoteCancel('ada', booking.reference);
      assert.equal(quote.percent, percent);

      const cancelled = await w.bookingService.cancel('ada', booking.reference);
      assert.equal(cancelled.status, status);
      assert.equal(cancelled.refundCents, (2_000_000 * percent) / 100);
      assert.equal(await w.seats(), 0, 'both seats back on sale');
      assert.equal(w.paymentGateway.refunds.length, percent > 0 ? 1 : 0);
      if (percent > 0) assert.equal(w.paymentGateway.refunds[0].amountCents, cancelled.refundCents);
    });
  }

  test('cancelling again is rejected and the seats are not released a second time', async () => {
    const w = await world({ capacity: 3 });
    const keep = await w.paidBooking('bayo', 1);
    const booking = await w.paidBooking('ada', 2);
    await w.bookingService.cancel('ada', booking.reference);
    await assert.rejects(w.bookingService.cancel('ada', booking.reference), code('ALREADY_CANCELLED'));
    assert.equal(await w.seats(), 1, "only bayo's seat is still sold");
    assert.equal(w.paymentGateway.refunds.length, 1);
    assert.ok(keep);
  });

  test('two cancels at the same moment: one refund, seats released once', async () => {
    const w = await world({ capacity: 5 });
    await w.paidBooking('bayo', 1);
    const booking = await w.paidBooking('ada', 3);
    const results = await Promise.allSettled([
      w.bookingService.cancel('ada', booking.reference), w.bookingService.cancel('ada', booking.reference), w.bookingService.cancel('ada', booking.reference),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(await w.seats(), 1);
    assert.equal(w.paymentGateway.refunds.length, 1);
  });

  test('a booking for an event that has started cannot be cancelled', async () => {
    const w = await world({ daysUntilEvent: 1 });
    const booking = await w.paidBooking('ada', 1);
    w.clock.advance({ days: 1 });
    await assert.rejects(w.bookingService.cancel('ada', booking.reference), code('EVENT_STARTED'));
    assert.equal(await w.seats(), 1);
  });

  test("someone else's booking cannot be cancelled", async () => {
    const w = await world();
    const booking = await w.paidBooking('ada', 1);
    await assert.rejects(w.bookingService.cancel('bayo', booking.reference), code('FORBIDDEN'));
  });
});
