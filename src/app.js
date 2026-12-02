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

export function buildServer({
  repo = createSqliteRepository(openDatabase(':memory:')),
  paymentGateway = createMockPaymentGateway(),
  authSecret = randomBytes(32).toString('hex'),
  tokenTtlSeconds,
  holdMinutes = 10,
  now,
  publicDir,
  logger,
} = {}) {
  const authService = createAuthService({ repo, secret: authSecret, tokenTtlSeconds, now });
  const eventService = createEventService({ repo, now });
  const bookingService = createBookingService({ repo, paymentGateway, holdMinutes, now });
  const router = buildRouter({ authService, eventService, bookingService });
  return { server: createApp({ router, publicDir, logger }), repo, paymentGateway, authService, eventService, bookingService };
}
