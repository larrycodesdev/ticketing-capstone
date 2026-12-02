/**
 * Wires the layers together (dependency injection): repository -> services -> routes -> server.
 * Tests call buildServer() with their own pieces; src/server.js calls it with the real ones.
 */
import { createApp } from './http/app.js';
import { buildRouter } from './http/routes.js';
import { createMemoryRepository } from './repositories/memory.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createEventService } from './services/eventService.js';
import { createBookingService } from './services/bookingService.js';

export function buildServer({
  repo = createMemoryRepository(),
  paymentGateway = createMockPaymentGateway(),
  holdMinutes = 10,
  publicDir,
  logger,
} = {}) {
  const eventService = createEventService({ repo });
  const bookingService = createBookingService({ repo, paymentGateway, holdMinutes });
  const router = buildRouter({ eventService, bookingService });
  return { server: createApp({ router, publicDir, logger }), repo, paymentGateway, eventService, bookingService };
}
