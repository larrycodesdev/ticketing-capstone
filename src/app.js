/**
 * Wires the layers together (dependency injection): database -> repository -> services -> routes -> server.
 * Tests call buildServer() with their own pieces; src/server.js calls it with the real ones.
 */
import { randomBytes } from 'node:crypto';
import { createApp } from './http/app.js';
import { buildRouter } from './http/routes.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createAuthService } from './services/authService.js';
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { createSeatService } from './services/seatService.js';
import { createCheckinService } from './services/checkinService.js';
import { createRateLimiter } from './lib/rateLimit.js';
import { systemClock } from './lib/clock.js';

/** Attempts per IP address: login guesses, and scans at the door. */
export const DEFAULT_RATE_LIMITS = Object.freeze({
  login: { limit: 10, windowMs: 15 * 60 * 1000 },
  checkin: { limit: 120, windowMs: 60 * 1000 },
});

export function buildServer({
  repo = createSqliteRepository(openDatabase(':memory:')),
  paymentGateway = createMockPaymentGateway(),
  authSecret = randomBytes(32).toString('hex'),
  ticketSecret = randomBytes(32).toString('hex'),
  rateLimits = DEFAULT_RATE_LIMITS,
  tokenTtlSeconds,
  holdMinutes = 10,
  offerMinutes = 30,
  clock = systemClock(),
  publicDir,
  logger,
} = {}) {
  const { now } = clock;
  const authService = createAuthService({ repo, secret: authSecret, tokenTtlSeconds, now });
  const eventService = createEventService({ repo, now });
  const waitlistService = createWaitlistService({ repo, now, offerMinutes, holdMinutes });
  const seatService = createSeatService({ repo, waitlistService });
  if (ticketSecret === authSecret) throw new Error('TICKET_SECRET must be different from AUTH_SECRET');
  const bookingService = createBookingService({ repo, paymentGateway, seatService, ticketSecret, holdMinutes, now });
  const checkinService = createCheckinService({ repo, ticketSecret, now });
  const nowMs = () => now().getTime();
  const limiters = Object.fromEntries(Object.entries(rateLimits ?? {}).map(([name, options]) => [name, createRateLimiter({ ...options, now: nowMs })]));
  const router = buildRouter({ authService, eventService, bookingService, waitlistService, checkinService, limiters });
  return {
    server: createApp({ router, publicDir, logger }),
    repo, paymentGateway, clock, authService, eventService, bookingService, waitlistService, checkinService, limiters,
  };
}
