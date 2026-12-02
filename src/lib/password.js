/**
 * Password hashing with scrypt (node:crypto). scrypt is slow and memory-hungry on purpose,
 * so guessing passwords from a stolen database is expensive.
 *
 * Stored form: scrypt$N$r$p$<salt base64>$<hash base64>. The settings travel with the hash,
 * so they can be raised later without breaking old passwords.
 */
import { scrypt as scryptCallback, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const DEFAULTS = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;

export async function hashPassword(password, { N, r, p } = DEFAULTS) {
  if (typeof password !== 'string' || password.length === 0) throw new TypeError('password must be a non-empty string');
  const salt = randomBytes(16); // a new random salt for every password: equal passwords get different hashes
  const hash = await scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', N, r, p, salt.toString('base64'), hash.toString('base64')].join('$');
}

/** True if `password` matches `stored`. Compares in constant time, so timing does not leak how close a guess was. */
export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [scheme, N, r, p, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(password.normalize('NFKC'), Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** A real hash of a random password, used to spend the same time on logins for unknown emails. */
export const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'));
