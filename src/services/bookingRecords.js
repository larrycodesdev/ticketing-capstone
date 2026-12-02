/** Builds a new pending booking record. Shared by direct booking and waitlist offers. */
import { newId, newReference } from '../domain/ids.js';
import { BookingState } from '../domain/bookingStateMachine.js';

export async function newPendingBooking(repo, { tier, attendeeId, quantity, now, holdMinutes }) {
  let reference = newReference();
  while (await repo.getBookingByReference(reference)) reference = newReference();
  return {
    id: newId(),
    reference,
    eventId: tier.eventId,
    tierId: tier.id,
    attendeeId,
    quantity,
    unitPriceCents: tier.priceCents,
    totalCents: tier.priceCents * quantity,
    status: BookingState.PENDING,
    createdAt: now.toISOString(),
    holdExpiresAt: new Date(now.getTime() + holdMinutes * 60_000).toISOString(),
    paidAt: null,
    cancelledAt: null,
    chargeId: null,
  };
}
