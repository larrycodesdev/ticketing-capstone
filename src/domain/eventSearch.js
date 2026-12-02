/**
 * Search, filter and sort event summaries. Pure functions: a list goes in, a NEW
 * list comes out, and the input is never changed.
 *
 * Dates: event times are stored as UTC ISO strings. A date-only `from` means the
 * start of that day and a date-only `to` means the end of that day, both in UTC.
 */
import { DomainError, ErrorCode } from './errors.js';
import { mergeSort } from './sorting.js';

export const SORT_OPTIONS = Object.freeze(['date', 'price', 'availability']);

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

const invalid = (message, field) => {
  throw new DomainError(ErrorCode.VALIDATION, message, { field });
};

/**
 * The flat shape search works on, built from an event and its tiers.
 * minPriceCents is null when the event has no tiers.
 */
export function toEventSummary(event, tiers) {
  const prices = tiers.map((tier) => tier.priceCents);
  return {
    id: event.id,
    title: event.title,
    city: event.city,
    venue: event.venue ?? null,
    startsAt: event.startsAt,
    status: event.status,
    tierCount: tiers.length,
    minPriceCents: prices.length === 0 ? null : Math.min(...prices),
    seatsLeft: tiers.reduce((sum, tier) => sum + (tier.capacity - tier.sold), 0),
  };
}

const isBlank = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/** Turns a `from`/`to` bound into milliseconds since 1970. */
function parseBound(value, field, endOfDay) {
  if (typeof value !== 'string') invalid(`${field} must be a date string`, field);
  const text = value.trim();
  const time = new Date(text).getTime();
  if (Number.isNaN(time)) invalid(`${field} is not a real date`, field);
  if (DATE_ONLY.test(text)) {
    // Reject 2026-02-31, which JavaScript would quietly turn into 3 March.
    if (new Date(time).toISOString().slice(0, 10) !== text) invalid(`${field} is not a real date`, field);
    return endOfDay ? time + DAY_MS - 1 : time;
  }
  return time;
}

/**
 * @param {object[]} summaries
 * @param {{ q?: string, city?: string, from?: string, to?: string, maxPriceCents?: number, onlyAvailable?: boolean }} [criteria]
 */
export function filterEvents(summaries, criteria = {}) {
  if (!Array.isArray(summaries)) throw new TypeError('filterEvents: summaries must be an array');
  const { q, city, from, to, maxPriceCents, onlyAvailable } = criteria;

  // Validate every criterion before filtering anything.
  const needle = isBlank(q) ? null : String(q).trim().toLowerCase();
  const wantedCity = isBlank(city) ? null : String(city).trim().toLowerCase();
  const fromMs = isBlank(from) ? null : parseBound(from, 'from', false);
  const toMs = isBlank(to) ? null : parseBound(to, 'to', true);
  if (fromMs !== null && toMs !== null && fromMs > toMs) invalid('from must not be after to', 'from');
  let maxPrice = null;
  if (maxPriceCents !== undefined && maxPriceCents !== null) {
    if (!Number.isSafeInteger(maxPriceCents) || maxPriceCents < 0) {
      invalid('maxPriceCents must be a whole number of cents, 0 or more', 'maxPriceCents');
    }
    maxPrice = maxPriceCents;
  }

  return summaries.filter((event) => {
    if (needle !== null) {
      const inTitle = event.title.toLowerCase().includes(needle);
      const inVenue = (event.venue ?? '').toLowerCase().includes(needle);
      if (!inTitle && !inVenue) return false;
    }
    if (wantedCity !== null && event.city.toLowerCase() !== wantedCity) return false;
    const startMs = new Date(event.startsAt).getTime();
    if (fromMs !== null && startMs < fromMs) return false;
    if (toMs !== null && startMs > toMs) return false;
    if (maxPrice !== null && (event.minPriceCents === null || event.minPriceCents > maxPrice)) return false;
    if (onlyAvailable === true && event.seatsLeft <= 0) return false;
    return true;
  });
}

// Ties are always broken by title, then id, so the order never depends on input order.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const tieBreak = (a, b) => byText(a.title.toLowerCase(), b.title.toLowerCase()) || byText(a.id, b.id);

const COMPARATORS = {
  date: (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() || tieBreak(a, b),
  price: (a, b) => {
    if (a.minPriceCents === b.minPriceCents) return tieBreak(a, b);
    if (a.minPriceCents === null) return 1; // no price goes last
    if (b.minPriceCents === null) return -1;
    return a.minPriceCents - b.minPriceCents || tieBreak(a, b);
  },
  availability: (a, b) => b.seatsLeft - a.seatsLeft || tieBreak(a, b),
};

/** sortBy defaults to 'date'. An unknown option is a VALIDATION error. */
export function sortEvents(summaries, sortBy = 'date') {
  if (!Array.isArray(summaries)) throw new TypeError('sortEvents: summaries must be an array');
  const key = isBlank(sortBy) ? 'date' : sortBy;
  const compare = Object.hasOwn(COMPARATORS, key) ? COMPARATORS[key] : null;
  if (!compare) invalid(`sort must be one of: ${SORT_OPTIONS.join(', ')}`, 'sort');
  return mergeSort(summaries, compare);
}

/** Filter, then sort. */
export function searchEvents(summaries, criteria = {}, sortBy = 'date') {
  // Validate the sort option before doing any work, so a bad option fails fast.
  if (!isBlank(sortBy) && !Object.hasOwn(COMPARATORS, sortBy)) {
    invalid(`sort must be one of: ${SORT_OPTIONS.join(', ')}`, 'sort');
  }
  return sortEvents(filterEvents(summaries, criteria), sortBy);
}
