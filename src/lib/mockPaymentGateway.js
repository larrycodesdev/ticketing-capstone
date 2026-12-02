/**
 * A pretend payment provider. No real money moves.
 *
 * Like a real provider, it never sees a card number: the browser swaps the card
 * for a payment token first (see public/js/), and only the token reaches us.
 *   'tok_ok'       -> approved
 *   'tok_declined' -> declined
 *
 * Charges are idempotent: the same idempotencyKey (we use the booking id) always
 * returns the first result, so a booking is never charged twice, even if two
 * pay requests arrive together.
 */
import { randomUUID } from 'node:crypto';

export const TEST_TOKENS = Object.freeze({ APPROVE: 'tok_ok', DECLINE: 'tok_declined' });

export function createMockPaymentGateway({ latencyMs = 0 } = {}) {
  const charges = new Map(); // idempotencyKey -> Promise<result>
  const ledger = []; // every successful charge, for tests and debugging
  const wait = () => (latencyMs > 0 ? new Promise((r) => setTimeout(r, latencyMs)) : Promise.resolve());

  return {
    ledger,

    /** @returns {Promise<{ ok: true, chargeId: string } | { ok: false, reason: string }>} */
    charge({ amountCents, paymentToken, idempotencyKey }) {
      if (!Number.isSafeInteger(amountCents) || amountCents < 0) throw new TypeError('amountCents must be whole cents');
      if (!idempotencyKey) throw new TypeError('idempotencyKey is required');
      // A declined attempt may be retried with another card, so only remember successes.
      if (charges.has(idempotencyKey)) return charges.get(idempotencyKey);

      const attempt = wait().then(() => {
        if (paymentToken !== TEST_TOKENS.APPROVE) {
          charges.delete(idempotencyKey);
          return { ok: false, reason: paymentToken === TEST_TOKENS.DECLINE ? 'Card declined' : 'Unknown payment token' };
        }
        const result = { ok: true, chargeId: `ch_${randomUUID()}`, amountCents };
        ledger.push({ ...result, idempotencyKey });
        return result;
      });
      charges.set(idempotencyKey, attempt);
      return attempt;
    },
  };
}
