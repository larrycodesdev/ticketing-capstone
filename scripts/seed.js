// Fill the database once with a few published events: npm run seed
// Safe to run again: it does nothing if there are already events.
import { loadConfig } from '../src/config.js';
import { openDatabase } from '../src/db/connection.js';
import { createSqliteRepository } from '../src/repositories/sqlite.js';
import { createEventService } from '../src/services/eventService.js';
import { createAuthService } from '../src/services/authService.js';

// Demo accounts for a local database only. example.com is reserved for examples, so these can never be real people.
const ACCOUNTS = [
  { email: 'organizer@example.com', password: 'organizer-demo', role: 'organizer', name: 'Demo Organizer' },
  { email: 'attendee@example.com', password: 'attendee-demo', role: 'attendee', name: 'Demo Attendee' },
  { email: 'staff@example.com', password: 'staff-demo-1', role: 'staff', name: 'Demo Staff' },
];
const EVENTS = [
  { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2027-01-16T17:00:00+01:00',
    tiers: [{ name: 'General', priceCents: 500_000, capacity: 200 }, { name: 'VIP', priceCents: 1_500_000, capacity: 20 }] },
  { title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Jabi Lake Mall', startsAt: '2027-01-23T19:30:00+01:00',
    tiers: [{ name: 'Standard', priceCents: 250_000, capacity: 120 }] },
  { title: 'Lagos Comedy Live', city: 'Lagos', venue: 'Eko Hotel', startsAt: '2027-02-06T19:00:00+01:00',
    tiers: [{ name: 'Regular', priceCents: 300_000, capacity: 500 }, { name: 'Table for 4', priceCents: 4_000_000, capacity: 10 }] },
  { title: 'Ibadan Book Fair', city: 'Ibadan', venue: 'University of Ibadan', startsAt: '2027-02-13T10:00:00+01:00',
    tiers: [{ name: 'Day pass', priceCents: 0, capacity: 1000 }] },
  { title: 'Port Harcourt Food Festival', city: 'Port Harcourt', venue: 'Pleasure Park', startsAt: '2027-03-06T12:00:00+01:00',
    tiers: [{ name: 'Entry', priceCents: 200_000, capacity: 300 }, { name: 'Last seat', priceCents: 100_000, capacity: 1 }] },
];

const { databasePath, authSecret } = loadConfig(process.env, { warn() {} });
const db = openDatabase(databasePath);
const repo = createSqliteRepository(db);
const events = createEventService({ repo });
const auth = createAuthService({ repo, secret: authSecret });

if ((await repo.listEvents()).length > 0) {
  console.log(`${databasePath} already has events; nothing to do. Delete the data/ folder to start again.`);
} else {
  const users = {};
  for (const account of ACCOUNTS) users[account.role] = (await auth.signup(account)).user;
  const organizerId = users.organizer.id;
  for (const { tiers, ...input } of EVENTS) {
    const event = await events.createEvent(organizerId, input);
    for (const tier of tiers) await events.addTier(organizerId, event.id, tier);
    await events.publish(organizerId, event.id);
    await repo.assignStaff(event.id, users.staff.id, new Date().toISOString()); // the demo staff can scan every demo event
    console.log(`Added ${event.title} (${tiers.length} tier${tiers.length > 1 ? 's' : ''})`);
  }
  console.log(`Seeded ${EVENTS.length} published events into ${databasePath}`);
  console.log('\nDemo accounts (local only):');
  for (const a of ACCOUNTS) console.log(`  ${a.role.padEnd(9)} ${a.email}  password: ${a.password}`);
}
db.close();
