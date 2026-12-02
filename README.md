# Event Ticketing and Booking: Course Capstone

**Organizers publish events. Attendees buy tickets. Staff check people in with QR codes.**

A full-stack ticketing platform built over nine Build sessions, in plain JavaScript
(Node.js 22.13 or newer, no outside packages).

- What each Build delivers: [docs/milestones.md](docs/milestones.md) and `docs/build-N.md`
- The backlog and definition of done: [docs/user-stories.md](docs/user-stories.md)
- Every important AI prompt, and what was wrong with the answer: [docs/ai-log.md](docs/ai-log.md)

## Run it

```bash
node --version     # v22.13.0 or higher
npm run demo       # Build 1: the booking story in the terminal
npm run benchmark  # Build 1: Map.get versus Array.find
npm test           # Build 2 onwards: every automated test
npm start          # Build 3 onwards: http://localhost:3000 (PORT to change it)
```

There is nothing to `npm install`: the project uses no outside packages.

## The API

`npm start`, then follow [docs/api-examples.md](docs/api-examples.md): every call with `curl`, in the order create, publish, book, pay.

## SQLite and the last ticket (Build 5)

```bash
npm run seed       # once: adds 5 published events to data/ticketing.db
npm start          # the API keeps its data after a restart
npm run oversell   # 50 people try to book the last seat at the same moment
```

`npm run oversell` runs the race twice. The Build 4 way (read the tier, check in JavaScript, then save) lets all 50 through, and the `sold` column still says 10 of 10. The Build 5 way takes the seats in one statement, `UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`, and only the request that changed a row gets the seat: 1 succeeds, 49 get `SOLD_OUT`. `test/oversell.test.js` proves it, and fails if the fix is removed.

The database file is `data/ticketing.db` (set `DATABASE_PATH` to use another). Delete `data/` to start again. The constraints are in `src/db/schema.sql`.

## The website (Build 6)

`npm start`, then open http://localhost:3000. Plain HTML, CSS and JavaScript (ES modules, no framework, no build step).
Pages get all their data through `public/js/api.js`; in Build 6 it answers from `public/js/mockData.js`.
Test cards: `4242 4242 4242 4242` is approved, `4000 0000 0000 0002` is declined. The card number never leaves the browser.

## Accounts and roles (Build 7)

```bash
cp .env.example .env   # then set AUTH_SECRET (the command to make one is in the file)
npm run seed           # adds demo accounts: organizer@example.com, attendee@example.com, staff@example.com
npm start
```

Sign up at http://localhost:3000/login.html as an attendee, an organizer or staff. Passwords are stored only as scrypt hashes; the API returns a signed HS256 token that the website sends as `Authorization: Bearer <token>`. Every role and ownership check happens on the server.

| Role | Pages |
|---|---|
| Attendee | What's on, event, checkout, My tickets |
| Organizer | My events: create, edit, add ticket types, publish, see bookings for their own events |
| Staff | Check-in (Build 9) |

## Refunds, expiry and the waitlist (Build 8)

| Cancel a paid booking | Refund |
|---|---|
| 7 days or more before the start | 100% |
| 2 days or more | 50% |
| Under 2 days | 0% (the booking is cancelled, nothing comes back) |
| After the start | Not allowed (`EVENT_STARTED`) |

An exact boundary gets the better rate. Refunds are rounded down to whole kobo. My tickets shows the refund before you confirm.

- **Unpaid holds** end after `HOLD_MINUTES` (10 by default). A job runs every `MAINTENANCE_SECONDS` to cancel them and release their seats. Paying after the hold ends gives `BOOKING_EXPIRED`.
- **Waitlist:** when a tier is sold out, "Join waitlist" adds you to the line (`POST /api/waitlist`). When seats free up, they go to the first person in line and are held for `OFFER_MINUTES` (30 by default). That person sees the offer with a countdown under My tickets. If it lapses, the seats go to the next person. While anyone is waiting, direct bookings for that tier get `SOLD_OUT`, so nobody can jump the line.
- Tests control the time through `src/lib/clock.js`; see `test/refunds.test.js`, `test/expiry.test.js` and `test/waitlist.test.js`. The debugging write-up is in [docs/debugging-log.md](docs/debugging-log.md).

## QR check-in and security (Build 9)

1. The organizer opens **My events → Door staff** and adds the email of a staff account. Staff can only scan events they are on the door list for.
2. After paying, the attendee sees a **QR code** on the confirmation and under My tickets. It holds `T1.<reference>.<time>.<signature>`: an HMAC-SHA256 signed with `TICKET_SECRET`, with no name or email.
3. Staff open **Check-in**, pick the event, and scan the code with the camera (in browsers that can read QR codes) or paste it. The page answers in large type:
   - **Admit N**
   - **Already used**, with the time of the first scan
   - **Do not admit**, with the reason: edited or made-up code, another event, or a cancelled or refunded booking

Two scans at the same moment admit exactly one: check-in is a single atomic `UPDATE ... WHERE status = 'paid'`.

The seeded demo staff account (`staff@example.com`) is on the door list of every demo event.

Every response carries a Content-Security-Policy (no inline scripts), `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`. Login and check-in are rate limited per IP address. `.github/workflows/ci.yml` runs `npm test` on every push and pull request. What we protect and how: [docs/security-checklist.md](docs/security-checklist.md).

The QR encoder `public/js/qr.js` was written for this project, because the course's vendored file was not available. Its output was checked with Apple's CoreImage QR decoder.

## Project layout

```
src/domain/   plain rules: no I/O, no HTTP
src/services/ business rules for the API, using domain rules and a repository
src/repositories/ data access only (SQLite)
src/db/       SQLite schema (constraints), migrations and the connection
src/lib/      tokens, ticket codes, rate limits, the clock and the mock payment gateway
src/jobs/     the maintenance job (expired holds and offers)
src/http/     router, routes and HTTP server: translation only
scripts/      things you run by hand
public/       the website (static files; public/js/qr.js is the QR encoder)
.github/      CI: npm test on every push
test/         automated tests (node:test), one per acceptance criterion
docs/         milestones, user stories, architecture and the AI log
```

## Rules of the road

- Work on a branch called `build-N`, open a pull request, merge to `main`. Never push straight to `main`.
- Never commit secrets, passwords or `.env` files.
- Money is stored as whole numbers of the smallest unit (kobo or cents), never as decimals.
- We are responsible for every line, including the lines the AI wrote.
