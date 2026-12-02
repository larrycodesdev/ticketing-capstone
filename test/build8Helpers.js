// A whole app on a test clock, with users added straight to the database.
import { buildServer } from '../src/app.js';
import { testClock } from '../src/lib/clock.js';
import { runMaintenance } from '../src/jobs/maintenance.js';
import { addUser, quietLogger } from './helpers.js';

export const START = '2027-01-01T12:00:00.000Z';

export async function world({ capacity = 3, priceCents = 1_000_000, daysUntilEvent = 10, holdMinutes = 10, offerMinutes = 30 } = {}) {
  const clock = testClock(START);
  const app = buildServer({ clock, holdMinutes, offerMinutes, logger: quietLogger() });
  const { repo, eventService, bookingService, waitlistService, paymentGateway } = app;
  await addUser(repo, 'org', 'organizer');
  for (const name of ['ada', 'bayo', 'chidi', 'dayo', 'efe']) await addUser(repo, name);

  const startsAt = new Date(new Date(START).getTime() + daysUntilEvent * 86_400_000).toISOString();
  const event = await eventService.createEvent('org', { title: 'Show', city: 'Lagos', startsAt });
  const tier = await eventService.addTier('org', event.id, { name: 'General', priceCents, capacity });
  await eventService.publish('org', event.id);

  const seats = async () => (await repo.getTier(tier.id)).sold;
  const paidBooking = async (who, quantity = 1) => {
    const booking = await bookingService.book(who, { tierId: tier.id, quantity });
    return bookingService.pay(who, booking.reference, { paymentToken: 'tok_ok' });
  };
  const maintenance = () => runMaintenance({ bookingService, waitlistService });
  return { app, clock, repo, event, tier, startsAt, seats, paidBooking, maintenance, bookingService, waitlistService, paymentGateway };
}

export const code = (expected) => (error) => {
  if (error?.code !== expected) throw new Error(`expected ${expected}, got ${error?.code}: ${error?.message}`);
  return true;
};
