/**
 * A fixed-window rate limiter kept in memory: at most `limit` attempts per key (an IP address)
 * per `windowMs`. Enough for one server process; several servers would need a shared store.
 */
import { DomainError } from '../domain/errors.js';

export function createRateLimiter({ limit, windowMs, now = () => Date.now(), maxKeys = 10_000 }) {
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError('limit must be a whole number of at least 1');
  if (!Number.isInteger(windowMs) || windowMs < 1) throw new TypeError('windowMs must be a whole number of milliseconds');
  const windows = new Map(); // key -> { start, count }

  function prune(at) {
    for (const [key, w] of windows) if (at - w.start >= windowMs) windows.delete(key);
  }

  return {
    /** Counts one attempt; throws RATE_LIMITED (with a Retry-After header) once the key is over the limit. */
    hit(key) {
      const at = now();
      let w = windows.get(key);
      if (!w || at - w.start >= windowMs) {
        if (windows.size >= maxKeys) prune(at);
        w = { start: at, count: 0 };
        windows.set(key, w);
      }
      w.count += 1;
      if (w.count > limit) {
        const retryAfter = Math.max(1, Math.ceil((w.start + windowMs - at) / 1000));
        const error = new DomainError('RATE_LIMITED', `Too many attempts. Try again in ${retryAfter} seconds.`, { retryAfterSeconds: retryAfter });
        error.headers = { 'Retry-After': String(retryAfter) };
        throw error;
      }
    },
    reset() {
      windows.clear();
    },
  };
}

/** The client's address as the server sees it. X-Forwarded-For is ignored: any client can write it. */
export const clientIp = (req) => req?.socket?.remoteAddress ?? 'unknown';
