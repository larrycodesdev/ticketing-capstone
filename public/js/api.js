/**
 * The ONLY file the pages use to get or change data. Pages never call fetch.
 * Build 6: answers from mockData.js, with the same shapes and error codes as the
 * real API (docs/api-examples.md). Build 7 swaps the inside for fetch; the pages do not change.
 */
import { MOCK_EVENTS, MOCK_HOLD_MINUTES } from './mockData.js';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const events = structuredClone(MOCK_EVENTS);
const bookings = new Map();
const delay = (value) => new Promise((resolve) => setTimeout(() => resolve(structuredClone(value)), 250));
const fail = (status, code, message) => new Promise((_, reject) => setTimeout(() => reject(new ApiError(status, code, message)), 250));

const seatsLeft = (tier) => tier.capacity - tier.sold;
const withSeats = (event) => ({ ...event, tiers: event.tiers.map((t) => ({ ...t, seatsLeft: seatsLeft(t) })) });
const summary = (event) => ({
  id: event.id, title: event.title, city: event.city, venue: event.venue, startsAt: event.startsAt, status: event.status,
  tierCount: event.tiers.length,
  minPriceCents: event.tiers.length ? Math.min(...event.tiers.map((t) => t.priceCents)) : null,
  seatsLeft: event.tiers.reduce((sum, t) => sum + seatsLeft(t), 0),
});

/** Same query parameters as GET /api/events. (A simplified copy of the server's search, for the mock only.) */
export function listEvents({ q, city, maxPriceCents, sort = 'date' } = {}) {
  if (!['date', 'price', 'availability'].includes(sort)) return fail(400, 'VALIDATION', 'Unknown sort option');
  const needle = q?.trim().toLowerCase();
  let list = events.filter((e) => e.status === 'published').map(summary).filter((e) =>
    (!needle || e.title.toLowerCase().includes(needle) || (e.venue ?? '').toLowerCase().includes(needle))
    && (!city || e.city.toLowerCase() === city.trim().toLowerCase())
    && (maxPriceCents === undefined || (e.minPriceCents !== null && e.minPriceCents <= maxPriceCents)));
  const byTitle = (a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  const compare = {
    date: (a, b) => a.startsAt.localeCompare(b.startsAt) || byTitle(a, b),
    price: (a, b) => (a.minPriceCents ?? Infinity) - (b.minPriceCents ?? Infinity) || byTitle(a, b),
    availability: (a, b) => b.seatsLeft - a.seatsLeft || byTitle(a, b),
  }[sort];
  list = list.toSorted(compare);
  return delay({ events: list, count: list.length });
}

export function getEvent(id) {
  const event = events.find((e) => e.id === id && e.status === 'published');
  return event ? delay(withSeats(event)) : fail(404, 'NOT_FOUND', 'That event does not exist or is no longer on sale.');
}

/** The distinct cities, for the city filter. */
export function listCities() {
  return delay([...new Set(events.map((e) => e.city))].sort());
}

let referenceCounter = 0;
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
function mockReference() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const code = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
export function createBooking({ tierId, quantity }) {
  const event = events.find((e) => e.tiers.some((t) => t.id === tierId));
  const tier = event?.tiers.find((t) => t.id === tierId);
  if (!tier) return fail(404, 'NOT_FOUND', 'That ticket type no longer exists.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) return fail(400, 'VALIDATION', 'Choose between 1 and 10 tickets.');
  if (quantity > seatsLeft(tier)) return fail(409, 'SOLD_OUT', seatsLeft(tier) === 0 ? `${tier.name} is sold out` : `Only ${seatsLeft(tier)} left in ${tier.name}`);
  tier.sold += quantity;
  referenceCounter += 1;
  const now = Date.now();
  const booking = {
    id: `bk-${referenceCounter}`, reference: mockReference(), eventId: event.id, tierId,
    attendeeId: 'mock-user', quantity, unitPriceCents: tier.priceCents, totalCents: tier.priceCents * quantity, status: 'pending',
    createdAt: new Date(now).toISOString(), holdExpiresAt: new Date(now + MOCK_HOLD_MINUTES * 60_000).toISOString(),
    paidAt: null, cancelledAt: null, chargeId: null,
  };
  bookings.set(booking.reference, booking);
  return delay(booking);
}

export function pay(reference, { paymentToken }) {
  const booking = bookings.get(reference);
  if (!booking) return fail(404, 'NOT_FOUND', 'Booking not found.');
  if (booking.status !== 'pending') return fail(409, 'INVALID_TRANSITION', `A ${booking.status} booking cannot be paid.`);
  if (paymentToken !== 'tok_ok') return fail(402, 'PAYMENT_DECLINED', 'Card declined');
  Object.assign(booking, { status: 'paid', paidAt: new Date().toISOString(), chargeId: `ch_mock_${booking.id}` });
  return delay(booking);
}
