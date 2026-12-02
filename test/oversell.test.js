import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { buildServer } from '../src/app.js';
import { listen, quietLogger, addUser } from './helpers.js';

async function lastSeat({ capacity = 10, seatsLeft = 1 } = {}) {
  const repo = createSqliteRepository(openDatabase(':memory:'));
  await addUser(repo, 'org', 'organizer');
  for (const id of ['ada', ...Array.from({ length: 50 }, (_, i) => `attendee-${i}`), ...Array.from({ length: 40 }, (_, i) => `a-${i}`)]) await addUser(repo, id);
  const events = createEventService({ repo });
  const event = await events.createEvent('org', { title: 'Showdown', city: 'Lagos', startsAt: '2027-01-01T20:00:00Z' });
  const tier = await events.addTier('org', event.id, { name: 'General', priceCents: 100_000, capacity });
  await events.publish('org', event.id);
  await repo.setTierSold(tier.id, capacity - seatsLeft);
  return { repo, tier, bookings: createBookingService({ repo, paymentGateway: null }) };
}

describe('S08: the last ticket is sold to only one person', () => {
  test('50 attendees at the same moment: exactly 1 succeeds, 49 get SOLD_OUT, sold never exceeds capacity', async () => {
    const { repo, tier, bookings } = await lastSeat();
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_, i) => bookings.book(`attendee-${i}`, { tierId: tier.id, quantity: 1 })),
    );
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.filter((r) => r.reason?.code === 'SOLD_OUT').length, 49);
    assert.equal((await repo.getTier(tier.id)).sold, 10);
    assert.equal((await repo.countBookingsForTier(tier.id)).bookings, 1, 'one booking row, not one per winner');
  });

  test('mixed quantities never go over capacity: seats booked equal seats sold', async () => {
    const { repo, tier, bookings } = await lastSeat({ capacity: 20, seatsLeft: 20 });
    await Promise.allSettled(
      Array.from({ length: 40 }, (_, i) => bookings.book(`a-${i}`, { tierId: tier.id, quantity: (i % 3) + 1 })),
    );
    const { sold } = await repo.getTier(tier.id);
    const { seats } = await repo.countBookingsForTier(tier.id);
    assert.ok(sold <= 20);
    assert.equal(seats, sold);
  });

  test('through HTTP: 50 requests at once for 1 seat give one 201 and 49 409 SOLD_OUT', async () => {
    const { server } = buildServer({ logger: quietLogger() });
    const { base, close } = await listen(server);
    try {
      const post = (path, token, body) => fetch(base + path, {
        method: 'POST', headers: { ...(token && { authorization: `Bearer ${token}` }), 'content-type': 'application/json' }, body: body && JSON.stringify(body),
      });
      const signup = async (email, role) => (await (await post('/api/auth/signup', null, { email, password: 'long enough', role })).json()).token;
      const org = await signup('org@test.local', 'organizer');
      const attendees = await Promise.all(Array.from({ length: 50 }, (_, i) => signup(`a${i}@test.local`, 'attendee')));
      const event = await (await post('/api/events', org, { title: 'Showdown', city: 'Lagos', startsAt: '2027-01-01T20:00:00Z' })).json();
      const tier = await (await post(`/api/events/${event.id}/tiers`, org, { name: 'G', priceCents: 100, capacity: 1 })).json();
      await post(`/api/events/${event.id}/publish`, org);

      const responses = await Promise.all(attendees.map((token) => post('/api/bookings', token, { tierId: tier.id, quantity: 1 })));
      const statuses = responses.map((r) => r.status);
      assert.equal(statuses.filter((s) => s === 201).length, 1);
      assert.equal(statuses.filter((s) => s === 409).length, 49);
    } finally {
      await close();
    }
  });

  test('two cancels at the same moment release the seats once', async () => {
    const { repo, tier, bookings } = await lastSeat({ capacity: 5, seatsLeft: 5 });
    const booking = await bookings.book('ada', { tierId: tier.id, quantity: 2 });
    const results = await Promise.allSettled([bookings.cancel('ada', booking.reference), bookings.cancel('ada', booking.reference)]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(results.find((r) => r.status === 'rejected').reason.code, 'ALREADY_CANCELLED');
    assert.equal((await repo.getTier(tier.id)).sold, 0);
  });

  test('if saving the booking fails after the seat was taken, the seat is given back', async () => {
    const { repo, tier, bookings } = await lastSeat({ capacity: 5, seatsLeft: 5 });
    repo.insertBooking = async () => { throw new Error('disk full'); };
    await assert.rejects(bookings.book('ada', { tierId: tier.id, quantity: 3 }), /disk full/);
    assert.equal((await repo.getTier(tier.id)).sold, 0);
  });
});
