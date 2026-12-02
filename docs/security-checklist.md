# Security checklist

What this app protects, and how. Each line points at the code or test that does it.

## Accounts and sessions
- [x] **Passwords** are stored only as scrypt hashes with a random salt (`src/lib/password.js`). An unknown email still runs scrypt against a dummy hash, so response time doesn't reveal which emails have accounts.
- [x] **Login tokens** are HS256 with the algorithm pinned: `alg: none` and other algorithms are refused (`src/lib/token.js`, `test/auth.test.js`). They expire after 12 hours.
- [x] **The role comes from the database on every request**, not from the token, so a changed role takes effect immediately.
- [x] **Login is rate limited**: 10 attempts per IP address per 15 minutes, then `429` with `Retry-After` (`src/lib/rateLimit.js`, `test/security.test.js`).

## Who may do what
- [x] Every role and ownership check happens on the server (`src/http/guards.js`, the services). Hiding a button is only a convenience.
- [x] Attendees see only their own bookings (`FORBIDDEN` otherwise). Organizers change and see only their own events.
- [x] **Check-in** is for staff accounts only, and only at events whose organizer put them on the door list (`event_staff`). Attendees and organizers get `FORBIDDEN`. Check-in is rate limited too.

## Tickets (QR codes)
- [x] A ticket code is `T1.<reference>.<time>.<HMAC-SHA256>`, signed with `TICKET_SECRET`, compared in constant time (`src/lib/ticketToken.js`). An edited or made-up code is `INVALID_TICKET`.
- [x] **No personal data in the code**: only the booking reference and the payment time. The code is only sent to the attendee who owns the booking, never in the organizer's booking list.
- [x] **One entry per ticket**: check-in is one atomic `UPDATE ... WHERE status = 'paid'`. A second scan, even at the same moment, is `ALREADY_CHECKED_IN` with the time of the first. Refunded or cancelled bookings are `TICKET_CANCELLED`.

## Money and seats
- [x] Money is whole kobo everywhere. The database refuses anything else (`CHECK` constraints).
- [x] No overselling: seats are taken with one atomic `UPDATE`. Status changes use compare-and-set (Build 5).
- [x] Card numbers never reach the server: the page turns them into a `tok_` token. Charges and refunds are idempotent.

## The browser
- [x] **Content-Security-Policy**: scripts, styles and requests only from this server. No inline scripts, no `eval`, no framing (`src/http/securityHeaders.js`). A test checks that no page has an inline script, an inline event handler or a style attribute.
- [x] `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, and `Permissions-Policy`: the camera is allowed for this site only, for the scanner.
- [x] Data is put on pages with `textContent` (the `el()` helper), never `innerHTML`, so an event called `<img onerror=…>` shows as text.
- [x] The "come back after login" link only allows paths on this site (no open redirect).
- [x] Static files can't be read from outside `public/` (path traversal test). Errors never include a stack trace.

## Secrets
- [x] `AUTH_SECRET` and `TICKET_SECRET` come from the environment, are at least 32 characters, must be different, and have **no default in production** (the server refuses to start). `.env` is in `.gitignore`; `.env.example` has names, no values.
- [x] Changing `TICKET_SECRET` invalidates every ticket already issued. Changing `AUTH_SECRET` logs everyone out.

## Known limits (honest list)
- Rate limits are kept in memory, per process. Several servers would need a shared store, such as Redis.
- The client IP is the socket address. Behind a proxy, every user would share the proxy's IP, so the limit would need the proxy's `X-Forwarded-For`, trusted only from that proxy.
- The login token is in `localStorage`. The CSP and the no-`innerHTML` rule are what keep scripts from reading it; an `HttpOnly` cookie would be stronger.
- The payment gateway is a mock: there's no real card handling to audit.
