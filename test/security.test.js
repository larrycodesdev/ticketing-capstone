// Build 9: check-in over HTTP (roles), security headers, rate limits, and CSP-safe pages.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildServer } from '../src/app.js';
import { testClock } from '../src/lib/clock.js';
import { createRateLimiter } from '../src/lib/rateLimit.js';
import { loadConfig } from '../src/config.js';
import { CONTENT_SECURITY_POLICY } from '../src/http/securityHeaders.js';
import { listen, quietLogger } from './helpers.js';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));

function client(base) {
  return async (method, path, { body, token } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
    return { status: res.status, headers: res.headers, body: res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text() };
  };
}

describe('check-in over HTTP', () => {
  let srv;
  let call;
  const t = {};
  let eventId;
  let paid;
  before(async () => {
    const app = buildServer({ logger: quietLogger(), publicDir, rateLimits: null });
    srv = await listen(app.server);
    call = client(srv.base);
    const signup = async (email, role) => (await call('POST', '/api/auth/signup', { body: { email, password: 'long enough pw', role } })).body.token;
    t.org = await signup('org@test.local', 'organizer');
    t.ada = await signup('ada@test.local', 'attendee');
    t.sam = await signup('sam@test.local', 'staff');
    t.uche = await signup('uche@test.local', 'staff');
    const startsAt = new Date(Date.now() + 10 * 86_400_000).toISOString();
    eventId = (await call('POST', '/api/events', { token: t.org, body: { title: 'Gig', city: 'Lagos', startsAt } })).body.id;
    const tier = (await call('POST', `/api/events/${eventId}/tiers`, { token: t.org, body: { name: 'GA', priceCents: 500000, capacity: 10 } })).body;
    await call('POST', `/api/events/${eventId}/publish`, { token: t.org });
    const booking = (await call('POST', '/api/bookings', { token: t.ada, body: { tierId: tier.id, quantity: 1 } })).body;
    paid = (await call('POST', `/api/bookings/${booking.reference}/pay`, { token: t.ada, body: { paymentToken: 'tok_ok' } })).body;
  });
  after(() => srv.close());

  test('the attendee sees their ticket code; the organizer\'s booking list does not carry it', async () => {
    assert.match(paid.ticketCode, /^T1\./);
    const mine = (await call('GET', '/api/bookings', { token: t.ada })).body.bookings;
    assert.equal(mine[0].ticketCode, paid.ticketCode);
    const forOrganizer = (await call('GET', `/api/organizer/events/${eventId}/bookings`, { token: t.org })).body;
    assert.equal(JSON.stringify(forOrganizer).includes(paid.ticketCode), false);
  });

  test('the organizer puts staff on the door list; staff see the event', async () => {
    const res = await call('POST', `/api/events/${eventId}/staff`, { token: t.org, body: { email: 'sam@test.local' } });
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.staff.map((s) => s.email), ['sam@test.local']);
    const mine = (await call('GET', '/api/staff/events', { token: t.sam })).body;
    assert.deepEqual(mine.events.map((e) => e.id), [eventId]);
    assert.equal((await call('POST', `/api/events/${eventId}/staff`, { token: t.ada, body: { email: 'sam@test.local' } })).status, 403);
  });

  test('S14: an attendee account cannot scan (FORBIDDEN); no token is 401', async () => {
    const res = await call('POST', '/api/checkin', { token: t.ada, body: { code: paid.ticketCode, eventId } });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.equal((await call('POST', '/api/checkin', { body: { code: paid.ticketCode, eventId } })).status, 401);
    assert.equal((await call('POST', '/api/checkin', { token: t.org, body: { code: paid.ticketCode, eventId } })).status, 403);
  });

  test('staff not on the door list get 403', async () => {
    const res = await call('POST', '/api/checkin', { token: t.uche, body: { code: paid.ticketCode, eventId } });
    assert.equal(res.status, 403);
  });

  test('a forged code is 400 INVALID_TICKET', async () => {
    const res = await call('POST', '/api/checkin', { token: t.sam, body: { code: paid.ticketCode.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), eventId } });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_TICKET');
  });

  test('S14 and S15: first scan admits, the second is 409 with the first time', async () => {
    const first = await call('POST', '/api/checkin', { token: t.sam, body: { code: paid.ticketCode, eventId } });
    assert.equal(first.status, 200);
    assert.equal(first.body.admitted, true);
    assert.equal(first.body.ticket.reference, paid.reference);
    assert.equal(JSON.stringify(first.body).includes('ada@test.local'), false, 'no email at the door');
    const second = await call('POST', '/api/checkin', { token: t.sam, body: { code: paid.ticketCode, eventId } });
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'ALREADY_CHECKED_IN');
    assert.equal(second.body.error.details.checkedInAt, first.body.ticket.checkedInAt);
  });
});

describe('security headers', () => {
  let srv;
  let call;
  before(async () => {
    srv = await listen(buildServer({ logger: quietLogger(), publicDir }).server);
    call = client(srv.base);
  });
  after(() => srv.close());

  for (const [what, path] of [['an API response', '/health'], ['a page', '/index.html'], ['a script', '/js/qr.js'], ['an error', '/api/nope'], ['a missing file', '/nope.html']]) {
    test(`${what} carries CSP, nosniff and Referrer-Policy`, async () => {
      const { headers } = await call('GET', path);
      assert.equal(headers.get('content-security-policy'), CONTENT_SECURITY_POLICY);
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headers.get('referrer-policy'), 'no-referrer');
      assert.equal(headers.get('x-frame-options'), 'DENY');
    });
  }

  test('the CSP allows no inline scripts, no eval and no other sites', () => {
    assert.match(CONTENT_SECURITY_POLICY, /script-src 'self'(;|$)/);
    assert.doesNotMatch(CONTENT_SECURITY_POLICY, /unsafe-inline|unsafe-eval|\*|https?:/);
  });

  test('no page has an inline script, an inline event handler or a style attribute (the CSP would block them)', () => {
    for (const file of readdirSync(publicDir).filter((f) => f.endsWith('.html'))) {
      const html = readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
      for (const tag of html.match(/<script\b[^>]*>/gi) ?? []) assert.match(tag, /\bsrc=/, `${file}: ${tag}`);
      assert.doesNotMatch(html, /\son[a-z]+\s*=/i, `${file} has an inline event handler`);
      assert.doesNotMatch(html, /\sstyle\s*=/i, `${file} has a style attribute`);
    }
  });
});

describe('rate limits', () => {
  test('the limiter allows `limit` attempts per window, then RATE_LIMITED with Retry-After', () => {
    let now = 0;
    const limiter = createRateLimiter({ limit: 3, windowMs: 60_000, now: () => now });
    for (let i = 0; i < 3; i += 1) limiter.hit('1.2.3.4');
    assert.throws(() => limiter.hit('1.2.3.4'), (error) => error.code === 'RATE_LIMITED' && error.headers['Retry-After'] === '60');
    limiter.hit('5.6.7.8'); // other addresses are not affected
    now = 59_999;
    assert.throws(() => limiter.hit('1.2.3.4'), (error) => error.headers['Retry-After'] === '1');
    now = 60_000;
    limiter.hit('1.2.3.4'); // a new window
  });

  test('login: the 11th attempt from one address in 15 minutes is 429, right password or not', async () => {
    const clock = testClock('2027-01-01T00:00:00Z');
    const srv = await listen(buildServer({ logger: quietLogger(), clock }).server);
    const call = client(srv.base);
    try {
      await call('POST', '/api/auth/signup', { body: { email: 'rl@test.local', password: 'right password' } });
      for (let i = 0; i < 10; i += 1) {
        assert.equal((await call('POST', '/api/auth/login', { body: { email: 'rl@test.local', password: `guess ${i}!!` } })).status, 401);
      }
      const blocked = await call('POST', '/api/auth/login', { body: { email: 'rl@test.local', password: 'right password' } });
      assert.equal(blocked.status, 429);
      assert.equal(blocked.body.error.code, 'RATE_LIMITED');
      assert.ok(Number(blocked.headers.get('retry-after')) > 0);
      clock.advance({ minutes: 15 });
      assert.equal((await call('POST', '/api/auth/login', { body: { email: 'rl@test.local', password: 'right password' } })).status, 200);
    } finally {
      await srv.close();
    }
  });

  test('check-in is limited too', async () => {
    const srv = await listen(buildServer({ logger: quietLogger(), rateLimits: { checkin: { limit: 2, windowMs: 60_000 } } }).server);
    const call = client(srv.base);
    try {
      const token = (await call('POST', '/api/auth/signup', { body: { email: 's@test.local', password: 'long enough pw', role: 'staff' } })).body.token;
      const codes = [];
      for (let i = 0; i < 3; i += 1) codes.push((await call('POST', '/api/checkin', { token, body: { code: 'x', eventId: 'none' } })).status);
      assert.deepEqual(codes, [404, 404, 429]);
    } finally {
      await srv.close();
    }
  });
});

describe('secrets', () => {
  test('TICKET_SECRET is required in production, with no default', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production', AUTH_SECRET: 'a'.repeat(32) }), /TICKET_SECRET must be set/);
    assert.equal(loadConfig({ NODE_ENV: 'production', AUTH_SECRET: 'a'.repeat(32), TICKET_SECRET: 'b'.repeat(32) }).ticketSecret, 'b'.repeat(32));
  });

  test('a short TICKET_SECRET is refused', () => {
    assert.throws(() => loadConfig({ AUTH_SECRET: 'a'.repeat(32), TICKET_SECRET: 'short' }), /at least 32/);
  });

  test('the ticket secret must differ from the login secret', () => {
    const same = 'x'.repeat(40);
    assert.throws(() => buildServer({ authSecret: same, ticketSecret: same }), /different/);
  });
});
