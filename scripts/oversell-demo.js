// 50 people press Buy on the last seat at the same moment: npm run oversell
// The race runs twice: the Build 4 way (read, check in JavaScript, save) and the Build 5 way (one atomic UPDATE).
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';
import { DomainError } from '../src/domain/errors.js';

const PEOPLE = 50;
const CAPACITY = 10;

/** The Build 4 booking step, kept here only to show the bug. */
async function bookTheBuild4Way(repo, tierId) {
  const tier = await repo.getTier(tierId); // 1. read
  if (tier.sold + 1 > tier.capacity) throw new DomainError('SOLD_OUT', 'sold out'); // 2. check
  await repo.setTierSold(tier.id, tier.sold + 1); // 3. save (by now, 49 others have read the same old number)
  await repo.insertBooking({
    id: crypto.randomUUID(), reference: crypto.randomUUID().slice(0, 9), eventId: tier.eventId, tierId, attendeeId: 'someone',
    quantity: 1, unitPriceCents: tier.priceCents, totalCents: tier.priceCents, status: 'pending',
    createdAt: new Date().toISOString(), holdExpiresAt: new Date().toISOString(), paidAt: null, cancelledAt: null, chargeId: null,
  });
}

async function race(label, bookOne) {
  const db = openDatabase(':memory:');
  const repo = createSqliteRepository(db);
  const addUser = (id, role) => repo.insertUser({ id, email: `${id}@demo.local`, role, passwordHash: null, createdAt: new Date().toISOString() });
  await addUser('organizer', 'organizer');
  await addUser('someone', 'attendee');
  for (let i = 0; i < PEOPLE; i += 1) await addUser(`attendee-${i}`, 'attendee');
  const events = createEventService({ repo });
  const event = await events.createEvent('organizer', { title: 'Last Seat Showdown', city: 'Lagos', startsAt: '2027-01-01T20:00:00Z' });
  const tier = await events.addTier('organizer', event.id, { name: 'General', priceCents: 100_000, capacity: CAPACITY });
  await events.publish('organizer', event.id);
  await repo.setTierSold(tier.id, CAPACITY - 1); // 9 already sold: exactly 1 seat left

  const results = await Promise.allSettled(Array.from({ length: PEOPLE }, (_, i) => bookOne({ repo, tierId: tier.id, person: i })));
  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const soldOut = results.filter((r) => r.reason?.code === 'SOLD_OUT').length;
  const { sold } = await repo.getTier(tier.id);
  const { bookings } = await repo.countBookingsForTier(tier.id);
  db.close();

  console.log(`\n${label}`);
  console.log(`  succeeded: ${succeeded}   SOLD_OUT: ${soldOut}   sold column: ${sold}/${CAPACITY}   new booking rows: ${bookings}`);
  console.log(succeeded === 1 ? '  OK: exactly one person got the last seat.' : `  OVERSOLD: ${succeeded} people got the 1 last seat.`);
}

console.log(`${PEOPLE} people try to book the last seat (${CAPACITY - 1} of ${CAPACITY} sold), all at the same moment.`);
await race('Before (Build 4: read, check in JavaScript, then save)', ({ repo, tierId }) => bookTheBuild4Way(repo, tierId));
await race('After (Build 5: one atomic UPDATE ... WHERE sold + ? <= capacity)', ({ repo, tierId, person }) =>
  createBookingService({ repo, paymentGateway: null }).book(`attendee-${person}`, { tierId, quantity: 1 }));
