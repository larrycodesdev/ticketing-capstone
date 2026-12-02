/**
 * Every route the server answers. Handlers only translate HTTP <-> service calls:
 * the rules live in src/services/ and src/domain/.
 */
import { Router } from './router.js';
import { DomainError, ErrorCode } from '../domain/errors.js';

/** Until Build 7 the caller names themselves with an x-user-id header. */
function requireUserId(headers) {
  const id = headers['x-user-id'];
  if (typeof id !== 'string' || id.trim() === '') {
    throw new DomainError(ErrorCode.UNAUTHENTICATED, 'Send an x-user-id header');
  }
  return id.trim();
}

const optionalUserId = (headers) => (typeof headers['x-user-id'] === 'string' && headers['x-user-id'].trim()) || null;

/** Query strings are text: turn them into the types the search rules expect. */
export function parseSearchQuery(query) {
  const text = (name) => {
    const value = query.get(name);
    return value === null || value.trim() === '' ? undefined : value;
  };
  let maxPriceCents;
  const rawPrice = text('maxPriceCents');
  if (rawPrice !== undefined) {
    if (!/^\d{1,15}$/.test(rawPrice.trim())) {
      throw new DomainError(ErrorCode.VALIDATION, 'maxPriceCents must be a whole number of cents', { field: 'maxPriceCents' });
    }
    maxPriceCents = Number(rawPrice);
  }
  const available = text('onlyAvailable');
  if (available !== undefined && !['true', 'false'].includes(available)) {
    throw new DomainError(ErrorCode.VALIDATION, 'onlyAvailable must be true or false', { field: 'onlyAvailable' });
  }
  return {
    criteria: { q: text('q'), city: text('city'), from: text('from'), to: text('to'), maxPriceCents, onlyAvailable: available === 'true' },
    sortBy: text('sort'),
  };
}

const bodyOf = (body) => (body && typeof body === 'object' && !Array.isArray(body) ? body : {});

export function buildRouter({ eventService, bookingService } = {}) {
  const router = new Router();

  router.get('/health', () => ({ body: { status: 'ok' } }));
  if (!eventService || !bookingService) return router;

  // Events
  router.get('/api/events', async ({ query }) => {
    const { criteria, sortBy } = parseSearchQuery(query);
    const events = await eventService.search(criteria, sortBy);
    return { body: { events, count: events.length } };
  });
  router.post('/api/events', async ({ headers, body }) => ({
    status: 201, body: await eventService.createEvent(requireUserId(headers), bodyOf(body)),
  }));
  router.get('/api/events/:id', async ({ params, headers }) => ({
    body: await eventService.getEvent(params.id, optionalUserId(headers)),
  }));
  router.post('/api/events/:id/tiers', async ({ params, headers, body }) => ({
    status: 201, body: await eventService.addTier(requireUserId(headers), params.id, bodyOf(body)),
  }));
  router.post('/api/events/:id/publish', async ({ params, headers }) => ({
    body: await eventService.publish(requireUserId(headers), params.id),
  }));
  router.post('/api/events/:id/unpublish', async ({ params, headers }) => ({
    body: await eventService.unpublish(requireUserId(headers), params.id),
  }));

  // Bookings
  router.post('/api/bookings', async ({ headers, body }) => ({
    status: 201, body: await bookingService.book(requireUserId(headers), bodyOf(body)),
  }));
  router.get('/api/bookings/:reference', async ({ params, headers }) => ({
    body: await bookingService.get(requireUserId(headers), params.reference),
  }));
  router.post('/api/bookings/:reference/pay', async ({ params, headers, body }) => ({
    body: await bookingService.pay(requireUserId(headers), params.reference, bodyOf(body)),
  }));
  router.post('/api/bookings/:reference/cancel', async ({ params, headers }) => ({
    body: await bookingService.cancel(requireUserId(headers), params.reference),
  }));

  return router;
}
