import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/lib/password.js';
import { signToken, verifyToken } from '../src/lib/token.js';
import { buildServer } from '../src/app.js';
import { listen, quietLogger } from './helpers.js';

const SECRET = 'test-secret-that-is-at-least-32-characters-long';

describe('password hashing', () => {
  test('a hash verifies the right password and refuses a wrong one', async () => {
    const stored = await hashPassword('correct horse battery');
    assert.ok(await verifyPassword('correct horse battery', stored));
    assert.equal(await verifyPassword('correct horse batterY', stored), false);
    assert.doesNotMatch(stored, /correct horse/);
  });

  test('the same password hashes differently each time (random salt)', async () => {
    assert.notEqual(await hashPassword('same password'), await hashPassword('same password'));
  });

  test('a broken stored value is a no, not a crash', async () => {
    assert.equal(await verifyPassword('x', 'not-a-hash'), false);
    assert.equal(await verifyPassword('x', null), false);
  });
});

describe('tokens (HS256)', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const token = signToken({ sub: 'u1', role: 'attendee' }, SECRET, { ttlSeconds: 3600, now });
  const [header, payload, signature] = token.split('.');
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

  test('a fresh token verifies and carries its claims', () => {
    const claims = verifyToken(token, SECRET, { now });
    assert.equal(claims.sub, 'u1');
    assert.equal(claims.exp - claims.iat, 3600);
  });

  test('an expired token is refused (and one second before is fine)', () => {
    assert.ok(verifyToken(token, SECRET, { now: new Date(now.getTime() + 3599_000) }));
    assert.equal(verifyToken(token, SECRET, { now: new Date(now.getTime() + 3600_000) }), null);
  });

  test('an edited payload is refused: the signature no longer matches', () => {
    const edited = b64({ ...JSON.parse(Buffer.from(payload, 'base64url')), role: 'organizer' });
    assert.equal(verifyToken(`${header}.${edited}.${signature}`, SECRET, { now }), null);
  });

  test('alg "none" with no signature is refused', () => {
    assert.equal(verifyToken(`${b64({ alg: 'none', typ: 'JWT' })}.${payload}.`, SECRET, { now }), null);
  });

  test('any alg but HS256 is refused, even with a matching HMAC', async () => {
    const { createHmac } = await import('node:crypto');
    const h = b64({ alg: 'HS512', typ: 'JWT' });
    const sig = createHmac('sha256', SECRET).update(`${h}.${payload}`).digest('base64url');
    assert.equal(verifyToken(`${h}.${payload}.${sig}`, SECRET, { now }), null);
  });

  test('another secret, garbage and the wrong number of parts are refused', () => {
    assert.equal(verifyToken(token, 'another-secret-that-is-also-32-characters', { now }), null);
    for (const bad of ['', 'abc', 'a.b', 'a.b.c.d', `${header}.!!!.${signature}`, null]) assert.equal(verifyToken(bad, SECRET, { now }), null);
  });

  test('a short secret is refused when signing', () => {
    assert.throws(() => signToken({ sub: 'u1' }, 'short'), /at least 32/);
  });
});

describe('S01 and S13 through the API', () => {
  let base;
  let close;
  let clock = new Date('2026-12-01T12:00:00Z');

  before(async () => {
    const { server } = buildServer({ logger: quietLogger(), authSecret: SECRET, tokenTtlSeconds: 3600, clock: { now: () => clock } });
    ({ base, close } = await listen(server));
  });
  after(() => close());

  const call = async (method, path, { token, body } = {}) => {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, text };
  };
  const signup = async (email, role = 'attendee') => (await call('POST', '/api/auth/signup', { body: { email, password: 'long enough pw', role } })).body.token;

  test('S01: sign up with a new email and an 8+ character password gives an attendee and a signed token', async () => {
    const res = await call('POST', '/api/auth/signup', { body: { email: 'New@Example.com', password: '12345678' } });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, 'attendee');
    assert.equal(res.body.user.email, 'new@example.com');
    assert.equal(res.body.token.split('.').length, 3);
    assert.doesNotMatch(res.text, /12345678|password|scrypt/i, 'no password or hash in the reply');
  });

  test('S01: the password is stored only as a hash', async () => {
    const app = buildServer({ logger: quietLogger(), authSecret: SECRET });
    await app.authService.signup({ email: 'hash@test.local', password: 'plain text pw' });
    const row = app.repo.db.prepare("SELECT password_hash FROM users WHERE email = 'hash@test.local'").get();
    assert.match(row.password_hash, /^scrypt\$/);
    assert.doesNotMatch(row.password_hash, /plain text pw/);
  });

  test('S01: a password under 8 characters or a bad email is VALIDATION', async () => {
    assert.equal((await call('POST', '/api/auth/signup', { body: { email: 'short@test.local', password: '1234567' } })).body.error.code, 'VALIDATION');
    assert.equal((await call('POST', '/api/auth/signup', { body: { email: 'not-an-email', password: '12345678' } })).body.error.code, 'VALIDATION');
    assert.equal((await call('POST', '/api/auth/signup', { body: { email: 'r@test.local', password: '12345678', role: 'admin' } })).body.error.code, 'VALIDATION');
  });

  test('S01: an email that is already registered is EMAIL_TAKEN, whatever the capital letters', async () => {
    await signup('taken@test.local');
    const res = await call('POST', '/api/auth/signup', { body: { email: 'TAKEN@test.local', password: '12345678' } });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'EMAIL_TAKEN');
  });

  test('S01: correct credentials log in and return a signed token', async () => {
    await signup('login@test.local');
    const res = await call('POST', '/api/auth/login', { body: { email: 'login@test.local', password: 'long enough pw' } });
    assert.equal(res.status, 200);
    const me = await call('GET', '/api/auth/me', { token: res.body.token });
    assert.equal(me.body.user.email, 'login@test.local');
  });

  test('S01: a wrong password and an unknown email give the same INVALID_CREDENTIALS reply', async () => {
    await signup('same@test.local');
    const wrongPassword = await call('POST', '/api/auth/login', { body: { email: 'same@test.local', password: 'nope nope' } });
    const unknownEmail = await call('POST', '/api/auth/login', { body: { email: 'nobody@test.local', password: 'nope nope' } });
    assert.equal(wrongPassword.status, 401);
    assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
    assert.deepEqual(wrongPassword.body, unknownEmail.body);
  });

  test('S01: a missing, edited or expired token is UNAUTHENTICATED', async () => {
    const token = await signup('expiring@test.local');
    const [h, p, s] = token.split('.');
    const edited = `${h}.${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(p, 'base64url')), role: 'organizer' })).toString('base64url')}.${s}`;
    for (const t of [undefined, edited, 'garbage']) {
      const res = await call('GET', '/api/auth/me', { token: t });
      assert.equal(res.status, 401);
      assert.equal(res.body.error.code, 'UNAUTHENTICATED');
    }
    clock = new Date(clock.getTime() + 3601_000); // an hour later
    try {
      assert.equal((await call('GET', '/api/auth/me', { token })).body.error.code, 'UNAUTHENTICATED');
    } finally {
      clock = new Date(clock.getTime() - 3601_000);
    }
  });

  describe('S13: private data', () => {
    let orgA; let orgB; let ada; let bayo; let eventId; let reference;

    before(async () => {
      orgA = await signup('orga@test.local', 'organizer');
      orgB = await signup('orgb@test.local', 'organizer');
      ada = await signup('ada@test.local');
      bayo = await signup('bayo@test.local');
      eventId = (await call('POST', '/api/events', { token: orgA, body: { title: 'Private', city: 'Lagos', startsAt: '2027-01-01T18:00:00Z' } })).body.id;
      const tier = (await call('POST', `/api/events/${eventId}/tiers`, { token: orgA, body: { name: 'G', priceCents: 1000, capacity: 10 } })).body;
      await call('POST', `/api/events/${eventId}/publish`, { token: orgA });
      reference = (await call('POST', '/api/bookings', { token: ada, body: { tierId: tier.id, quantity: 1 } })).body.reference;
      await call('POST', '/api/bookings', { token: bayo, body: { tierId: tier.id, quantity: 2 } });
    });

    test("attendee B asking for attendee A's booking is FORBIDDEN", async () => {
      const res = await call('GET', `/api/bookings/${reference}`, { token: bayo });
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'FORBIDDEN');
      assert.equal((await call('POST', `/api/bookings/${reference}/cancel`, { token: bayo })).body.error.code, 'FORBIDDEN');
    });

    test('the list of bookings has only the caller\'s own', async () => {
      const res = await call('GET', '/api/bookings', { token: ada });
      assert.equal(res.body.count, 1);
      assert.equal(res.body.bookings[0].reference, reference);
      assert.equal(res.body.bookings[0].eventTitle, 'Private');
    });

    test("organizer B editing organizer A's event is FORBIDDEN", async () => {
      for (const [method, path, body] of [
        ['PATCH', `/api/events/${eventId}`, { title: 'Hijacked' }],
        ['POST', `/api/events/${eventId}/tiers`, { name: 'Free', priceCents: 0, capacity: 100 }],
        ['POST', `/api/events/${eventId}/unpublish`],
        ['GET', `/api/organizer/events/${eventId}/bookings`],
      ]) {
        const res = await call(method, path, { token: orgB, body });
        assert.equal(res.status, 403, `${method} ${path}`);
        assert.equal(res.body.error.code, 'FORBIDDEN');
      }
      assert.equal((await call('GET', `/api/events/${eventId}`)).body.title, 'Private');
    });

    test('organizer A sees bookings for their own event, and can edit it', async () => {
      assert.equal((await call('GET', `/api/organizer/events/${eventId}/bookings`, { token: orgA })).body.count, 2);
      assert.equal((await call('PATCH', `/api/events/${eventId}`, { token: orgA, body: { venue: 'New Hall' } })).body.venue, 'New Hall');
      assert.equal((await call('GET', '/api/organizer/events', { token: orgB })).body.count, 0);
    });

    test('an attendee account creating an event is FORBIDDEN', async () => {
      const res = await call('POST', '/api/events', { token: ada, body: { title: 'X', city: 'Lagos', startsAt: '2027-01-01T18:00:00Z' } });
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'FORBIDDEN');
    });

    test('an organizer cannot book tickets, and staff cannot create events (the server checks roles)', async () => {
      const staff = await signup('staff@test.local', 'staff');
      assert.equal((await call('POST', '/api/bookings', { token: orgA, body: { tierId: 'x', quantity: 1 } })).body.error.code, 'FORBIDDEN');
      assert.equal((await call('POST', '/api/events', { token: staff, body: {} })).body.error.code, 'FORBIDDEN');
    });
  });
});
