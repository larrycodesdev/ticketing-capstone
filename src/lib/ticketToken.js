/**
 * The code inside a ticket's QR code: `T1.<reference>.<issued-at seconds>.<signature>`.
 *
 * The signature is HMAC-SHA256 over everything before it, keyed with TICKET_SECRET (never the
 * login-token secret), so a code cannot be edited or made up without the secret. The payload holds
 * only the booking reference and a time: no name, no email. Anyone can read a code; only we can make one.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const VERSION = 'T1';
const REFERENCE = /^[0-9A-Z]{4}-[0-9A-Z]{4}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes as base64url

function checkSecret(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('The ticket secret must be at least 32 characters');
}

const sign = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url');

/** @returns {string} the same code every time for the same booking and time */
export function signTicket({ reference, issuedAt }, secret) {
  checkSecret(secret);
  if (!REFERENCE.test(reference ?? '')) throw new TypeError('reference must look like ABCD-EFGH');
  const iat = Math.floor(new Date(issuedAt).getTime() / 1000);
  if (!Number.isSafeInteger(iat) || iat < 0) throw new TypeError('issuedAt must be a valid time');
  const body = `${VERSION}.${reference}.${iat}`;
  return `${body}.${sign(body, secret)}`;
}

/**
 * @returns {{ reference: string, issuedAt: Date } | null} null for anything edited, made up or malformed
 */
export function verifyTicket(code, secret) {
  checkSecret(secret);
  if (typeof code !== 'string' || code.length > 200) return null;
  const parts = code.trim().split('.');
  if (parts.length !== 4) return null;
  const [version, reference, iat, signature] = parts;
  if (version !== VERSION || !REFERENCE.test(reference) || !/^\d{1,12}$/.test(iat) || !SIGNATURE.test(signature)) return null;

  const expected = Buffer.from(sign(`${version}.${reference}.${iat}`, secret));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  return { reference, issuedAt: new Date(Number(iat) * 1000) };
}
