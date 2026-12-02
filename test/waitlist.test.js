import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { world, code } from './build8Helpers.js';

/** A sold-out tier with A, B, C waiting in that order. */
async function soldOutWithLine({ capacity = 1, offerMinutes = 30 } = {}) {
  const w = await world({ capacity, offerMinutes });
  const holder = await w.paidBooking('ada', capacity);
  const entries = {};
  for (const name of ['bayo', 'chidi', 'dayo']) entries[name] = await w.waitlistService.join(name, { tierId: w.tier.id });
  return { ...w, holder, entries };
}
const status = async (w, entry) => (await w.repo.getWaitlistEntry(entry.id)).status;

describe('S11: join the waitlist for a sold-out tier', () => {
  test('people are added at the end of the line', async () => {
    const w = await soldOutWithLine();
    assert.deepEqual([w.entries.bayo.position, w.entries.chidi.position, w.entries.dayo.position], [1, 2, 3]);
  });

  test('a tier that still has seats is NOT_SOLD_OUT', async () => {
    const w = await world({ capacity: 3 });
    await assert.rejects(w.waitlistService.join('bayo', { tierId: w.tier.id }), code('NOT_SOLD_OUT'));
  });

  test('joining again is ALREADY_ON_WAITLIST, even two requests at the same moment', async () => {
    const w = await soldOutWithLine();
    await assert.rejects(w.waitlistService.join('bayo', { tierId: w.tier.id }), code('ALREADY_ON_WAITLIST'));
    const results = await Promise.allSettled([w.waitlistService.join('efe', { tierId: w.tier.id }), w.waitlistService.join('efe', { tierId: w.tier.id })]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'ALREADY_ON_WAITLIST');
  });
});

describe('S12: freed seats are offered in order, for a limited time', () => {
  test('when a seat is freed, A (not B or C) is offered it, and the seat is held for A', async () => {
    const w = await soldOutWithLine();
    await w.bookingService.cancel('ada', w.holder.reference);
    assert.equal(await status(w, w.entries.bayo), 'offered');
    assert.equal(await status(w, w.entries.chidi), 'waiting');
    assert.equal(await status(w, w.entries.dayo), 'waiting');
    assert.equal(await w.seats(), 1, 'the seat is held, not back on sale');
    await assert.rejects(w.bookingService.book('efe', { tierId: w.tier.id, quantity: 1 }), code('SOLD_OUT'));
  });

  test('A accepts in time: a pending booking from the held seat, which can then be paid', async () => {
    const w = await soldOutWithLine();
    await w.bookingService.cancel('ada', w.holder.reference);
    w.clock.advance({ minutes: 29 });
    const booking = await w.waitlistService.accept('bayo', w.entries.bayo.id);
    assert.equal(booking.status, 'pending');
    assert.equal(await w.seats(), 1, 'no extra seat was taken');
    assert.equal((await w.bookingService.pay('bayo', booking.reference, { paymentToken: 'tok_ok' })).status, 'paid');
  });

  test('A does not accept in time: when the offer expires the seat passes to B', async () => {
    const w = await soldOutWithLine({ offerMinutes: 30 });
    await w.bookingService.cancel('ada', w.holder.reference);
    w.clock.advance({ minutes: 30 });
    assert.equal((await w.maintenance()).expiredOffers, 1);
    assert.equal(await status(w, w.entries.bayo), 'expired');
    assert.equal(await status(w, w.entries.chidi), 'offered');
    assert.equal(await w.seats(), 1, 'still held, now for B');
  });

  test('A accepting an expired offer is OFFER_EXPIRED (even before the job runs), and B gets it', async () => {
    const w = await soldOutWithLine();
    await w.bookingService.cancel('ada', w.holder.reference);
    w.clock.advance({ minutes: 31 });
    await assert.rejects(w.waitlistService.accept('bayo', w.entries.bayo.id), code('OFFER_EXPIRED'));
    assert.equal(await status(w, w.entries.chidi), 'offered');
    await assert.rejects(w.waitlistService.accept('bayo', w.entries.bayo.id), code('OFFER_EXPIRED'));
  });

  test('offers pass all the way down the line, and the seat goes back on sale when nobody is left', async () => {
    const w = await soldOutWithLine();
    await w.bookingService.cancel('ada', w.holder.reference);
    for (const name of ['bayo', 'chidi', 'dayo']) {
      assert.equal(await status(w, w.entries[name]), 'offered');
      w.clock.advance({ minutes: 30 });
      await w.maintenance();
    }
    assert.equal(await w.seats(), 0);
    assert.equal((await w.bookingService.book('efe', { tierId: w.tier.id, quantity: 1 })).status, 'pending');
  });

  test('an unpaid hold that expires also frees seats for the waitlist', async () => {
    const w = await world({ capacity: 1 });
    const pending = await w.bookingService.book('ada', { tierId: w.tier.id, quantity: 1 });
    const entry = await w.waitlistService.join('bayo', { tierId: w.tier.id });
    w.clock.advance({ minutes: 10 });
    assert.deepEqual(await w.maintenance(), { expiredHolds: 1, expiredOffers: 0 });
    assert.equal(await status(w, entry), 'offered');
    assert.ok(pending);
  });

  test('first in, first out: someone wanting 2 seats is not skipped when only 1 is free', async () => {
    const w = await world({ capacity: 2 });
    const a = await w.paidBooking('ada', 1);
    await w.paidBooking('efe', 1);
    const big = await w.waitlistService.join('bayo', { tierId: w.tier.id, quantity: 2 });
    const small = await w.waitlistService.join('chidi', { tierId: w.tier.id, quantity: 1 });
    await w.bookingService.cancel('ada', a.reference);
    assert.equal(await status(w, big), 'waiting');
    assert.equal(await status(w, small), 'waiting', 'chidi does not jump ahead of bayo');
    assert.equal(await w.seats(), 1);
  });

  test('leaving with an offer passes the held seats on', async () => {
    const w = await soldOutWithLine();
    await w.bookingService.cancel('ada', w.holder.reference);
    await w.waitlistService.leave('bayo', w.entries.bayo.id);
    assert.equal(await status(w, w.entries.chidi), 'offered');
    assert.equal(await w.seats(), 1);
  });

  test("someone else's offer cannot be accepted", async () => {
    const w = await soldOutWithLine();
    await w.bookingService.cancel('ada', w.holder.reference);
    await assert.rejects(w.waitlistService.accept('chidi', w.entries.bayo.id), code('FORBIDDEN'));
  });
});
