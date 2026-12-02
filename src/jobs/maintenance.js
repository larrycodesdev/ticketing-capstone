/**
 * Scheduled clean-up. Tests call runMaintenance() directly with a test clock;
 * the server runs it every few seconds with startMaintenance().
 *
 * 1. Unpaid bookings whose hold ran out are cancelled and their seats released (once).
 * 2. Waitlist offers whose deadline passed expire, and their seats go to the next person.
 * Freed seats are offered to the waitlist in both cases.
 */
export async function runMaintenance({ bookingService, waitlistService }) {
  const expiredHolds = await bookingService.expireHolds();
  const expiredOffers = await waitlistService.expireOffers();
  return { expiredHolds, expiredOffers };
}

export function startMaintenance(services, { intervalMs = 15_000, logger = console } = {}) {
  let running = false;
  const tick = async () => {
    if (running) return; // never overlap two runs
    running = true;
    try {
      const result = await runMaintenance(services);
      if (result.expiredHolds || result.expiredOffers) logger.log(`maintenance: ${result.expiredHolds} hold(s) expired, ${result.expiredOffers} offer(s) expired`);
    } catch (error) {
      logger.error('maintenance failed', error);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return { stop: () => clearInterval(timer), tick };
}
