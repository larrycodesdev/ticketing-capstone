import { randomUUID, randomInt } from 'node:crypto';

/** A unique internal id. Never shown to people, so it can be long. */
export function newId() {
  return randomUUID();
}

// Safe to read aloud or over the phone: no 0/O, 1/I/L look-alikes, and no U (heard
// as "you", easily confused with V). 30 characters, 8 of them = 30^8 ≈ 6.6 × 10^11 codes.
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const REFERENCE_LENGTH = 8;

/**
 * A short booking code such as "K7QX-M3TD". crypto.randomInt is unbiased and
 * unpredictable, unlike Math.random, so codes cannot be guessed from earlier ones.
 */
export function newReference() {
  let code = '';
  for (let i = 0; i < REFERENCE_LENGTH; i += 1) {
    code += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** Accepts what a person might type ("k7qx m3td", "k7qxm3td") and returns the stored form. */
export function normalizeReference(input) {
  if (typeof input !== 'string') return '';
  const compact = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (compact.length !== REFERENCE_LENGTH) return compact;
  return `${compact.slice(0, 4)}-${compact.slice(4)}`;
}
