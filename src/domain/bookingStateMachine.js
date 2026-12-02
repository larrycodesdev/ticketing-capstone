/**
 * The booking life cycle as data: every state, and the only moves allowed out of it.
 *
 *   pending --pay--> paid --scan--> checked_in
 *      |              |  \
 *   cancel/expire   cancel  refund
 *      v              v      v
 *   cancelled     cancelled  refunded
 *
 * cancelled, refunded and checked_in are final: nothing leaves them.
 */
import { DomainError, ErrorCode } from './errors.js';

export const BookingState = Object.freeze({
  PENDING: 'pending',
  PAID: 'paid',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
  CHECKED_IN: 'checked_in',
});

export const TRANSITIONS = Object.freeze({
  [BookingState.PENDING]: Object.freeze([BookingState.PAID, BookingState.CANCELLED]),
  [BookingState.PAID]: Object.freeze([BookingState.CHECKED_IN, BookingState.REFUNDED, BookingState.CANCELLED]),
  [BookingState.CANCELLED]: Object.freeze([]),
  [BookingState.REFUNDED]: Object.freeze([]),
  [BookingState.CHECKED_IN]: Object.freeze([]),
});

export const STATES = Object.freeze(Object.keys(TRANSITIONS));

export function isFinal(state) {
  return Object.hasOwn(TRANSITIONS, state) && TRANSITIONS[state].length === 0;
}

export function canTransition(from, to) {
  return Object.hasOwn(TRANSITIONS, from) && TRANSITIONS[from].includes(to);
}

/** Throws INVALID_TRANSITION for any move not in the table, including unknown states. */
export function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new DomainError(ErrorCode.INVALID_TRANSITION, `A ${from} booking cannot become ${to}`, { from, to });
  }
  return to;
}
