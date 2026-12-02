import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/http/router.js';

const handler = () => {};

test('matches a fixed path and a path with params', () => {
  const router = new Router().get('/health', handler).post('/api/events/:id/tiers', handler);
  assert.deepEqual(router.match('GET', '/health').params, {});
  assert.deepEqual(router.match('POST', '/api/events/abc-123/tiers').params, { id: 'abc-123' });
});

test('params are decoded', () => {
  const router = new Router().get('/api/bookings/:reference', handler);
  assert.equal(router.match('GET', '/api/bookings/K7QX%2DM3TD').params.reference, 'K7QX-M3TD');
});

test('a trailing slash still matches', () => {
  assert.ok(new Router().get('/health', handler).match('GET', '/health/').handler);
});

test('an unknown path is null; a known path with the wrong method lists the allowed methods', () => {
  const router = new Router().get('/api/events', handler).post('/api/events', handler);
  assert.equal(router.match('GET', '/nope'), null);
  assert.deepEqual(router.match('DELETE', '/api/events'), { allowed: ['GET', 'POST'] });
});

test('a param never crosses a slash, and dots in patterns are literal', () => {
  const router = new Router().get('/api/events/:id', handler).get('/openapi.json', handler);
  assert.equal(router.match('GET', '/api/events/1/2'), null);
  assert.equal(router.match('GET', '/openapiXjson'), null);
});

test('a broken %-escape is not found instead of a crash', () => {
  assert.equal(new Router().get('/x/:id', handler).match('GET', '/x/%E0%A4%A'), null);
});
