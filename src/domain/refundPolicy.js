/**
 * How much of a paid booking comes back when it is cancelled. A pure function.
 *
 *   7 days or more before the start  -> 100%
 *   2 days or more (but under 7)     ->  50%
 *   under 2 days                     ->   0%   (the seats are still released)
 *   the event has started            -> EVENT_STARTED
 *
 * An exact boundary belongs to the better tier: exactly 7 days is 100%, exactly 2 days is 50%.
 * Cents are rounded down, so we never refund more than the policy says.
 */
import { DomainError } from './errors.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const REFUND_TIERS = Object.freeze([
  Object.freeze({ minDays: 7, percent: 100 }),
  Object.freeze({ minDays: 2, percent: 50 }),
  Object.freeze({ minDays: 0, percent: 0 }),
]);

/** @returns {{ percent: number, refundCents: number, msBeforeStart: number }} */
export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) throw new TypeError('amountCents must be whole cents');
  const startMs = new Date(startsAt).getTime();
  const nowMs = new Date(now).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(nowMs)) throw new TypeError('startsAt and now must be dates');

  const msBeforeStart = startMs - nowMs;
  if (msBeforeStart <= 0) throw new DomainError('EVENT_STARTED', 'The event has started, so this booking can no longer be cancelled');

  const { percent } = REFUND_TIERS.find((tier) => msBeforeStart >= tier.minDays * DAY_MS);
  // Whole numbers only: amount * percent is exact, then one division rounded down.
  return { percent, refundCents: Math.floor((amountCents * percent) / 100), msBeforeStart };
}
