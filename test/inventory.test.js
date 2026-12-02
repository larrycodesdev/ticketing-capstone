import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createStore, createEvent, addTier, getTier, publishEvent, unpublishEvent, listEventSummaries,
  bookTickets, cancelBooking, findBookingByReference, joinWaitlist, peekWaitlist, takeNextFromWaitlist,
} from '../src/domain/inventory.js';

const LAGOS = { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2026-12-12T16:00:00Z' };
const code = (c) => (error) => error.code === c;

function publishedTier(capacity = 3, priceCents = 500_000) {
  const store = createStore();
  const event = createEvent(store, LAGOS);
  const tier = addTier(store, event.id, { name: 'General', priceCents, capacity });
  publishEvent(store, event.id);
  return { store, event, tier };
}

const snapshot = (store) => JSON.stringify({
  events: [...store.events], tiers: [...store.tiers], bookings: [...store.bookings], refs: [...store.bookingIdByReference],
});

describe('S02: create an event', () => {
  test('a valid event is saved as a draft with a new id, and is not on the public list', () => {
    const store = createStore();
    const event = createEvent(store, LAGOS);
    assert.equal(event.status, 'draft');
    assert.match(event.id, /^[0-9a-f-]{36}$/);
    assert.notEqual(createEvent(store, LAGOS).id, event.id);
    assert.deepEqual(listEventSummaries(store), []);
    assert.equal(listEventSummaries(store, { publishedOnly: false }).length, 2);
  });

  for (const [label, input] of [
    ['missing title', { ...LAGOS, title: undefined }],
    ['blank title', { ...LAGOS, title: '   ' }],
    ['missing city', { ...LAGOS, city: undefined }],
    ['not a date', { ...LAGOS, startsAt: 'next friday' }],
    ['a date that does not exist', { ...LAGOS, startsAt: '2026-02-31' }],
  ]) {
    test(`${label} is rejected with VALIDATION and nothing is saved`, () => {
      const store = createStore();
      assert.throws(() => createEvent(store, input), code('VALIDATION'));
      assert.equal(store.events.size, 0);
    });
  }
});

describe('S03: add ticket tiers', () => {
  test('a tier is saved with 0 sold and all its seats left', () => {
    const store = createStore();
    const event = createEvent(store, LAGOS);
    const tier = addTier(store, event.id, { name: 'General', priceCents: 500_000, capacity: 100 });
    assert.equal(tier.sold, 0);
    assert.equal(tier.seatsLeft, 100);
    assert.equal(tier.priceCents, 500_000);
  });

  for (const [label, input] of [
    ['a fractional price', { name: 'G', priceCents: 5000.5, capacity: 10 }],
    ['a price given as text', { name: 'G', priceCents: '5000', capacity: 10 }],
    ['capacity 0', { name: 'G', priceCents: 5000, capacity: 0 }],
    ['negative capacity', { name: 'G', priceCents: 5000, capacity: -5 }],
  ]) {
    test(`${label} is rejected with VALIDATION`, () => {
      const store = createStore();
      const event = createEvent(store, LAGOS);
      assert.throws(() => addTier(store, event.id, input), code('VALIDATION'));
      assert.equal(store.tiers.size, 0);
    });
  }

  test('an event id that does not exist is rejected with NOT_FOUND', () => {
    assert.throws(() => addTier(createStore(), 'no-such-event', { name: 'G', priceCents: 1, capacity: 1 }), code('NOT_FOUND'));
  });
});

describe('S04: publish and unpublish (draft criteria, see docs/build-2.md)', () => {
  test('publishing an event with a tier puts it on the public list', () => {
    const { store, event } = publishedTier();
    const [summary] = listEventSummaries(store);
    assert.equal(summary.id, event.id);
    assert.equal(summary.status, 'published');
  });

  test('publishing an event with no tiers is INVALID_STATE and it stays a draft', () => {
    const store = createStore();
    const event = createEvent(store, LAGOS);
    assert.throws(() => publishEvent(store, event.id), code('INVALID_STATE'));
    assert.equal(store.events.get(event.id).status, 'draft');
  });

  test('unpublishing hides the event, blocks new bookings and keeps old ones', () => {
    const { store, event, tier } = publishedTier();
    const booking = bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 1 });
    unpublishEvent(store, event.id);
    assert.deepEqual(listEventSummaries(store), []);
    assert.throws(() => bookTickets(store, { tierId: tier.id, attendeeId: 'bayo', quantity: 1 }), code('INVALID_STATE'));
    assert.equal(findBookingByReference(store, booking.reference).status, 'pending');
  });
});

describe('S06: book tickets from a tier', () => {
  test('booking 2 of 3 seats creates a pending booking priced in whole cents, and 1 seat is left', () => {
    const { store, tier } = publishedTier(3, 500_000);
    const booking = bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 2 });
    assert.equal(booking.status, 'pending');
    assert.equal(booking.quantity, 2);
    assert.equal(booking.totalCents, 1_000_000);
    assert.ok(Number.isInteger(booking.totalCents));
    assert.equal(getTier(store, tier.id).seatsLeft, 1);
  });

  test('booking 2 with 1 seat left is SOLD_OUT and nothing changes', () => {
    const { store, tier } = publishedTier(3);
    bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 2 });
    const before = snapshot(store);
    assert.throws(() => bookTickets(store, { tierId: tier.id, attendeeId: 'bayo', quantity: 2 }), code('SOLD_OUT'));
    assert.equal(snapshot(store), before);
  });

  for (const quantity of [0, -1, 1.5, 11, '2', undefined]) {
    test(`quantity ${JSON.stringify(quantity)} is rejected with VALIDATION`, () => {
      const { store, tier } = publishedTier(20);
      assert.throws(() => bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity }), code('VALIDATION'));
      assert.equal(store.bookings.size, 0);
    });
  }

  test('10 tickets (the maximum) is allowed', () => {
    const { store, tier } = publishedTier(20);
    assert.equal(bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 10 }).quantity, 10);
  });

  test('a draft event cannot be booked', () => {
    const store = createStore();
    const event = createEvent(store, LAGOS);
    const tier = addTier(store, event.id, { name: 'G', priceCents: 100, capacity: 5 });
    assert.throws(() => bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 1 }), code('INVALID_STATE'));
  });
});

describe('Build 1 rules: lookup, cancel, waitlist', () => {
  test('a booking is found by reference, whatever the case or the dash', () => {
    const { store, tier } = publishedTier();
    const booking = bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 1 });
    assert.equal(findBookingByReference(store, booking.reference.toLowerCase().replace('-', '')).id, booking.id);
    assert.throws(() => findBookingByReference(store, 'ZZZZ-ZZZZ'), code('NOT_FOUND'));
  });

  test('cancelling releases the seats once; cancelling twice is refused', () => {
    const { store, tier } = publishedTier(3);
    const booking = bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 2 });
    assert.equal(cancelBooking(store, booking.reference).seatsLeft, 3);
    assert.throws(() => cancelBooking(store, booking.reference), code('ALREADY_CANCELLED'));
    assert.equal(getTier(store, tier.id).seatsLeft, 3);
  });

  test('changing a returned booking does not change the store', () => {
    const { store, tier } = publishedTier();
    const booking = bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 1 });
    booking.status = 'cancelled';
    assert.equal(findBookingByReference(store, booking.reference).status, 'pending');
  });

  test('the waitlist is first in, first out, and refuses repeats and tiers with seats', () => {
    const { store, tier } = publishedTier(1);
    assert.throws(() => joinWaitlist(store, { tierId: tier.id, attendeeId: 'x' }), code('INVALID_STATE'));
    bookTickets(store, { tierId: tier.id, attendeeId: 'ada', quantity: 1 });
    assert.equal(joinWaitlist(store, { tierId: tier.id, attendeeId: 'a' }).position, 1);
    assert.equal(joinWaitlist(store, { tierId: tier.id, attendeeId: 'b' }).position, 2);
    assert.throws(() => joinWaitlist(store, { tierId: tier.id, attendeeId: 'a' }), code('ALREADY_ON_WAITLIST'));
    assert.equal(peekWaitlist(store, tier.id).attendeeId, 'a');
    assert.equal(takeNextFromWaitlist(store, tier.id).attendeeId, 'a');
    assert.equal(takeNextFromWaitlist(store, tier.id).attendeeId, 'b');
    assert.equal(takeNextFromWaitlist(store, tier.id), null);
  });
});
