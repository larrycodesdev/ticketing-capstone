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
     * Book 1 to 10 seats. The seats are taken by one atomic database update
     * (repo.reserveSeats), never by reading `sold`, checking it here, and saving it:
     * that read-check-write let 50 people buy the last seat in Build 4.
     */
    async book(userId, { tierId, quantity } = {}) {
      requireText(tierId, 'tierId');
      const qty = parseQuantity(quantity);
      const tier = await repo.getTier(tierId);
      if (!tier) throw new DomainError(ErrorCode.NOT_FOUND, `No ticket tier with id ${tierId}`);
      const event = await repo.getEvent(tier.eventId);
      if (event.status !== EventStatus.PUBLISHED) throw new DomainError(ErrorCode.INVALID_STATE, 'This event is not on sale');

      if (!(await repo.reserveSeats(tier.id, qty))) {
        const left = seatsLeft(await repo.getTier(tier.id));
        throw new DomainError(ErrorCode.SOLD_OUT, left === 0 ? `${tier.name} is sold out` : `Only ${left} seat(s) left in ${tier.name}`, { seatsLeft: left });
      }

      try {
        let reference = newReference();
        while (await repo.getBookingByReference(reference)) reference = newReference();
        const createdAt = now();
        return await repo.insertBooking({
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
      } catch (error) {
        // We hold the seats but could not save the booking: give them back, or they are lost for good.
        await repo.releaseSeats(tier.id, qty);
        throw error;
      }
    },

    /** One booking, with its event and tier names. Someone else's booking is FORBIDDEN (S13). */
    async get(userId, reference) {
      const booking = await loadOwnBooking(userId, reference);
      return repo.getBookingDetail(booking.reference);
    },

    /** Only the caller's own bookings, newest first. */
    async listMine(userId) {
      return repo.listBookingsByAttendee(userId);
    },

    /** Pending -> paid. A declined card leaves it pending, so the attendee can try again. */
    async pay(userId, reference, { paymentToken } = {}) {
      const booking = await loadOwnBooking(userId, reference);
      assertTransition(booking.status, BookingState.PAID); // a paid or cancelled booking stops here
      const token = requireText(paymentToken, 'paymentToken');

      const result = await paymentGateway.charge({ amountCents: booking.totalCents, paymentToken: token, idempotencyKey: booking.id });
      if (!result.ok) throw new DomainError(ErrorCode.PAYMENT_DECLINED, result.reason);

      // Compare-and-set: only a booking that is still pending becomes paid.
      const paid = await repo.updateBookingIfStatus(booking.id, BookingState.PENDING, {
        status: BookingState.PAID, paidAt: now().toISOString(), chargeId: result.chargeId,
      });
      if (paid) return paid;
      const latest = await repo.getBookingByReference(booking.reference);
      if (latest.status === BookingState.PAID && latest.chargeId === result.chargeId) return latest; // a twin request saved it; charged once
      // KNOWN GAP until Build 8: cancelled while the card was being charged. The charge stands; Build 8 refunds it.
      return assertTransition(latest.status, BookingState.PAID);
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
      // Compare-and-set: of two cancels at the same moment, only one changes the row, so seats are released once.
      const updated = await repo.updateBookingIfStatus(booking.id, BookingState.PENDING, {
        status: BookingState.CANCELLED, cancelledAt: now().toISOString(),
      });
      if (!updated) {
        const latest = await repo.getBookingByReference(booking.reference);
        if (latest.status === BookingState.CANCELLED) {
          throw new DomainError(ErrorCode.ALREADY_CANCELLED, `Booking ${booking.reference} is already cancelled`);
        }
        throw new DomainError(ErrorCode.INVALID_STATE, `Booking ${booking.reference} is now ${latest.status} and cannot be cancelled here`);
      }
      await repo.releaseSeats(booking.tierId, booking.quantity);
      return updated;
    },
  };
}
