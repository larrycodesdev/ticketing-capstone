import { fileURLToPath } from 'node:url';

function wholeNumber(env, name, fallback, { min, max }) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}, got "${raw}"`);
  }
  return value;
}

/** Settings come from environment variables, checked once at start-up. */
export function loadConfig(env = process.env) {
  return Object.freeze({
    port: wholeNumber(env, 'PORT', 3000, { min: 0, max: 65535 }),
    // How long an unpaid booking holds its seats.
    holdMinutes: wholeNumber(env, 'HOLD_MINUTES', 10, { min: 1, max: 24 * 60 }),
    // The SQLite file. Delete the data/ folder to start again.
    databasePath: env.DATABASE_PATH || fileURLToPath(new URL('../data/ticketing.db', import.meta.url)),
    // fileURLToPath, not URL.pathname: the project folder has spaces, which .pathname would leave as %20.
    publicDir: fileURLToPath(new URL('../public/', import.meta.url)),
  });
}
