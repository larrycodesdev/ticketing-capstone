/**
 * Signed login tokens: a minimal JWT with HS256 (HMAC-SHA256), using only node:crypto.
 *
 * header.payload.signature, each part base64url. The signature proves the server made the
 * token and nobody changed it. It does NOT hide the payload: anyone can read it, so it holds
 * only the user id, role and times, never anything secret.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');

const sign = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url');

/** @returns {string} a token that expires `ttlSeconds` after `now` */
export function signToken(claims, secret, { ttlSeconds = 60 * 60 * 12, now = new Date() } = {}) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('The token secret must be at least 32 characters');
  const iat = Math.floor(now.getTime() / 1000);
  const payload = Buffer.from(JSON.stringify({ ...claims, iat, exp: iat + ttlSeconds })).toString('base64url');
  return `${HEADER}.${payload}.${sign(`${HEADER}.${payload}`, secret)}`;
}

/**
 * Returns the claims, or null for anything wrong: bad shape, any alg but HS256 (including "none"),
 * a signature that does not match, or an expired token.
 */
export function verifyToken(token, secret, { now = new Date() } = {}) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;

  let decodedHeader;
  let claims;
  try {
    decodedHeader = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  // Never let the token choose how it is checked: only HS256 is accepted.
  if (decodedHeader?.alg !== 'HS256') return null;

  const expected = Buffer.from(sign(`${header}.${payload}`, secret));
  const actual = Buffer.from(signature);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;

  if (typeof claims?.exp !== 'number' || claims.exp <= Math.floor(now.getTime() / 1000)) return null;
  return claims;
}
