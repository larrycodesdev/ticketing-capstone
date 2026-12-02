/**
 * Booking use cases for the API: book, view, pay, cancel.
 * Every status change goes through the booking state machine.
 */
import { DomainError, ErrorCode } from '../domain/errors.js';
import { newId, newReference, normalizeReference } from '../domain/ids.js';
import { parseQuantity, seatsLeft } from '../domain/rules.js';
import { requireText } from '../domain/validation.js';
import { BookingState, assertTransition } from '../domain/bookingStateMachine.js';
import { EventStatus } from './eventService.js';

export function createBookingService({ repo, paymentGateway, holdMinutes = 10, now = () => new Date() }) {
  async function loadOwnBooking(userId, reference) {
    const booking = await repo.getBookingByReference(normalizeReference(requireText(reference, 'reference')));
    if (!booking) throw new DomainError(ErrorCode.NOT_FOUND, `No booking with reference ${reference}`);
    if (booking.attendeeId !== userId) {
      throw new DomainError(ErrorCode.FORBIDDEN, 'This booking belongs to someone else');
    }
    return booking;
  }

  return {
    /**
     * Build 4 version: read the tier, check the seats in JavaScript, then save.
     * KNOWN BUG, kept on purpose until Build 5: two requests at the same moment can
     * both read "1 seat left" before either saves, and both get the seat.
     */
    async book(userId, { tierId, quantity } = {}) {
      requireText(tierId, 'tierId');
      const qty = parseQuantity(quantity);
      const tier = await repo.getTier(tierId);
      if (!tier) throw new DomainError(ErrorCode.NOT_FOUND, `No ticket tier with id ${tierId}`);
      const event = await repo.getEvent(tier.eventId);
      if (event.status !== EventStatus.PUBLISHED) throw new DomainError(ErrorCode.INVALID_STATE, 'This event is not on sale');

      const left = seatsLeft(tier);
      if (qty > left) {
        throw new DomainError(ErrorCode.SOLD_OUT, left === 0 ? `${tier.name} is sold out` : `Only ${left} seat(s) left in ${tier.name}`, { seatsLeft: left });
      }
      await repo.setTierSold(tier.id, tier.sold + qty);

      let reference = newReference();
      while (await repo.getBookingByReference(reference)) reference = newReference();
      const createdAt = now();
      return repo.insertBooking({
        id: newId(),
        reference,
        eventId: tier.eventId,
        tierId: tier.id,
        attendeeId: userId,
        quantity: qty,
        unitPriceCents: tier.priceCents,
        totalCents: tier.priceCents * qty,
        status: BookingState.PENDING,
        createdAt: createdAt.toISOString(),
        holdExpiresAt: new Date(createdAt.getTime() + holdMinutes * 60_000).toISOString(),
        paidAt: null,
        cancelledAt: null,
        chargeId: null,
      });
    },

    async get(userId, reference) {
      return loadOwnBooking(userId, reference);
    },

    /** Pending -> paid. A declined card leaves it pending, so the attendee can try again. */
    async pay(userId, reference, { paymentToken } = {}) {
      const booking = await loadOwnBooking(userId, reference);
      assertTransition(booking.status, BookingState.PAID); // a paid or cancelled booking stops here
      const token = requireText(paymentToken, 'paymentToken');

      const result = await paymentGateway.charge({ amountCents: booking.totalCents, paymentToken: token, idempotencyKey: booking.id });
      if (!result.ok) throw new DomainError(ErrorCode.PAYMENT_DECLINED, result.reason);

      // Re-read: the booking may have been cancelled while the card was being charged.
      const latest = await repo.getBookingByReference(booking.reference);
      if (latest.status === BookingState.PAID) return latest; // a second request beat us; the gateway charged once
      assertTransition(latest.status, BookingState.PAID);
      return repo.updateBooking(booking.id, { status: BookingState.PAID, paidAt: now().toISOString(), chargeId: result.chargeId });
    },

    /** Build 4: only unpaid (pending) bookings can be cancelled. Refunds arrive in Build 8. */
    async cancel(userId, reference) {
      const booking = await loadOwnBooking(userId, reference);
      if (booking.status === BookingState.CANCELLED) {
        throw new DomainError(ErrorCode.ALREADY_CANCELLED, `Booking ${booking.reference} is already cancelled`);
      }
      if (booking.status !== BookingState.PENDING) {
        throw new DomainError(ErrorCode.INVALID_STATE, 'Paid bookings cannot be cancelled yet (refunds arrive in Build 8)');
      }
      assertTransition(booking.status, BookingState.CANCELLED);
      const updated = await repo.updateBooking(booking.id, { status: BookingState.CANCELLED, cancelledAt: now().toISOString() });
      const tier = await repo.getTier(booking.tierId);
      await repo.setTierSold(tier.id, tier.sold - booking.quantity);
      return updated;
    },
  };
}
