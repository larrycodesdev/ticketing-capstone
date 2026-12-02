import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildServer } from '../src/app.js';
import { listen, quietLogger } from './helpers.js';

let api;
let app;

beforeEach(async () => {
  app = buildServer({ logger: quietLogger() });
  const running = await listen(app.server);
  api = makeClient(running.base);
  api.close = running.close;
});
afterEach(() => api.close());

/**
 * `user: 'ada'` signs up ada@test.local once and sends her token from then on.
 * Names starting with "org" are organizers; everyone else is an attendee.
 */
function makeClient(base) {
  const tokens = new Map();
  async function tokenFor(user) {
    if (!tokens.has(user)) {
      const res = await fetch(`${base}/api/auth/signup`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: `${user}@test.local`, password: 'correct horse', role: user.startsWith('org') ? 'organizer' : 'attendee' }),
      });
      tokens.set(user, (await res.json()).token);
    }
    return tokens.get(user);
  }
  const call = async (method, path, { user, body } = {}) => {
    const headers = {};
    if (user) headers.authorization = `Bearer ${await tokenFor(user)}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { get: (p, o) => call('GET', p, o), post: (p, o) => call('POST', p, o) };
}

const EVENT = { title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre', startsAt: '2026-12-12T16:00:00Z' };

async function publishedEvent({ capacity = 3, priceCents = 500_000, event = EVENT } = {}) {
  const created = await api.post('/api/events', { user: 'org-1', body: event });
  const tier = await api.post(`/api/events/${created.body.id}/tiers`, { user: 'org-1', body: { name: 'General', priceCents, capacity } });
  await api.post(`/api/events/${created.body.id}/publish`, { user: 'org-1' });
  return { eventId: created.body.id, tierId: tier.body.id };
}

function assertError(res, status, code) {
  assert.equal(res.status, status, JSON.stringify(res.body));
  assert.equal(res.body.error.code, code);
  assert.equal(typeof res.body.error.message, 'string');
}

describe('S02/S03/S04 through the API', () => {
  test('create an event: 201, a draft, not on the public list', async () => {
    const res = await api.post('/api/events', { user: 'org-1', body: EVENT });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'draft');
    assert.equal((await api.get('/api/events')).body.count, 0);
  });

  test('missing title, missing city or a bad date: 400 VALIDATION, nothing saved', async () => {
    for (const body of [{ ...EVENT, title: '' }, { ...EVENT, city: undefined }, { ...EVENT, startsAt: '2026-13-01' }]) {
      assertError(await api.post('/api/events', { user: 'org-1', body }), 400, 'VALIDATION');
    }
    assert.equal((await app.repo.listEvents()).length, 0);
  });

  test('no token: 401 UNAUTHENTICATED', async () => {
    assertError(await api.post('/api/events', { body: EVENT }), 401, 'UNAUTHENTICATED');
  });

  test('add a tier: 0 sold and all seats left; bad price or capacity is 400; unknown event is 404', async () => {
    const { body: event } = await api.post('/api/events', { user: 'org-1', body: EVENT });
    const tier = await api.post(`/api/events/${event.id}/tiers`, { user: 'org-1', body: { name: 'General', priceCents: 500_000, capacity: 100 } });
    assert.equal(tier.status, 201);
    assert.equal(tier.body.sold, 0);
    assert.equal(tier.body.seatsLeft, 100);
    assertError(await api.post(`/api/events/${event.id}/tiers`, { user: 'org-1', body: { name: 'G', priceCents: 10.5, capacity: 5 } }), 400, 'VALIDATION');
    assertError(await api.post(`/api/events/${event.id}/tiers`, { user: 'org-1', body: { name: 'G', priceCents: 100, capacity: 0 } }), 400, 'VALIDATION');
    assertError(await api.post('/api/events/nope/tiers', { user: 'org-1', body: { name: 'G', priceCents: 1, capacity: 1 } }), 404, 'NOT_FOUND');
  });

  test('publish with no tiers is 409 INVALID_STATE; with a tier it goes public; unpublish hides it', async () => {
    const { body: event } = await api.post('/api/events', { user: 'org-1', body: EVENT });
    assertError(await api.post(`/api/events/${event.id}/publish`, { user: 'org-1' }), 409, 'INVALID_STATE');
    await api.post(`/api/events/${event.id}/tiers`, { user: 'org-1', body: { name: 'G', priceCents: 100, capacity: 5 } });
    assert.equal((await api.post(`/api/events/${event.id}/publish`, { user: 'org-1' })).body.status, 'published');
    assert.equal((await api.get('/api/events')).body.count, 1);
    await api.post(`/api/events/${event.id}/unpublish`, { user: 'org-1' });
    assert.equal((await api.get('/api/events')).body.count, 0);
  });

  test("another organizer cannot change someone's event (403), and a draft is hidden from others (404)", async () => {
    const { body: event } = await api.post('/api/events', { user: 'org-1', body: EVENT });
    assertError(await api.post(`/api/events/${event.id}/tiers`, { user: 'org-2', body: { name: 'G', priceCents: 1, capacity: 1 } }), 403, 'FORBIDDEN');
    assertError(await api.get(`/api/events/${event.id}`, { user: 'org-2' }), 404, 'NOT_FOUND');
    assert.equal((await api.get(`/api/events/${event.id}`, { user: 'org-1' })).status, 200);
  });
});

describe('S05 through the API', () => {
  test('search, filter by city and price, sort by price', async () => {
    await publishedEvent({ event: EVENT, priceCents: 500_000 });
    await publishedEvent({ event: { ...EVENT, title: 'Abuja Jazz Night', city: 'Abuja', startsAt: '2026-12-05T16:00:00Z' }, priceCents: 250_000 });
    await publishedEvent({ event: { ...EVENT, title: 'Lagos Comedy', startsAt: '2026-12-06T19:00:00Z' }, priceCents: 300_000 });

    const titles = async (qs) => (await api.get(`/api/events?${qs}`)).body.events.map((e) => e.title);
    assert.deepEqual(await titles('q=JAZZ'), ['Abuja Jazz Night']);
    assert.deepEqual(await titles('city=lagos&sort=date'), ['Lagos Comedy', 'Lagos Tech Meetup']);
    assert.deepEqual(await titles('maxPriceCents=300000&sort=price'), ['Abuja Jazz Night', 'Lagos Comedy']);
    assert.deepEqual(await titles('to=2026-12-05'), ['Abuja Jazz Night']);
  });

  test('bad query values are 400 VALIDATION', async () => {
    for (const qs of ['sort=popular', 'maxPriceCents=12.5', 'maxPriceCents=abc', 'from=yesterday', 'onlyAvailable=yes']) {
      assertError(await api.get(`/api/events?${qs}`), 400, 'VALIDATION');
    }
  });
});

describe('S06 through the API', () => {
  test('book 2 of 3: 201, pending, whole cents, 1 seat left', async () => {
    const { eventId, tierId } = await publishedEvent({ capacity: 3, priceCents: 500_000 });
    const res = await api.post('/api/bookings', { user: 'ada', body: { tierId, quantity: 2 } });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'pending');
    assert.equal(res.body.totalCents, 1_000_000);
    assert.match(res.body.reference, /^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    assert.ok(res.body.holdExpiresAt > res.body.createdAt);
    const event = await api.get(`/api/events/${eventId}`);
    assert.equal(event.body.tiers[0].seatsLeft, 1);
  });

  test('book 2 with 1 left: 409 SOLD_OUT and nothing changes', async () => {
    const { tierId } = await publishedEvent({ capacity: 1 });
    assertError(await api.post('/api/bookings', { user: 'ada', body: { tierId, quantity: 2 } }), 409, 'SOLD_OUT');
    assert.equal((await app.repo.getTier(tierId)).sold, 0);
  });

  test('quantity 0, -1, 1.5, 11 or "2": 400 VALIDATION', async () => {
    const { tierId } = await publishedEvent({ capacity: 50 });
    for (const quantity of [0, -1, 1.5, 11, '2']) {
      assertError(await api.post('/api/bookings', { user: 'ada', body: { tierId, quantity } }), 400, 'VALIDATION');
    }
  });
});

describe('S07: pay for a booking (mock payment)', () => {
  async function pendingBooking() {
    const { tierId } = await publishedEvent();
    return (await api.post('/api/bookings', { user: 'ada', body: { tierId, quantity: 1 } })).body;
  }

  test('a valid mock card: the booking becomes paid and the reference is shown', async () => {
    const booking = await pendingBooking();
    const res = await api.post(`/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_ok' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'paid');
    assert.equal(res.body.reference, booking.reference);
  });

  test('a declined card: 402 PAYMENT_DECLINED, still pending, and a retry can succeed', async () => {
    const booking = await pendingBooking();
    assertError(await api.post(`/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_declined' } }), 402, 'PAYMENT_DECLINED');
    assert.equal((await api.get(`/api/bookings/${booking.reference}`, { user: 'ada' })).body.status, 'pending');
    const retry = await api.post(`/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_ok' } });
    assert.equal(retry.body.status, 'paid');
  });

  test('a cancelled booking: 409 INVALID_TRANSITION', async () => {
    const booking = await pendingBooking();
    await api.post(`/api/bookings/${booking.reference}/cancel`, { user: 'ada' });
    assertError(await api.post(`/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_ok' } }), 409, 'INVALID_TRANSITION');
    assert.equal(app.paymentGateway.ledger.length, 0, 'the card was never charged');
  });

  test('paying again is rejected and the card is charged once', async () => {
    const booking = await pendingBooking();
    await api.post(`/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_ok' } });
    assertError(await api.post(`/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_ok' } }), 409, 'INVALID_TRANSITION');
    assert.equal(app.paymentGateway.ledger.length, 1);
  });

  test('two pay requests at the same moment charge the card once', async () => {
    const booking = await pendingBooking();
    const pay = () => api.post(`/api/bookings/${booking.reference}/pay`, { user: 'ada', body: { paymentToken: 'tok_ok' } });
    const results = await Promise.all([pay(), pay(), pay()]);
    assert.ok(results.every((r) => r.status === 200 || r.status === 409));
    assert.equal(app.paymentGateway.ledger.length, 1);
  });

  test('only the person who made a booking can pay for it or see it', async () => {
    const booking = await pendingBooking();
    assertError(await api.post(`/api/bookings/${booking.reference}/pay`, { user: 'bayo', body: { paymentToken: 'tok_ok' } }), 403, 'FORBIDDEN');
    assertError(await api.get(`/api/bookings/${booking.reference}`, { user: 'bayo' }), 403, 'FORBIDDEN');
  });
});

describe('cancel (unpaid only until Build 8)', () => {
  test('cancelling releases the seats once; a second cancel is 409', async () => {
    const { tierId } = await publishedEvent({ capacity: 3 });
    const booking = (await api.post('/api/bookings', { user: 'ada', body: { tierId, quantity: 2 } })).body;
    assert.equal((await api.post(`/api/bookings/${booking.reference}/cancel`, { user: 'ada' })).body.status, 'cancelled');
    assertError(await api.post(`/api/bookings/${booking.reference}/cancel`, { user: 'ada' }), 409, 'ALREADY_CANCELLED');
    assert.equal((await app.repo.getTier(tierId)).sold, 0);
  });
});
