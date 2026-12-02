/**
 * Giving seats back. Every path that frees seats (a cancel, a refund, an expired hold)
 * comes through here, so freed seats are always offered to the waitlist first.
 */
export function createSeatService({ repo, waitlistService }) {
  return {
    async release(tierId, quantity) {
      const released = await repo.releaseSeats(tierId, quantity);
      if (released && waitlistService) await waitlistService.offerFreedSeats(tierId);
      return released;
    },
  };
}
