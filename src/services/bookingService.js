/**
 * Booking use cases: book, view, pay, cancel (with refunds), and expire unpaid holds.
 *
 * Every status change is a compare-and-set on the status (updateBookingIfStatus), so of two
 * requests racing to change the same booking only one wins, and seats are released exactly once.
 */
import { DomainError, ErrorCode } from '../domain/errors.js';
import { normalizeReference } from '../domain/ids.js';
import { parseQuantity, seatsLeft } from '../domain/rules.js';
import { requireText } from '../domain/validation.js';
import { BookingState, assertTransition } from '../domain/bookingStateMachine.js';
import { calculateRefund } from '../domain/refundPolicy.js';
import { EventStatus } from './eventService.js';
import { newPendingBooking } from './bookingRecords.js';
import { signTicket } from '../lib/ticketToken.js';

const expiredError = (reference) => new DomainError('BOOKING_EXPIRED', `Booking ${reference} expired because it was not paid in time; its seats were released`);

export function createBookingService({ repo, paymentGateway, seatService, ticketSecret, holdMinutes = 10, now = () => new Date() }) {
  /** Paid and checked-in bookings carry their signed QR code, shown only to the attendee who owns them. */
  const withTicket = (booking) => {
    if (!booking || !ticketSecret || !booking.paidAt) return booking;
    if (booking.status !== BookingState.PAID && booking.status !== 'checked_in') return booking;
    return { ...booking, ticketCode: signTicket({ reference: booking.reference, issuedAt: booking.paidAt }, ticketSecret) };
  };

  const release = (tierId, quantity) => (seatService ? seatService.release(tierId, quantity) : repo.releaseSeats(tierId, quantity));

  async function loadOwnBooking(userId, reference) {
    const booking = await repo.getBookingByReference(normalizeReference(requireText(reference, 'reference')));
    if (!booking) throw new DomainError(ErrorCode.NOT_FOUND, `No booking with reference ${reference}`);
    if (booking.attendeeId !== userId) throw new DomainError(ErrorCode.FORBIDDEN, 'This booking belongs to someone else');
    return booking;
  }

  /** Pending -> cancelled because the hold ran out. Returns true only for the request that did it. */
  async function expire(booking) {
    const expired = await repo.updateBookingIfStatus(booking.id, BookingState.PENDING, {
      status: BookingState.CANCELLED, cancelledAt: now().toISOString(), cancelReason: 'expired',
    });
    if (!expired) return false;
    await release(booking.tierId, booking.quantity);
    return true;
  }

  const holdIsOver = (booking) => booking.status === BookingState.PENDING && new Date(booking.holdExpiresAt) <= now();

  async function refundQuote(booking) {
    const event = await repo.getEvent(booking.eventId);
    return { ...calculateRefund({ amountCents: booking.totalCents, startsAt: event.startsAt, now: now() }), amountCents: booking.totalCents };
  }

  const service = {
    /**
     * Book 1 to 10 seats, taken with one atomic database update (Build 5).
     * While anyone is on the waitlist for the tier, freed seats are theirs first: direct bookings are SOLD_OUT.
     */
    async book(userId, { tierId, quantity } = {}) {
      requireText(tierId, 'tierId');
      const qty = parseQuantity(quantity);
      const tier = await repo.getTier(tierId);
      if (!tier) throw new DomainError(ErrorCode.NOT_FOUND, `No ticket tier with id ${tierId}`);
      const event = await repo.getEvent(tier.eventId);
      if (event.status !== EventStatus.PUBLISHED) throw new DomainError(ErrorCode.INVALID_STATE, 'This event is not on sale');
      if (repo.countWaiting && (await repo.countWaiting(tier.id)) > 0) {
        throw new DomainError(ErrorCode.SOLD_OUT, `${tier.name} has a waitlist: join it to get the next free seat`, { seatsLeft: 0, waitlist: true });
      }

      if (!(await repo.reserveSeats(tier.id, qty))) {
        const left = seatsLeft(await repo.getTier(tier.id));
        throw new DomainError(ErrorCode.SOLD_OUT, left === 0 ? `${tier.name} is sold out` : `Only ${left} seat(s) left in ${tier.name}`, { seatsLeft: left });
      }
      try {
        return await repo.insertBooking(await newPendingBooking(repo, { tier, attendeeId: userId, quantity: qty, now: now(), holdMinutes }));
      } catch (error) {
        await repo.releaseSeats(tier.id, qty); // we hold the seats but could not save the booking: give them back
        throw error;
      }
    },

    /** One booking, with its event and tier names. Someone else's booking is FORBIDDEN (S13). */
    async get(userId, reference) {
      const booking = await loadOwnBooking(userId, reference);
      return withTicket(await repo.getBookingDetail(booking.reference));
    },

    async listMine(userId) {
      return (await repo.listBookingsByAttendee(userId)).map(withTicket);
    },

    /** Pending -> paid. A declined card leaves it pending. A hold that has run out is BOOKING_EXPIRED. */
    async pay(userId, reference, { paymentToken } = {}) {
      const booking = await loadOwnBooking(userId, reference);
      if (booking.status === BookingState.CANCELLED && booking.cancelReason === 'expired') throw expiredError(booking.reference);
      if (holdIsOver(booking)) {
        await expire(booking); // do not wait for the job: release the seats now
        throw expiredError(booking.reference);
      }
      assertTransition(booking.status, BookingState.PAID); // a paid or cancelled booking stops here
      const token = requireText(paymentToken, 'paymentToken');

      const result = await paymentGateway.charge({ amountCents: booking.totalCents, paymentToken: token, idempotencyKey: booking.id });
      if (!result.ok) throw new DomainError(ErrorCode.PAYMENT_DECLINED, result.reason);

      const paid = await repo.updateBookingIfStatus(booking.id, BookingState.PENDING, {
        status: BookingState.PAID, paidAt: now().toISOString(), chargeId: result.chargeId,
      });
      if (paid) return withTicket(paid);
      const latest = await repo.getBookingByReference(booking.reference);
      if (latest.status === BookingState.PAID && latest.chargeId === result.chargeId) return withTicket(latest); // a twin request saved it; charged once
      // The booking was cancelled or expired while the card was being charged: give the money straight back.
      await paymentGateway.refund({ chargeId: result.chargeId, amountCents: booking.totalCents, idempotencyKey: `void:${booking.id}` });
      if (latest.cancelReason === 'expired') throw expiredError(booking.reference);
      return assertTransition(latest.status, BookingState.PAID);
    },

    /** What cancelling would give back right now, to show before the attendee confirms. */
    async quoteCancel(userId, reference) {
      const booking = await loadOwnBooking(userId, reference);
      if (booking.status === BookingState.PENDING) return { reference: booking.reference, paid: false, percent: 0, refundCents: 0, amountCents: booking.totalCents };
      if (booking.status !== BookingState.PAID) throw new DomainError(ErrorCode.ALREADY_CANCELLED, `Booking ${booking.reference} is ${booking.status}`);
      return { reference: booking.reference, paid: true, ...(await refundQuote(booking)) };
    },

    /**
     * Cancel. Unpaid: the hold is dropped. Paid: refunded by the policy (100/50/0%).
     * Either way the seats are released exactly once and offered to the waitlist.
     */
    async cancel(userId, reference) {
      const booking = await loadOwnBooking(userId, reference);
      if (booking.status === BookingState.CANCELLED || booking.status === BookingState.REFUNDED) {
        throw new DomainError(ErrorCode.ALREADY_CANCELLED, `Booking ${booking.reference} is already ${booking.status}`);
      }

      if (booking.status === BookingState.PENDING) {
        const cancelled = await repo.updateBookingIfStatus(booking.id, BookingState.PENDING, {
          status: BookingState.CANCELLED, cancelledAt: now().toISOString(), cancelReason: 'attendee',
        });
        if (!cancelled) return service.cancel(userId, reference); // it changed under us (paid or expired): decide again
        await release(booking.tierId, booking.quantity);
        return cancelled;
      }

      // Paid. checked_in (or anything else) cannot be cancelled.
      const { refundCents } = await refundQuote(booking); // throws EVENT_STARTED
      const to = refundCents > 0 ? BookingState.REFUNDED : BookingState.CANCELLED;
      assertTransition(booking.status, to);
      // Claim the change first. Only the request that wins this compare-and-set refunds and releases seats.
      const claimed = await repo.updateBookingIfStatus(booking.id, BookingState.PAID, {
        status: to, cancelledAt: now().toISOString(), cancelReason: 'attendee', refundCents,
      });
      if (!claimed) {
        const latest = await repo.getBookingByReference(booking.reference);
        throw new DomainError(ErrorCode.ALREADY_CANCELLED, `Booking ${booking.reference} is already ${latest.status}`);
      }
      let result = claimed;
      if (refundCents > 0) {
        const refund = await paymentGateway.refund({ chargeId: booking.chargeId, amountCents: refundCents, idempotencyKey: `refund:${booking.id}` });
        result = await repo.updateBooking(booking.id, { refundId: refund.refundId, refundedAt: now().toISOString() });
      }
      await release(booking.tierId, booking.quantity);
      return result;
    },

    /** For the maintenance job: cancel every pending booking whose hold ran out, releasing its seats once. */
    async expireHolds() {
      let count = 0;
      for (const booking of await repo.listExpiredPendingBookings(now().toISOString())) {
        if (await expire(booking)) count += 1;
      }
      return count;
    },
  };
  return service;
}
