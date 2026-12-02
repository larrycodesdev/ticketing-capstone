import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { addUser } from './helpers.js';

const EVENT = { title: 'Lagos Tech Meetup', city: 'Lagos', startsAt: '2027-01-16T16:00:00Z' };

describe('data survives a restart', () => {
  test('an event, a tier and a booking are still there after the database is closed and opened again', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ticketing-'));
    const file = path.join(dir, 'test.db');
    try {
      let db = openDatabase(file);
      let repo = createSqliteRepository(db);
      await addUser(repo, 'org', 'organizer');
      await addUser(repo, 'ada');
      const events = createEventService({ repo });
      const event = await events.createEvent('org', EVENT);
      const tier = await events.addTier('org', event.id, { name: 'G', priceCents: 500_000, capacity: 10 });
      await events.publish('org', event.id);
      const booking = await createBookingService({ repo, paymentGateway: null }).book('ada', { tierId: tier.id, quantity: 2 });
      db.close();

      db = openDatabase(file); // "restart"
      repo = createSqliteRepository(db);
      assert.equal((await repo.getEvent(event.id)).status, 'published');
      assert.equal((await repo.getTier(tier.id)).sold, 2);
      assert.equal((await repo.getBookingByReference(booking.reference)).totalCents, 1_000_000);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('opening the same file again does not run the schema twice', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ticketing-'));
    try {
      const file = path.join(dir, 'test.db');
      openDatabase(file).close();
      const db = openDatabase(file);
      assert.ok(db.prepare('PRAGMA user_version').get().user_version >= 1);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the database refuses bad data even if the code forgets to check', () => {
  const setup = async () => {
    const db = openDatabase(':memory:');
    const repo = createSqliteRepository(db);
    await addUser(repo, 'org', 'organizer');
    await addUser(repo, 'ada');
    const event = await createEventService({ repo }).createEvent('org', EVENT);
    return { db, repo, event };
  };

  test('sold can never go above capacity or below 0', async () => {
    const { db, repo, event } = await setup();
    await repo.insertTier({ id: 't1', eventId: event.id, name: 'G', priceCents: 100, capacity: 5, sold: 0 });
    assert.throws(() => db.prepare('UPDATE ticket_tiers SET sold = 6 WHERE id = ?').run('t1'), /CHECK constraint failed/);
    assert.throws(() => db.prepare('UPDATE ticket_tiers SET sold = -1 WHERE id = ?').run('t1'), /CHECK constraint failed/);
  });

  test('prices must be whole numbers: 10.5 is refused', async () => {
    const { repo, event } = await setup();
    await assert.rejects(repo.insertTier({ id: 't2', eventId: event.id, name: 'G', priceCents: 10.5, capacity: 5, sold: 0 }), /CHECK constraint failed/);
  });

  test('a tier for an event that does not exist is refused (FOREIGN KEY is on)', async () => {
    const { repo } = await setup();
    await assert.rejects(repo.insertTier({ id: 't3', eventId: 'ghost', name: 'G', priceCents: 1, capacity: 1, sold: 0 }), /FOREIGN KEY constraint failed/);
  });

  test('two users cannot share an email (UNIQUE)', async () => {
    const { db } = await setup();
    assert.throws(() => db.prepare("INSERT INTO users (id, email, created_at) VALUES ('u1', 'a@x.ng', 'now'), ('u2', 'a@x.ng', 'now')").run(), /UNIQUE constraint failed: users.email/);
  });

  test('two bookings cannot share a reference (UNIQUE)', async () => {
    const { repo, event } = await setup();
    await repo.insertTier({ id: 't5', eventId: event.id, name: 'G', priceCents: 100, capacity: 5, sold: 0 });
    const booking = (id) => ({
      id, reference: 'AAAA-BBBB', eventId: event.id, tierId: 't5', attendeeId: 'ada', quantity: 1, unitPriceCents: 100,
      totalCents: 100, status: 'pending', createdAt: 'now', holdExpiresAt: 'later', paidAt: null, cancelledAt: null, chargeId: null,
    });
    await repo.insertBooking(booking('b1'));
    await assert.rejects(repo.insertBooking(booking('b2')), /UNIQUE constraint failed: bookings.reference/);
  });

  test('a total that is not unit price x quantity is refused', async () => {
    const { db, repo, event } = await setup();
    await repo.insertTier({ id: 't6', eventId: event.id, name: 'G', priceCents: 100, capacity: 5, sold: 0 });
    assert.throws(() => db.prepare(`INSERT INTO bookings (id, reference, event_id, tier_id, attendee_id, quantity, unit_price_cents, total_cents, status, created_at, hold_expires_at)
      VALUES ('b9', 'ZZZZ-ZZZZ', ?, 't6', 'ada', 2, 100, 150, 'pending', 'now', 'later')`).run(event.id), /CHECK constraint failed/);
  });

  test('reserveSeats and releaseSeats never cross the limits', async () => {
    const { repo, event } = await setup();
    await repo.insertTier({ id: 't4', eventId: event.id, name: 'G', priceCents: 1, capacity: 3, sold: 0 });
    assert.equal(await repo.reserveSeats('t4', 3), true);
    assert.equal(await repo.reserveSeats('t4', 1), false);
    assert.equal(await repo.releaseSeats('t4', 4), false);
    assert.equal(await repo.releaseSeats('t4', 3), true);
    assert.equal((await repo.getTier('t4')).sold, 0);
  });

  test('a search value that looks like SQL is just text', async () => {
    const { repo, event } = await setup();
    assert.equal(await repo.getEvent("x' OR '1'='1"), null);
    assert.equal(await repo.getBookingByReference("'; DROP TABLE bookings; --"), null);
    assert.ok(await repo.getEvent(event.id), 'tables are still there');
  });

  test('updates only accept known column names', async () => {
    const { repo, event } = await setup();
    await assert.rejects(repo.updateEvent(event.id, { 'status = 1; --': 'x' }), /Cannot update column/);
  });
});
