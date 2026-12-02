/**
 * Check-in at the door (Build 9), and which staff may scan which event.
 *
 * A scan is admitted by ONE atomic UPDATE (repo.checkInBooking): "set checked_in where the
 * booking is still paid". Of two staff scanning the same code at the same moment, exactly one
 * changes the row; the other reads it back and is told when it was first used.
 */
import { DomainError, ErrorCode } from '../domain/errors.js';
import { requireText } from '../domain/validation.js';
import { verifyTicket } from '../lib/ticketToken.js';

const invalid = () => new DomainError('INVALID_TICKET', 'This is not a valid ticket code. It may have been edited or made up.');

export function createCheckinService({ repo, ticketSecret, now = () => new Date() }) {
  if (!ticketSecret) throw new Error('createCheckinService needs a ticketSecret');

  async function loadOwnedEvent(organizerId, eventId) {
    const event = await repo.getEvent(requireText(eventId, 'eventId'));
    if (!event) throw new DomainError(ErrorCode.NOT_FOUND, `No event with id ${eventId}`);
    if (event.organizerId !== organizerId) throw new DomainError(ErrorCode.FORBIDDEN, 'Only the organizer of this event can manage its staff');
    return event;
  }

  /** What the door needs to know about an admitted or rejected ticket. No email, no payment details. */
  async function ticketView(reference) {
    const b = await repo.getBookingDetail(reference);
    return { reference: b.reference, quantity: b.quantity, tierName: b.tierName, eventTitle: b.eventTitle, status: b.status, checkedInAt: b.checkedInAt };
  }

  const service = {
    // ---- Organizer: the door list ----
    async assignStaff(organizerId, eventId, { email } = {}) {
      const event = await loadOwnedEvent(organizerId, eventId);
      const user = await repo.getUserByEmail(requireText(email, 'email').trim().toLowerCase());
      if (!user || user.role !== 'staff') {
        throw new DomainError(ErrorCode.VALIDATION, 'No staff account has that email. Ask them to sign up as staff first.', { field: 'email' });
      }
      await repo.assignStaff(event.id, user.id, now().toISOString());
      return repo.listStaffForEvent(event.id);
    },
    async removeStaff(organizerId, eventId, staffId) {
      const event = await loadOwnedEvent(organizerId, eventId);
      await repo.unassignStaff(event.id, requireText(staffId, 'staffId'));
      return repo.listStaffForEvent(event.id);
    },
    async listStaff(organizerId, eventId) {
      const event = await loadOwnedEvent(organizerId, eventId);
      return repo.listStaffForEvent(event.id);
    },

    // ---- Staff ----
    async myEvents(staffId) {
      return repo.listEventsForStaff(staffId);
    },

    /**
     * Admit a ticket at an event. Rejections, in order: not on this event's door list (FORBIDDEN),
     * a code that was edited or made up (INVALID_TICKET), a ticket for another event (WRONG_EVENT),
     * a cancelled or refunded booking (TICKET_CANCELLED), a code already used (ALREADY_CHECKED_IN).
     */
    async checkIn(staffId, { code, eventId } = {}) {
      const event = await repo.getEvent(requireText(eventId, 'eventId'));
      if (!event) throw new DomainError(ErrorCode.NOT_FOUND, `No event with id ${eventId}`);
      if (!(await repo.isStaffAssigned(event.id, staffId))) {
        throw new DomainError(ErrorCode.FORBIDDEN, 'You are not on the door list for this event');
      }

      const ticket = verifyTicket(typeof code === 'string' ? code : '', ticketSecret);
      if (!ticket) throw invalid();
      const booking = await repo.getBookingByReference(ticket.reference);
      // A valid signature for a booking we do not have, or for a different payment time, is not a ticket.
      if (!booking || !booking.paidAt || Math.floor(new Date(booking.paidAt).getTime() / 1000) !== ticket.issuedAt.getTime() / 1000) throw invalid();
      if (booking.eventId !== event.id) throw new DomainError('WRONG_EVENT', 'This ticket is for a different event');

      const admitted = await repo.checkInBooking({ reference: booking.reference, eventId: event.id, staffId, at: now().toISOString() });
      if (admitted) return { admitted: true, ticket: await ticketView(booking.reference) };

      // Somebody changed it first, or it was never admissible: say exactly why.
      const latest = await ticketView(booking.reference);
      if (latest.status === 'checked_in') {
        throw new DomainError('ALREADY_CHECKED_IN', `Already used at ${latest.checkedInAt}`, { checkedInAt: latest.checkedInAt, ticket: latest });
      }
      if (latest.status === 'cancelled' || latest.status === 'refunded') {
        throw new DomainError('TICKET_CANCELLED', `This booking was ${latest.status}, so the ticket is no longer valid`, { ticket: latest });
      }
      throw new DomainError(ErrorCode.INVALID_STATE, `This booking is ${latest.status}`);
    },
  };
  return service;
}
