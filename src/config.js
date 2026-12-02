import { fileURLToPath } from 'node:url';

/** Settings come from environment variables, checked once at start-up. */
export function loadConfig(env = process.env) {
  const port = env.PORT === undefined || env.PORT === '' ? 3000 : Number(env.PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be a whole number from 0 to 65535, got "${env.PORT}"`);
  }
  // fileURLToPath, not URL.pathname: the project folder has spaces, which .pathname would leave as %20.
  return Object.freeze({ port, publicDir: fileURLToPath(new URL('../public/', import.meta.url)) });
}
