/**
 * Stands in for a payment provider's card form. The card number stays in the browser:
 * it is swapped for a token here, and only the token is sent to our API.
 *
 * Test cards:  4242 4242 4242 4242 -> approved     4000 0000 0000 0002 -> declined
 */
export const TEST_CARDS = Object.freeze({ approve: '4242 4242 4242 4242', decline: '4000 0000 0000 0002' });

/** Luhn check: catches most typos in a card number. */
function luhnValid(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * @returns {{ token: string } | { error: string, field: 'number' | 'expiry' | 'cvc' }}
 */
export function tokenizeCard({ number, expiry, cvc }, now = new Date()) {
  const digits = String(number ?? '').replace(/[\s-]/g, '');
  if (!/^\d{12,19}$/.test(digits) || !luhnValid(digits)) return { error: 'Check the card number.', field: 'number' };

  const match = /^(\d{2})\s*\/\s*(\d{2})$/.exec(String(expiry ?? '').trim());
  const month = match && Number(match[1]);
  if (!match || month < 1 || month > 12) return { error: 'Enter the expiry as MM/YY.', field: 'expiry' };
  const endOfMonth = new Date(Date.UTC(2000 + Number(match[2]), month, 1));
  if (endOfMonth <= now) return { error: 'This card has expired.', field: 'expiry' };

  if (!/^\d{3,4}$/.test(String(cvc ?? '').trim())) return { error: 'Enter the 3 or 4 digit security code.', field: 'cvc' };

  return { token: digits === TEST_CARDS.decline.replace(/\s/g, '') ? 'tok_declined' : 'tok_ok' };
}
