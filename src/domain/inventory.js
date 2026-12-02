/**
 * The booking rules: events, ticket tiers, bookings and waitlists.
 * Plain data and functions only: no I/O, no HTTP, no database.
 *
 * Every function that can fail checks everything FIRST and only then changes the
 * store, so a failed call leaves the store exactly as it was.
 *
 * Callers get copies of records, never the stored objects, so code outside this
 * module cannot change a booking's status or a tier's sold count behind our back.
 */
import { DomainError, ErrorCode } from './errors.js';
import { newId, newReference, normalizeReference } from './ids.js';
import { Queue } from './waitlistQueue.js';
import { BookingState, assertTransition } from './bookingStateMachine.js';
import { requireText, optionalText, requireInteger, requireIsoDate } from './validation.js';
import { toEventSummary } from './eventSearch.js';

export const MAX_TICKETS_PER_BOOKING = 10;

export const EventStatus = Object.freeze({
  DRAFT: 'draft',
  PUBLISHED: 'published',
});


/** All state lives here. Maps give O(1) lookup by key. */
export function createStore() {
  return {
    events: new Map(), // eventId -> event
    tiers: new Map(), // tierId -> tier
    bookings: new Map(), // bookingId -> booking
    bookingIdByReference: new Map(), // reference -> bookingId
    waitlists: new Map(), // tierId -> { queue: Queue, members: Set<attendeeId> }
  };
}

const copy = (record) => ({ ...record });
const copyEvent = (event) => ({ ...event, tierIds: [...event.tierIds] });

function getEventOrThrow(store, eventId) {
  requireText(eventId, 'eventId'); // a missing id is a bad request (VALIDATION), not NOT_FOUND
  const event = store.events.get(eventId);
  if (!event) throw new DomainError(ErrorCode.NOT_FOUND, `No event with id ${eventId}`);
  return event;
}

function getTierOrThrow(store, tierId) {
  requireText(tierId, 'tierId');
  const tier = store.tiers.get(tierId);
  if (!tier) throw new DomainError(ErrorCode.NOT_FOUND, `No ticket tier with id ${tierId}`);
  return tier;
}

function getBookingByReferenceOrThrow(store, reference) {
  requireText(reference, 'reference');
  const id = store.bookingIdByReference.get(normalizeReference(reference));
  if (id === undefined) throw new DomainError(ErrorCode.NOT_FOUND, `No booking with reference ${reference}`);
  return store.bookings.get(id);
}

/** Seats still for sale in a tier. */
export function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}

/** Create an event as a draft. Drafts are hidden from the public list until published. */
export function createEvent(store, { title, city, venue, startsAt } = {}) {
  const event = {
    id: newId(),
    title: requireText(title, 'title'),
    city: requireText(city, 'city', { maxLength: 100 }),
    venue: optionalText(venue, 'venue'),
    startsAt: requireIsoDate(startsAt, 'startsAt'),
    status: EventStatus.DRAFT,
    tierIds: [],
    createdAt: new Date().toISOString(),
  };
  store.events.set(event.id, event);
  return copyEvent(event);
}

export function getEvent(store, eventId) {
  return copyEvent(getEventOrThrow(store, eventId));
}

/** Make an event public. An event with no ticket tiers cannot be published. */
export function publishEvent(store, eventId) {
  const event = getEventOrThrow(store, eventId);
  if (event.tierIds.length === 0) {
    throw new DomainError(ErrorCode.INVALID_STATE, 'Add at least one ticket tier before publishing');
  }
  event.status = EventStatus.PUBLISHED;
  return copyEvent(event);
}

/** Hide an event again. Bookings already made are kept. */
export function unpublishEvent(store, eventId) {
  const event = getEventOrThrow(store, eventId);
  event.status = EventStatus.DRAFT;
  return copyEvent(event);
}

/** Summaries for search. The public list (the default) leaves drafts out. */
export function listEventSummaries(store, { publishedOnly = true } = {}) {
  const summaries = [];
  for (const event of store.events.values()) {
    if (publishedOnly && event.status !== EventStatus.PUBLISHED) continue;
    summaries.push(toEventSummary(event, event.tierIds.map((id) => store.tiers.get(id))));
  }
  return summaries;
}

/** Add a ticket tier. Price is whole cents (0 = free); capacity at least 1. */
export function addTier(store, eventId, { name, priceCents, capacity } = {}) {
  const event = getEventOrThrow(store, eventId);
  const tier = {
    id: newId(),
    eventId: event.id,
    name: requireText(name, 'name', { maxLength: 100 }),
    priceCents: requireInteger(priceCents, 'priceCents', { min: 0 }),
    capacity: requireInteger(capacity, 'capacity', { min: 1, max: 1_000_000 }),
    sold: 0,
  };
  store.tiers.set(tier.id, tier);
  event.tierIds.push(tier.id);
  return { ...copy(tier), seatsLeft: seatsLeft(tier) };
}

export function getTier(store, tierId) {
  const tier = getTierOrThrow(store, tierId);
  return { ...copy(tier), seatsLeft: seatsLeft(tier) };
}

/**
 * Book 1 to 10 tickets from one tier of a published event. Creates a pending booking (payment is Build 4).
 * Not enough seats -> SOLD_OUT and nothing changes.
 */
export function bookTickets(store, { tierId, attendeeId, attendeeName, quantity } = {}) {
  // 1. Check everything.
  const tier = getTierOrThrow(store, tierId);
  if (store.events.get(tier.eventId).status !== EventStatus.PUBLISHED) {
    throw new DomainError(ErrorCode.INVALID_STATE, 'This event is not on sale');
  }
  const who = requireText(attendeeId, 'attendeeId', { maxLength: 100 });
  const name = optionalText(attendeeName, 'attendeeName', { maxLength: 100 }) ?? who;
  requireInteger(quantity, 'quantity', { min: 1, max: MAX_TICKETS_PER_BOOKING });

  const left = seatsLeft(tier);
  if (quantity > left) {
    throw new DomainError(
      ErrorCode.SOLD_OUT,
      left === 0 ? `${tier.name} is sold out` : `Only ${left} seat(s) left in ${tier.name}, asked for ${quantity}`,
      { seatsLeft: left, requested: quantity },
    );
  }

  const totalCents = tier.priceCents * quantity;
  if (!Number.isSafeInteger(totalCents)) {
    throw new DomainError(ErrorCode.VALIDATION, 'Total price is too large');
  }

  let reference = newReference();
  while (store.bookingIdByReference.has(reference)) reference = newReference();

  // 2. Only now change the store.
  const booking = {
    id: newId(),
    reference,
    eventId: tier.eventId,
    tierId: tier.id,
    attendeeId: who,
    attendeeName: name,
    quantity,
    unitPriceCents: tier.priceCents,
    totalCents,
    status: BookingState.PENDING,
    createdAt: new Date().toISOString(),
    cancelledAt: null,
  };
  tier.sold += quantity;
  store.bookings.set(booking.id, booking);
  store.bookingIdByReference.set(reference, booking.id);
  return copy(booking);
}

/** O(1): one Map lookup for the id, one for the booking. Throws NOT_FOUND. */
export function findBookingByReference(store, reference) {
  return copy(getBookingByReferenceOrThrow(store, reference));
}

/**
 * Cancel a booking and release its seats exactly once.
 * Cancelling twice -> ALREADY_CANCELLED and the seats are NOT released again.
 * Returns the cancelled booking and who is now first on the tier's waitlist.
 */
export function cancelBooking(store, reference) {
  const booking = getBookingByReferenceOrThrow(store, reference);
  if (booking.status === BookingState.CANCELLED) {
    throw new DomainError(ErrorCode.ALREADY_CANCELLED, `Booking ${booking.reference} is already cancelled`);
  }
  assertTransition(booking.status, BookingState.CANCELLED);
  const tier = getTierOrThrow(store, booking.tierId);

  booking.status = BookingState.CANCELLED;
  booking.cancelledAt = new Date().toISOString();
  tier.sold -= booking.quantity;

  return { booking: copy(booking), seatsLeft: seatsLeft(tier), nextOnWaitlist: peekWaitlist(store, tier.id) };
}

/**
 * Join the waitlist for a sold-out tier. First in, first out.
 * Seats still available -> INVALID_STATE (just book instead).
 * Same person twice -> ALREADY_ON_WAITLIST.
 */
export function joinWaitlist(store, { tierId, attendeeId, attendeeName } = {}) {
  const tier = getTierOrThrow(store, tierId);
  const who = requireText(attendeeId, 'attendeeId', { maxLength: 100 });
  const name = optionalText(attendeeName, 'attendeeName', { maxLength: 100 }) ?? who;

  if (seatsLeft(tier) > 0) {
    throw new DomainError(ErrorCode.INVALID_STATE, `${tier.name} still has ${seatsLeft(tier)} seat(s); book instead`);
  }
  let waitlist = store.waitlists.get(tier.id);
  if (waitlist?.members.has(who)) {
    throw new DomainError(ErrorCode.ALREADY_ON_WAITLIST, `${name} is already on the waitlist for ${tier.name}`);
  }

  if (!waitlist) {
    waitlist = { queue: new Queue(), members: new Set() };
    store.waitlists.set(tier.id, waitlist);
  }
  const entry = { attendeeId: who, attendeeName: name, joinedAt: new Date().toISOString() };
  const position = waitlist.queue.enqueue(entry);
  waitlist.members.add(who);
  return { ...entry, tierId: tier.id, position };
}

/** Who has waited longest for this tier, or null. O(1). */
export function peekWaitlist(store, tierId) {
  const front = store.waitlists.get(tierId)?.queue.peek();
  return front ? copy(front) : null;
}

/** Remove and return the person at the front (Build 8 turns this into a timed offer). O(1). */
export function takeNextFromWaitlist(store, tierId) {
  const waitlist = store.waitlists.get(tierId);
  const front = waitlist?.queue.dequeue();
  if (!front) return null;
  waitlist.members.delete(front.attendeeId);
  return copy(front);
}

export function waitlistSize(store, tierId) {
  return store.waitlists.get(tierId)?.queue.size ?? 0;
}

/** The whole line, front to back. O(n), for display. */
export function listWaitlist(store, tierId) {
  return (store.waitlists.get(tierId)?.queue.toArray() ?? []).map(copy);
}
