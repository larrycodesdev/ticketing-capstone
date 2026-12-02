import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { filterEvents, sortEvents, searchEvents } from '../src/domain/eventSearch.js';

const summary = (overrides) => ({
  id: overrides.title, venue: null, status: 'published', tierCount: 1, minPriceCents: 1000, seatsLeft: 10, ...overrides,
});

const EVENTS = Object.freeze([
  summary({ id: 'e1', title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2026-12-12T16:00:00.000Z', minPriceCents: 500_000, seatsLeft: 40 }),
  summary({ id: 'e2', title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Jabi Lake', startsAt: '2026-12-05T16:00:00.000Z', minPriceCents: 250_000, seatsLeft: 0 }),
  summary({ id: 'e3', title: 'Lagos Comedy Live', city: 'Lagos', venue: 'Eko Hotel', startsAt: '2026-12-06T19:00:00.000Z', minPriceCents: 300_000, seatsLeft: 200 }),
  summary({ id: 'e4', title: 'Free Workshop', city: 'LAGOS', startsAt: '2026-12-20T09:00:00.000Z', minPriceCents: null, tierCount: 0, seatsLeft: 0 }),
]);
const ids = (list) => list.map((e) => e.id);

describe('S05: search, filter and sort published events', () => {
  test('searching "JAZZ" returns only Abuja Jazz Night', () => {
    assert.deepEqual(ids(filterEvents(EVENTS, { q: 'JAZZ' })), ['e2']);
  });

  test('search also matches the venue', () => {
    assert.deepEqual(ids(filterEvents(EVENTS, { q: 'eko' })), ['e3']);
  });

  test('city "lagos" returns only Lagos events, whatever the capital letters', () => {
    assert.deepEqual(ids(filterEvents(EVENTS, { city: 'lagos' })), ['e1', 'e3', 'e4']);
  });

  test('a maximum price keeps events whose cheapest tier fits, cheapest first, and leaves out events with no tiers', () => {
    assert.deepEqual(ids(searchEvents(EVENTS, { maxPriceCents: 300_000 }, 'price')), ['e2', 'e3']);
  });

  test('the price boundary is inclusive', () => {
    assert.deepEqual(ids(filterEvents(EVENTS, { maxPriceCents: 250_000 })), ['e2']);
  });

  test('sorting by date puts the earlier event first, and same-day events stay in title order', () => {
    const sameDay = [
      summary({ id: 'z', title: 'Zebra Party', city: 'Lagos', startsAt: '2026-12-01T18:00:00.000Z' }),
      summary({ id: 'a', title: 'Art Show', city: 'Lagos', startsAt: '2026-12-01T18:00:00.000Z' }),
      summary({ id: 'm', title: 'Morning Run', city: 'Lagos', startsAt: '2026-12-01T07:00:00.000Z' }),
    ];
    assert.deepEqual(ids(sortEvents(sameDay, 'date')), ['m', 'a', 'z']);
  });

  test('an event at 5 PM on 5 December is included when filtering up to 2026-12-05', () => {
    assert.deepEqual(ids(filterEvents(EVENTS, { to: '2026-12-05' })), ['e2']);
  });

  test('from is inclusive too', () => {
    assert.deepEqual(ids(filterEvents(EVENTS, { from: '2026-12-12', to: '2026-12-12' })), ['e1']);
  });

  for (const [label, criteria, sortBy] of [
    ['a bad date', { from: 'tomorrow' }, 'date'],
    ['a date that does not exist', { to: '2026-02-30' }, 'date'],
    ['a fractional price', { maxPriceCents: 99.5 }, 'date'],
    ['a price given as text', { maxPriceCents: '1000' }, 'date'],
    ['a negative price', { maxPriceCents: -1 }, 'date'],
    ['from after to', { from: '2026-12-10', to: '2026-12-01' }, 'date'],
    ['an unknown sort option', {}, 'popularity'],
    ['a sort option that is an Object property', {}, 'constructor'],
  ]) {
    test(`${label} is rejected with VALIDATION`, () => {
      assert.throws(() => searchEvents(EVENTS, criteria, sortBy), (error) => error.code === 'VALIDATION');
    });
  }

  test('searching, filtering and sorting never change the original list', () => {
    const list = EVENTS.map((e) => ({ ...e }));
    const before = JSON.stringify(list);
    searchEvents(list, { city: 'lagos', maxPriceCents: 1_000_000 }, 'price');
    sortEvents(list, 'availability');
    filterEvents(list, { q: 'a' });
    assert.equal(JSON.stringify(list), before);
  });
});

describe('sorting options', () => {
  test('price puts events with no price last', () => {
    assert.deepEqual(ids(sortEvents(EVENTS, 'price')), ['e2', 'e3', 'e1', 'e4']);
  });

  test('availability puts most seats first and breaks ties by title', () => {
    assert.deepEqual(ids(sortEvents(EVENTS, 'availability')), ['e3', 'e1', 'e2', 'e4']);
  });

  test('onlyAvailable drops sold-out events', () => {
    assert.deepEqual(ids(filterEvents(EVENTS, { onlyAvailable: true })), ['e1', 'e3']);
  });

  test('an empty list stays empty; no criteria returns everything sorted by date', () => {
    assert.deepEqual(searchEvents([], { q: 'x' }), []);
    assert.deepEqual(ids(searchEvents(EVENTS)), ['e2', 'e3', 'e1', 'e4']);
  });
});
