// 50 people press Buy on the last seat at the same moment: npm run oversell
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createBookingService } from '../src/services/bookingService.js';

const PEOPLE = 50;
const CAPACITY = 10;

const db = openDatabase(':memory:');
const repo = createSqliteRepository(db);
const events = createEventService({ repo });
const bookings = createBookingService({ repo, paymentGateway: null });

const event = await events.createEvent('organizer', {
  title: 'Last Seat Showdown', city: 'Lagos', startsAt: '2027-01-01T20:00:00Z',
});
const tier = await events.addTier('organizer', event.id, { name: 'General', priceCents: 100_000, capacity: CAPACITY });
await events.publish('organizer', event.id);
await repo.setTierSold(tier.id, CAPACITY - 1); // 9 already sold: exactly 1 seat left

console.log(`${PEOPLE} people try to book the last seat (${CAPACITY - 1} of ${CAPACITY} already sold)...`);
const results = await Promise.allSettled(
  Array.from({ length: PEOPLE }, (_, i) => bookings.book(`attendee-${i + 1}`, { tierId: tier.id, quantity: 1 })),
);

const succeeded = results.filter((r) => r.status === 'fulfilled').length;
const soldOut = results.filter((r) => r.reason?.code === 'SOLD_OUT').length;
const other = results.filter((r) => r.status === 'rejected' && r.reason?.code !== 'SOLD_OUT');
const { sold } = await repo.getTier(tier.id);
const { bookings: newBookings } = await repo.countBookingsForTier(tier.id);

console.log(`  bookings that succeeded: ${succeeded}`);
console.log(`  refused with SOLD_OUT:   ${soldOut}`);
if (other.length) console.log(`  other errors:            ${other.length} (${other[0].reason.message})`);
console.log(`  tier.sold column says:   ${sold} of ${CAPACITY}`);
console.log(`  booking rows for 1 seat: ${newBookings}`);
console.log(succeeded === 1
  ? '  OK: exactly one person got the last seat.'
  : `  OVERSOLD: ${succeeded} people were sold 1 seat, and the sold column does not show it.`);
db.close();
