/**
 * Every route the server answers. Handlers only translate HTTP <-> service calls and say
 * who may call them (guards); the rules live in src/services/ and src/domain/.
 */
import { Router } from './router.js';
import { DomainError, ErrorCode } from '../domain/errors.js';
import { createGuards } from './guards.js';
import { clientIp } from '../lib/rateLimit.js';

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

export function buildRouter({ authService, eventService, bookingService, waitlistService, checkinService, limiters = {} } = {}) {
  const router = new Router();
  router.get('/health', () => ({ body: { status: 'ok' } }));
  if (!authService || !eventService || !bookingService) return router;

  const { requireUser, optionalUser, requireRole } = createGuards(authService);
  const organizer = (req) => requireRole(req, 'organizer');
  const attendee = (req) => requireRole(req, 'attendee');

  // Accounts
  router.post('/api/auth/signup', async ({ body }) => ({ status: 201, body: await authService.signup(bodyOf(body)) }));
  router.post('/api/auth/login', async ({ body, req }) => {
    limiters.login?.hit(clientIp(req)); // counted before the password is checked, so guessing is slowed either way
    return { body: await authService.login(bodyOf(body)) };
  });
  router.get('/api/auth/me', async (req) => ({ body: { user: await requireUser(req) } }));

  // Public events
  router.get('/api/events', async ({ query }) => {
    const { criteria, sortBy } = parseSearchQuery(query);
    const events = await eventService.search(criteria, sortBy);
    return { body: { events, count: events.length } };
  });
  router.get('/api/events/:id', async (req) => {
    const viewer = await optionalUser(req);
    return { body: await eventService.getEvent(req.params.id, viewer?.id ?? null) };
  });

  // Organizer: own events only (the service returns FORBIDDEN for anyone else's)
  router.post('/api/events', async (req) => ({ status: 201, body: await eventService.createEvent((await organizer(req)).id, bodyOf(req.body)) }));
  router.patch('/api/events/:id', async (req) => ({ body: await eventService.updateEvent((await organizer(req)).id, req.params.id, bodyOf(req.body)) }));
  router.post('/api/events/:id/tiers', async (req) => ({ status: 201, body: await eventService.addTier((await organizer(req)).id, req.params.id, bodyOf(req.body)) }));
  router.post('/api/events/:id/publish', async (req) => ({ body: await eventService.publish((await organizer(req)).id, req.params.id) }));
  router.post('/api/events/:id/unpublish', async (req) => ({ body: await eventService.unpublish((await organizer(req)).id, req.params.id) }));
  router.get('/api/organizer/events', async (req) => {
    const events = await eventService.listMine((await organizer(req)).id);
    return { body: { events, count: events.length } };
  });
  router.get('/api/organizer/events/:id/bookings', async (req) => {
    const bookings = await eventService.listBookings((await organizer(req)).id, req.params.id);
    return { body: { bookings, count: bookings.length } };
  });

  // Attendee: own bookings only
  router.get('/api/bookings', async (req) => {
    const bookings = await bookingService.listMine((await attendee(req)).id);
    return { body: { bookings, count: bookings.length } };
  });
  router.post('/api/bookings', async (req) => ({ status: 201, body: await bookingService.book((await attendee(req)).id, bodyOf(req.body)) }));
  router.get('/api/bookings/:reference', async (req) => ({ body: await bookingService.get((await requireUser(req)).id, req.params.reference) }));
  router.post('/api/bookings/:reference/pay', async (req) => ({ body: await bookingService.pay((await requireUser(req)).id, req.params.reference, bodyOf(req.body)) }));
  router.get('/api/bookings/:reference/cancel-quote', async (req) => ({ body: await bookingService.quoteCancel((await requireUser(req)).id, req.params.reference) }));
  router.post('/api/bookings/:reference/cancel', async (req) => ({ body: await bookingService.cancel((await requireUser(req)).id, req.params.reference) }));

  // Waitlist (attendee)
  if (waitlistService) {
    router.get('/api/waitlist', async (req) => {
      const entries = await waitlistService.listMine((await attendee(req)).id);
      return { body: { entries, count: entries.length } };
    });
    router.post('/api/waitlist', async (req) => ({ status: 201, body: await waitlistService.join((await attendee(req)).id, bodyOf(req.body)) }));
    router.post('/api/waitlist/:id/accept', async (req) => ({ status: 201, body: await waitlistService.accept((await attendee(req)).id, req.params.id) }));
    router.post('/api/waitlist/:id/leave', async (req) => ({ body: await waitlistService.leave((await attendee(req)).id, req.params.id) }));
  }

  // Check-in (Build 9)
  if (checkinService) {
    const staff = (req) => requireRole(req, 'staff');
    router.get('/api/events/:id/staff', async (req) => {
      const staffList = await checkinService.listStaff((await organizer(req)).id, req.params.id);
      return { body: { staff: staffList, count: staffList.length } };
    });
    router.post('/api/events/:id/staff', async (req) => {
      const staffList = await checkinService.assignStaff((await organizer(req)).id, req.params.id, bodyOf(req.body));
      return { status: 201, body: { staff: staffList, count: staffList.length } };
    });
    router.delete('/api/events/:id/staff/:staffId', async (req) => {
      const staffList = await checkinService.removeStaff((await organizer(req)).id, req.params.id, req.params.staffId);
      return { body: { staff: staffList, count: staffList.length } };
    });
    router.get('/api/staff/events', async (req) => {
      const events = await checkinService.myEvents((await staff(req)).id);
      return { body: { events, count: events.length } };
    });
    router.post('/api/checkin', async (req) => {
      const user = await staff(req);
      limiters.checkin?.hit(clientIp(req));
      return { body: await checkinService.checkIn(user.id, bodyOf(req.body)) };
    });
  }

  return router;
}
