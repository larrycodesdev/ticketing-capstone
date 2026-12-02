/**
 * Input rules shared by the terminal core (inventory.js) and the API services,
 * so each rule is written once. Each parse* function returns clean values or
 * throws VALIDATION.
 */
import { requireText, optionalText, requireInteger, requireIsoDate } from './validation.js';

export const MAX_TICKETS_PER_BOOKING = 10;
export const MAX_TIER_CAPACITY = 1_000_000;

export function parseEventInput({ title, city, venue, startsAt } = {}) {
  return {
    title: requireText(title, 'title'),
    city: requireText(city, 'city', { maxLength: 100 }),
    venue: optionalText(venue, 'venue'),
    startsAt: requireIsoDate(startsAt, 'startsAt'),
  };
}

export function parseTierInput({ name, priceCents, capacity } = {}) {
  return {
    name: requireText(name, 'name', { maxLength: 100 }),
    priceCents: requireInteger(priceCents, 'priceCents', { min: 0 }),
    capacity: requireInteger(capacity, 'capacity', { min: 1, max: MAX_TIER_CAPACITY }),
  };
}

export function parseQuantity(quantity) {
  return requireInteger(quantity, 'quantity', { min: 1, max: MAX_TICKETS_PER_BOOKING });
}

export function seatsLeft(tier) {
  return tier.capacity - tier.sold;
}
