/**
 * Headers sent with every response (Build 9).
 *
 * The Content-Security-Policy only allows scripts, styles and data from this server: no inline
 * scripts, no inline event handlers, no eval, no other sites. If someone ever got HTML into a page,
 * a script inside it would not run. That matters because the login token is kept in localStorage.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff', // never guess a file's type from its contents
  'Referrer-Policy': 'no-referrer', // URLs (event ids, booking references) are not sent to other sites
  'X-Frame-Options': 'DENY', // older browsers' version of frame-ancestors
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()', // the camera is for the check-in scanner only
});

export function applySecurityHeaders(res) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
}
