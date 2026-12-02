import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

function wholeNumber(env, name, fallback, { min, max }) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return value;
}

/**
 * The secret that signs login tokens. Required in production. In development a missing
 * secret gets a random one for this run only (everyone is logged out on restart), with a warning.
 */
function secret(env, name, warn) {
  const value = env[name];
  if (value) {
    if (value.length < 32) throw new Error(`${name} must be at least 32 characters`);
    return value;
  }
  if (env.NODE_ENV === 'production') throw new Error(`${name} must be set in production`);
  warn(`${name} is not set: using a random secret for this run. Copy .env.example to set one.`);
  return randomBytes(32).toString('hex');
}

/** Settings come from environment variables, checked once at start-up. */
export function loadConfig(env = process.env, { warn = (message) => console.warn(message) } = {}) {
  return Object.freeze({
    authSecret: secret(env, 'AUTH_SECRET', warn),
    // Signs the QR code on each ticket. Separate from AUTH_SECRET, so leaking one does not give the other.
    ticketSecret: secret(env, 'TICKET_SECRET', warn),
    port: wholeNumber(env, 'PORT', 3000, { min: 0, max: 65535 }),
    // How long an unpaid booking holds its seats.
    holdMinutes: wholeNumber(env, 'HOLD_MINUTES', 10, { min: 1, max: 24 * 60 }),
    // How long a waitlist offer holds its seats before passing to the next person.
    offerMinutes: wholeNumber(env, 'OFFER_MINUTES', 30, { min: 1, max: 24 * 60 }),
    // How often the expiry job runs.
    maintenanceSeconds: wholeNumber(env, 'MAINTENANCE_SECONDS', 15, { min: 1, max: 3600 }),
    // The SQLite file. Delete the data/ folder to start again.
    databasePath: env.DATABASE_PATH || fileURLToPath(new URL('../data/ticketing.db', import.meta.url)),
    // fileURLToPath, not URL.pathname: the project folder has spaces, which .pathname would leave as %20.
    publicDir: fileURLToPath(new URL('../public/', import.meta.url)),
  });
}
