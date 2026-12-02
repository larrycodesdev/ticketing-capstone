import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { world, code } from './build8Helpers.js';

describe('S10: unpaid bookings expire', () => {
  test('a pending booking older than the hold time is cancelled by the job, and its seats released once', async () => {
    const w = await world({ capacity: 3, holdMinutes: 10 });
    const booking = await w.bookingService.book('ada', { tierId: w.tier.id, quantity: 2 });
    w.clock.advance({ minutes: 9, seconds: 59 });
    assert.deepEqual(await w.maintenance(), { expiredHolds: 0, expiredOffers: 0 }, 'not yet');
    w.clock.advance({ seconds: 1 });
    assert.deepEqual(await w.maintenance(), { expiredHolds: 1, expiredOffers: 0 });
    const after = await w.repo.getBookingByReference(booking.reference);
    assert.equal(after.status, 'cancelled');
    assert.equal(after.cancelReason, 'expired');
    assert.equal(await w.seats(), 0);
    assert.deepEqual(await w.maintenance(), { expiredHolds: 0, expiredOffers: 0 }, 'running again changes nothing');
    assert.equal(await w.seats(), 0);
  });

  test('paying an expired booking is BOOKING_EXPIRED', async () => {
    const w = await world();
    const booking = await w.bookingService.book('ada', { tierId: w.tier.id, quantity: 1 });
    w.clock.advance({ minutes: 11 });
    await w.maintenance();
    await assert.rejects(w.bookingService.pay('ada', booking.reference, { paymentToken: 'tok_ok' }), code('BOOKING_EXPIRED'));
    assert.equal(w.paymentGateway.ledger.length, 0, 'the card was not charged');
  });

  test('paying after the hold ends but before the job runs is also BOOKING_EXPIRED, and releases the seats then', async () => {
    const w = await world({ capacity: 2 });
    const booking = await w.bookingService.book('ada', { tierId: w.tier.id, quantity: 2 });
    w.clock.advance({ minutes: 10 });
    await assert.rejects(w.bookingService.pay('ada', booking.reference, { paymentToken: 'tok_ok' }), code('BOOKING_EXPIRED'));
    assert.equal(await w.seats(), 0);
    assert.equal((await w.maintenance()).expiredHolds, 0, 'already done, not done twice');
    assert.equal(await w.seats(), 0);
  });

  test('a paid booking is untouched by the job', async () => {
    const w = await world();
    const booking = await w.paidBooking('ada', 1);
    w.clock.advance({ days: 2 });
    assert.equal((await w.maintenance()).expiredHolds, 0);
    assert.equal((await w.repo.getBookingByReference(booking.reference)).status, 'paid');
    assert.equal(await w.seats(), 1);
  });

  test('the job and a payment racing for the same booking: it ends either paid or expired, never both', async () => {
    const w = await world({ capacity: 1 });
    const booking = await w.bookingService.book('ada', { tierId: w.tier.id, quantity: 1 });
    w.clock.advance({ minutes: 9, seconds: 59 });
    const pay = w.bookingService.pay('ada', booking.reference, { paymentToken: 'tok_ok' });
    w.clock.advance({ seconds: 1 });
    await Promise.allSettled([pay, w.maintenance()]);
    const after = await w.repo.getBookingByReference(booking.reference);
    const charged = w.paymentGateway.ledger.length - w.paymentGateway.refunds.length;
    if (after.status === 'paid') assert.equal(await w.seats(), 1);
    else {
      assert.equal(after.status, 'cancelled');
      assert.equal(await w.seats(), 0);
      assert.equal(charged, 0, 'if it expired, any charge was given back');
    }
  });
});
