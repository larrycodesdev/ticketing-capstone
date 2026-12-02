// The whole Build 1 story, in the terminal. Run: npm run demo
import { DomainError } from '../src/domain/errors.js';
import {
  createStore, createEvent, addTier, publishEvent, getTier, bookTickets, cancelBooking,
  findBookingByReference, joinWaitlist, listWaitlist,
} from '../src/domain/inventory.js';

const naira = (kobo) => `₦${(kobo / 100).toLocaleString('en-NG', { minimumFractionDigits: 2 })}`;
const step = (n, text) => console.log(`\n${n}. ${text}`);

/** Run an action that is expected to fail, and print its error code. */
function expectRefusal(action) {
  try {
    action();
    console.log('   !! expected a refusal, but it succeeded');
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    console.log(`   Refused: ${error.code} (${error.message})`);
  }
}

const store = createStore();

step(1, 'An organizer creates an event with a small tier and publishes it');
const event = createEvent(store, {
  title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2026-12-12T17:00:00+01:00',
});
const tier = addTier(store, event.id, { name: 'General', priceCents: 500_000, capacity: 3 });
publishEvent(store, event.id);
console.log(`   ${event.title}, ${event.city}: ${tier.name} at ${naira(tier.priceCents)}, ${tier.capacity} seats (published)`);

step(2, 'Ada books 2 of 3 seats');
const ada = bookTickets(store, { tierId: tier.id, attendeeId: 'ada', attendeeName: 'Ada', quantity: 2 });
console.log(`   Booked ${ada.quantity}, reference ${ada.reference}, total ${naira(ada.totalCents)}, status ${ada.status}`);
console.log(`   Seats left: ${getTier(store, tier.id).seatsLeft}`);

step(3, 'Bayo asks for 2 when only 1 is left');
expectRefusal(() => bookTickets(store, { tierId: tier.id, attendeeId: 'bayo', attendeeName: 'Bayo', quantity: 2 }));
console.log(`   Seats left (unchanged): ${getTier(store, tier.id).seatsLeft}`);

step(4, 'Chidi books the last seat, and the event sells out');
const chidi = bookTickets(store, { tierId: tier.id, attendeeId: 'chidi', attendeeName: 'Chidi', quantity: 1 });
console.log(`   Booked ${chidi.quantity}, reference ${chidi.reference}. Seats left: ${getTier(store, tier.id).seatsLeft}`);
expectRefusal(() => bookTickets(store, { tierId: tier.id, attendeeId: 'dayo', attendeeName: 'Dayo', quantity: 1 }));

step(5, 'Dayo and Efe join the waitlist');
for (const [attendeeId, attendeeName] of [['dayo', 'Dayo'], ['efe', 'Efe']]) {
  const entry = joinWaitlist(store, { tierId: tier.id, attendeeId, attendeeName });
  console.log(`   ${entry.attendeeName} is number ${entry.position} in line`);
}
expectRefusal(() => joinWaitlist(store, { tierId: tier.id, attendeeId: 'dayo', attendeeName: 'Dayo' }));

step(6, "Find Ada's booking by its reference (typed in lower case, without the dash)");
const typed = ada.reference.toLowerCase().replace('-', '');
const found = findBookingByReference(store, typed);
console.log(`   "${typed}" -> ${found.attendeeName}, ${found.quantity} seats, ${found.status}`);

step(7, 'Ada cancels: her seats are freed and the waitlist shows who is next');
const result = cancelBooking(store, ada.reference);
console.log(`   ${result.booking.reference} is now ${result.booking.status}. Seats left: ${result.seatsLeft}`);
console.log(`   Next in line: ${result.nextOnWaitlist.attendeeName}`);
console.log(`   Whole waitlist: ${listWaitlist(store, tier.id).map((e) => e.attendeeName).join(', ')}`);

step(8, 'Ada tries to cancel again');
expectRefusal(() => cancelBooking(store, ada.reference));
console.log(`   Seats left (released only once): ${getTier(store, tier.id).seatsLeft}`);
