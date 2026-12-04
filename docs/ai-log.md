# AI log

For every significant prompt: what I asked, what came back, and what was wrong with it
(or "nothing") and what I changed. At least one entry per Build.

## Build 1

### Prompt 1: Build 1 prompt (docs/build-1.md)
- **What I asked:** The Build 1 prompt: `errors.js`, `ids.js`, a linked-list `waitlistQueue.js`, `inventory.js` (createStore, createEvent, addTier, bookTickets, cancelBooking, findBookingByReference, joinWaitlist), `scripts/demo.js`, `scripts/benchmark-lookup.js`, and the `demo`/`benchmark` scripts.
- **What came back:** All six pieces, plus `src/domain/validation.js` (shared input checks, so Build 2 can reuse them instead of copying), a `normalizeReference` helper so "k7qx m3td" finds "K7QX-M3TD", a waitlist per ticket tier (S11 says "a sold-out tier"), and `peekWaitlist`/`takeNextFromWaitlist`/`listWaitlist` for the demo and Build 8.
- **What was wrong (or "nothing"), and what I changed:**
  - I tried to break it on purpose (quantity 0, -1, 2.5, "2", 11, NaN; price 10.5 and "5"; capacity 0; the date 2026-02-31; missing fields; unknown ids). Everything was refused with the right code except one: `bookTickets()` with no tier id answered `NOT_FOUND`. A missing input is a bad request, so it should be `VALIDATION`. I now validate ids before looking them up.
  - `new Date('2026-02-31')` silently becomes 3 March in JavaScript, so a plain "is it a date" check would accept it. The validation compares the year, month and day back to the input.
  - The first design handed callers the stored objects, so `booking.status = 'cancelled'` outside the module would have changed the store without releasing seats. The domain now returns copies. I checked that editing a returned booking leaves the store unchanged.
  - Checked that a refused booking changes nothing (the sold count and the number of bookings are the same before and after) and that cancelling twice releases the seats only once.
- **Rules I was unsure about:** whether joining a waitlist should be allowed while seats are left (I refuse it with `INVALID_STATE`: just book instead); whether a person can be on the same waitlist twice (refused, `ALREADY_ON_WAITLIST`); whether venue is required (optional for now; S02's criteria only reject a missing title or city); whether a price of 0 (a free ticket) is allowed (yes).
- **Big O, from the benchmark:** with 100,000 bookings, 500 lookups took about 740 ms with `Array.find` and about 0.3 ms with `Map.get`. With 200,000, `Array.find` roughly doubled (about 1,280 ms) and `Map.get` stayed under a millisecond. `Array.find` checks bookings one by one until it hits, so it is O(n) per lookup and grows with the list. `Map.get` hashes the reference and jumps straight to its slot, so it is O(1) on average and does not depend on the list's size. (Sub-millisecond timings jump around from run to run, so the Map number is noise, not growth.) The same idea explains the queue: a million enqueue/dequeue pairs on the linked list took about 170 ms, while emptying a 100,000-item array with `shift()` took about 1.5 s, because every `shift()` moves all the remaining items.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** The Build 2 prompt: a hand-written stable `mergeSort`, `publishEvent` and `listEventSummaries` in `inventory.js`, pure `filterEvents`/`sortEvents`/`searchEvents` in `eventSearch.js`, one test per acceptance criterion for S02 to S06, and `npm test`. Before the prompt I wrote draft S04 criteria in `docs/build-2.md` (to replace with the ones from class).
- **What came back:** A bottom-up merge sort (no recursion, so no stack depth limit), `toEventSummary` (the flat shape search works on: cheapest price, total seats left), `unpublishEvent`, and 60 tests in `test/` covering S02, S03, S04, S05 and S06 plus the queue and the sort.
- **What was wrong (or "nothing"), and what I changed:**
  - All 60 tests passed on the first run, which proves nothing by itself, so I broke the code on purpose. Changing `<= 0` to `< 0` in the merge (taking from the right run on a tie) failed the two stability tests. Removing the end-of-day rule for a date-only `to` failed the "5 PM on 5 December" test. Both came back green after I restored the code.
  - The first lookup of the sort option was `COMPARATORS[sortBy]`. With `sortBy = 'constructor'` that finds `Object`'s constructor instead of throwing `VALIDATION`. It now uses `Object.hasOwn`, with a test.
  - A draft event could still be booked through `bookTickets`. Now only a published event can be booked (`INVALID_STATE`), and the Build 1 demo publishes its event first.
- **Rules I was unsure about:** time zones. Date-only `from`/`to` mean the start or end of that day in UTC, so an event at 00:30 Lagos time on 6 December (23:30 UTC on the 5th) counts as 5 December. I left it as UTC and noted it here. The search also matches the venue, as the prompt says, though S05 only mentions titles.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** The Build 3 prompt: `docs/architecture.md` with three Mermaid diagrams, the booking state machine as data, a router with `:params`, a `node:http` server with `/health`, JSON errors and static files, `config.js`, `server.js`, `npm start`, and tests.
- **What came back:** All of it, plus a 405 with an `Allow` header for a known path with the wrong method, a 1 MB body limit (413), a 415 for a body that is not JSON, and `HEAD` support. `inventory.js` now uses `assertTransition` for cancelling, so the Build 1 core follows the same table.
- **What was wrong (or "nothing"), and what I changed:**
  - `config.js` found `public/` with `new URL('../public/', import.meta.url).pathname`. Our folder is "DSA Ticketing project", and `.pathname` keeps the spaces as `%20`, so the server would have answered 404 for every page. It now uses `fileURLToPath`. A test serves `index.html` from this real folder, so it would catch this.
  - The router looked up states and sort options with `obj[key]`. For the state machine, `canTransition('toString', 'paid')` would have found `Object.prototype.toString`. `Object.hasOwn` fixes it, with a test.
  - I checked that the path-escape tests can fail. I removed both protections (normalising the path, then checking it is still inside `public/`) and two tests failed (`%2e%2e%2fpackage.json` and `..%2fsrc%2fconfig.js`: `fetch` and the URL parser clean up plain `../` themselves, so the tests send raw HTTP to try the encoded forms too). With the code restored, all 112 pass.
  - My first try at that check used `git stash`, which would have swept up all the uncommitted Build 3 work. My tool refused it, and I used a copy of the file instead. Lesson: never use a git command as a quick backup in the middle of work.
- **Rules I was unsure about:** which status a `DomainError` code with no entry in the table should get (400, and unknown non-domain errors get 500); whether `paid -> cancelled` should exist next to `paid -> refunded` (kept, as the prompt lists it: Build 8 uses it for a cancel with a 0% refund).

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** The Build 4 prompt: an async in-memory repository, `eventService` and `bookingService` that receive the repository (dependency injection), a mock payment gateway, the REST routes with an `x-user-id` header, `docs/api-examples.md`, and API tests that start the real server.
- **What came back:** `src/repositories/memory.js`, `src/services/eventService.js`, `src/services/bookingService.js`, `src/lib/mockPaymentGateway.js`, `src/http/routes.js`, `src/app.js` (wires the layers together; tests build their own copy), `docs/api-examples.md` and `test/api.test.js` (18 tests over HTTP). Also `GET /api/events/:id`, `GET /api/bookings/:reference` and `POST /api/events/:id/unpublish`, which S04 and the examples need but the prompt did not list.
- **What was wrong (or "nothing"), and what I changed:**
  - The prompt says to reuse the domain rules, not copy them, but the event, tier and quantity checks lived privately inside `inventory.js`. I moved them to `src/domain/rules.js`, and both `inventory.js` and the services use them. All 112 earlier tests still passed after the move.
  - "The card is charged only once" (S07) was not safe with only a status check: two pay requests at the same moment both see `pending` before either saves, and both charge. The gateway now takes an idempotency key (the booking id) and returns the first result for a repeat, like real providers do. A test fires 3 pays at once and checks the ledger has 1 charge.
  - "Never sees a card number": the API takes a payment token (`tok_ok`, `tok_declined`), not a card. In Build 6 the page swaps the test card number for a token before calling the API, like a real provider's card form.
  - I ran every `curl` block in `docs/api-examples.md`, word for word, against the real server: published, search, pending, `PAYMENT_DECLINED`, paid, `INVALID_TRANSITION` on paying twice, cancelled.
  - Organizer ownership (`FORBIDDEN` for someone else's event) is checked already, as it costs one line with `x-user-id`. A draft is `NOT_FOUND` for anyone but its organizer, so it does not leak that the event exists.
- **Known gaps, left on purpose:** `book()` reads the tier, checks seats in JavaScript, then saves. Two requests at the same moment can both take the last seat. That is the Build 5 problem. Also, if a booking is cancelled while its card is being charged, the charge goes through and the booking stays cancelled: money taken, no ticket. Build 8 (refunds) has to handle that.
- **Rules I was unsure about:** which status for paying someone else's booking (403 `FORBIDDEN`, as in S13); 402 for `PAYMENT_DECLINED`; whether the price filter should take naira or kobo (kobo, `maxPriceCents`, so money stays whole numbers everywhere).

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** `schema.sql` and `connection.js` on `node:sqlite`, a SQLite repository with the same methods as `memory.js`, `npm run seed`, and `scripts/oversell-demo.js`: 50 bookings for the last seat with `Promise.all`. No fix yet.
- **What came back:** The schema with PRIMARY KEY, FOREIGN KEY, UNIQUE and CHECK (including `CHECK (sold >= 0 AND sold <= capacity)`, whole-number checks with `typeof(...) = 'integer'`, and `total_cents = unit_price_cents * quantity`), migrations counted with `PRAGMA user_version`, `src/repositories/sqlite.js` with `?` placeholders, the seed (does nothing if there are already events) and the demo.
- **What was wrong (or "nothing"), and what I changed:**
  - The demo result: **50 of 50 succeeded** for 1 seat, and the `sold` column said 10 of 10. The CHECK did not fire, because every request read `sold = 9` and saved `9 + 1`. That is a lost update, not an overflow. The demo had to count booking rows to show the problem; reading `sold` alone hides it.
  - SQLite ignores FOREIGN KEY unless `PRAGMA foreign_keys = ON` is set on every connection. `connection.js` sets it, and a test proves a tier for a missing event is refused.
  - With no signup yet, bookings would fail their FOREIGN KEY on `users`. The repository inserts a bare user row the first time an id is seen (`INSERT OR IGNORE`). Build 7 replaces that with real accounts.
  - `updateEvent`/`updateBooking` build `SET a = ?, b = ?` from the names of the changed fields. Column names cannot be placeholders, so they come from a fixed allow-list. A test passes a field name that looks like SQL and it is refused.
  - Every later Build adds tables, and `CREATE TABLE` in one big file would either fail or be skipped on an existing database. So migrations run once each, in order, and the data survives.

### Prompt 2: fix it
- **What I asked:** Take the seats with one atomic UPDATE and use the changed-row count; no lock variable and no second check; `test/oversell.test.js`; the demo before and after.
- **What came back:** `reserveSeats`/`releaseSeats` (`UPDATE ... WHERE sold + ? <= capacity` / `WHERE sold - ? >= 0`), `updateBookingIfStatus` (compare-and-set on the status), `book()` using `reserveSeats`, cancel and pay using compare-and-set, and a demo that runs the race both ways. **Before: 50 succeeded, 50 booking rows. After: 1 succeeded, 49 `SOLD_OUT`, 1 booking row.**
- **Why a lock variable or a second check does not work:** A second check reads the same stale number, because all 50 requests can read before any of them writes: checking twice makes the gap smaller, not gone. A lock variable lives in one Node process, so a second server, or a script writing to the same database file, never sees it, and a lock not released after an error blocks every booking after it.
- **What was wrong (or "nothing"), and what I changed:**
  - I removed the fix (put the Build 4 read-check-save back) and ran the tests: the S08 test and the mixed-quantity test **failed**, then passed again with the fix restored. 146 pass.
  - The HTTP version of the race (50 `fetch` calls at once) **passed even without the fix**: separate HTTP requests arrive spread out in time, so their reads and writes rarely overlap. A test that only went over HTTP would have looked fine while the bug was there. The service-level test, where the race really happens, is the one that proves S08.
  - If saving the booking failed after the seat was taken, the seat stayed taken forever. `book()` now gives the seats back in a `catch`, with a test that makes `insertBooking` throw.
  - Cancelling used to read the status, then save. Two cancels at the same moment could both release the seats. It is now `UPDATE ... WHERE status = 'pending'`, and only the request that changed the row releases seats. A test fires two cancels at once.
  - One of my tests was named "two bookings cannot share a reference" but actually tested user emails. I split it into the two tests it should have been.
- **Still open for Build 8:** a booking cancelled while its card is being charged keeps the charge (money taken, no ticket); refunds have to fix it.

## Build 6

### Prompt 1: Build 6 prompt (docs/build-6.md)
- **What I asked:** The Build 6 prompt: `index.html` (search, city, maximum price, sort) and `event.html` (tiers, quantity, checkout), an `el()` helper that never uses `innerHTML` for data, `mockData.js` and `api.js` with the real API's shapes, the page scripts and the CSS.
- **What came back:** The two pages, `public/js/ui.js` (`el`, `formatMoney`, `nairaToKobo`, date and countdown formatting), `mockData.js`, `api.js` (the only data access; same shapes and error codes as `docs/api-examples.md`), `payments.js` (turns a test card into a `tok_` token, so the API never sees a card number), `pages/home.js`, `pages/event.js` and `css/styles.css`. Scripts load with `<script type="module" src>`, with no inline script, ready for the Content-Security-Policy in Build 9.
- **Design:** I gave the page one direction instead of the default AI look (Inter, purple gradient, rounded cards everywhere): ink on white with one green for actions; system fonts with monospace digits for prices, times and references, as on a printed ticket; events as a listing with a date block; ticket tiers drawn as perforated stubs.
- **What was wrong (or "nothing"), and what I changed:**
  - I drove the real pages in headless Chrome: filter Lagos + max ₦5,000 + sort by price; a bad price; the sold-out VIP tier (marked, select and button disabled); the quantity capped at the 3 seats left; book; the countdown from 10:00; a declined card (error shown, Pay still enabled); then the approved card (ticket with the reference). Everything worked.
  - The screenshots showed the "All events" link touching the page title, and the perforation notch of one stub running into the next. Both fixed and checked in a second screenshot. The browser console showed a 404 for `/favicon.ico`; added a favicon.
  - `formatMoney(250050)` gave "₦2,500.5". One `Intl.NumberFormat` was allowed 0 to 2 decimals, so it dropped the trailing zero. Two formatters now: whole naira, or always two decimals. A unit test caught it.
  - Turning the typed maximum price into kobo with `Number(text) * 100` gives `1998.9999999999998` for 19.99. `nairaToKobo` splits on the dot and adds whole numbers instead, with a test.
  - Changing the home page broke the Build 3 test that looked for the old placeholder heading; updated the test.
- **Rules I was unsure about:** the mock `listEvents` repeats a simplified version of the server's search. It is thrown away in Build 7, so I did not share code across the browser/server line. A hold that runs out only disables Pay on the page; the server releasing the seats is Build 8.

## Build 7

### Prompt 1: Build 7 prompt (docs/build-7.md)
- **What I asked:** The Build 7 prompt: scrypt passwords, HS256 tokens with node:crypto, signup/login/me, `requireUser`/`requireRole` guards replacing `x-user-id`, ownership checks, a `fetch`-based `api.js` with `session.js`, `login.html`, `tickets.html` and `organizer.html`, and tests for login, bad and expired tokens, the wrong role, and reading someone else's booking.
- **What came back:** `src/lib/password.js`, `src/lib/token.js`, `src/services/authService.js`, `src/http/guards.js`, migration `002-accounts.sql`, new routes (`/api/auth/*`, `GET /api/bookings`, `PATCH /api/events/:id`, `/api/organizer/events` and their bookings), the real `api.js`, `session.js`, `nav.js`, the three pages, `.env.example`, and `test/auth.test.js` (23 tests). `memory.js` and `mockData.js` are deleted: nothing used them any more.
- **What was wrong (or "nothing"), and what I changed:**
  - **The spec contradicts itself.** The Build 7 prompt says another attendee's booking should give `NOT_FOUND`; S13's acceptance criterion says `FORBIDDEN`. I followed S13, because the acceptance criteria are what the tests check. (`NOT_FOUND` hides whether a reference exists, which is a fair argument for the prompt's version. Worth asking the instructor.)
  - The first `login` returned straight away for an unknown email, but ran scrypt (about 50 ms) for a known one. The messages were the same, but the timing told an attacker which emails have accounts. It now checks the password against a dummy hash when the email is unknown.
  - `authenticate` first trusted the role inside the token. A token stays valid for 12 hours, so an account whose role changed would keep its old powers. The role now comes from the database on every request; the token only says who you are.
  - Mutation checks: removing the "alg must be HS256" line failed the HS512 test; removing the organizer ownership check failed both "another organizer" tests. Restored, all green.
  - The last part of `next` after login could send people to another website (`?next=https://evil.example`): an open redirect. `safeNext` only allows same-site paths, with a test that includes `//evil.example` and `/\evil.example`.
  - Driving the pages in headless Chrome found a real bug: after creating an event, the "Create draft" button stayed disabled, so you could not create a second event without reloading. The form helper only re-enabled the button on errors. Fixed and checked by creating two events in a row.
  - The browser test kept dying with "Render process gone". I paused the page through the DevTools debugger (no JavaScript was running), then loaded plain pages in a loop: headless Chrome in this environment loses its renderer after about 8 page loads, whatever the page. A test-tool limit, not an app bug: I split the walkthrough into three shorter runs that share one browser profile. Lesson: when something hangs, find out where before changing code.
  - The full Build 7 path then passed in the browser: an organizer signs up, creates an event, adds a tier and publishes; a logged-out visitor clicks Book, is sent to log in, signs up as an attendee and comes back; books 2, has a card declined, pays; sees the ticket as Paid; and is turned away from the organizer page.
- **Rules I was unsure about:** whether to let anyone sign up as staff (allowed, as the prompt says; in Build 9 staff can only scan events an organizer assigns them to, so a self-made staff account can do nothing). Tokens are kept in `localStorage`, which any script on the page can read; that is why `innerHTML` is banned and Build 9 adds a Content-Security-Policy. Organizers cannot book tickets with their organizer account.

## Build 8

### Prompt 1: Build 8 prompt (docs/build-8.md)
- **What I asked:** The Build 8 prompt: a controllable clock, a pure `calculateRefund`, cancel-and-refund with a compare-and-set, `seatService` and `waitlistService` with timed offers, a maintenance job for unpaid holds, the UI (refund amount before confirming, "Join waitlist", offer countdown with Accept), and tests for every boundary.
- **What came back:**
  - `src/lib/clock.js`, `src/domain/refundPolicy.js` and migration `003-refunds-waitlist.sql` (refund columns and a `waitlist_entries` table, with a unique index so nobody is in line twice for a tier)
  - `refund` added to the mock gateway (idempotent like `charge`), the rewritten `bookingService` (`quoteCancel`, `cancel`, `expireHolds`), `seatService`, `waitlistService` and `src/jobs/maintenance.js`
  - the waitlist routes, the new error codes (`NOT_SOLD_OUT`, `EVENT_STARTED` 409, `BOOKING_EXPIRED`, `OFFER_EXPIRED` 410), the page changes, and three test files
  - 210 tests pass
- **What was wrong (or "nothing"), and what I changed:**
  - **The Build 5 gap is closed.** A booking cancelled or expired while its card was being charged used to keep the money. `pay()` now refunds the charge in full (key `void:<id>`) when it loses the race. There is a test whose gateway cancels the booking mid-charge.
  - A gap the prompt doesn't cover: freed seats could be booked directly by someone not in line, ahead of the people waiting. I made booking a tier return `SOLD_OUT` while anyone is in line for it, so the waitlist means something.
  - Another gap: the maintenance job runs every few seconds, so a hold can have ended without the job having cancelled it yet. `pay()` checks the hold itself first, expires the booking and returns `BOOKING_EXPIRED` without charging the card.
  - Mutation checks: changing the boundary `>=` to `>` failed 2 tests. Taking out the compare-and-set on a paid cancel failed "two cancels at the same moment". Making offers not hold seats failed 5 tests. All tests pass again with the rules restored.
  - Browser check in headless Chrome, in three phases:
    - Attendee C joins the waitlist for a sold-out 1-seat tier and is shown as number 1.
    - Attendee B opens My tickets, clicks "Cancel and refund", sees "You will get back ₦15,000 (100%)", and confirms. The booking shows Refunded ₦15,000.
    - C sees the offer with a 29:50 countdown, clicks Accept, and lands on checkout for that booking.
- **Debugging exercise:** `docs/debugging-exercise.md` is given out by the instructor and isn't in the repo yet. `docs/debugging-log.md` applies the same method to three real bugs and will take the exercise when it arrives.
- **Rules I was unsure about:**
  - When the refund is 0%, the booking becomes `cancelled`, not `refunded`.
  - An offer for more seats than are free waits until enough seats are free; it does not skip to someone further back. That keeps the line strictly first in, first out.
  - Offers that lapse are passed on by the maintenance job, or straight away when the person tries to accept.

## Build 9

### Prompt 1: Build 9 prompt (docs/build-9.md)
- **What I asked:** The Build 9 prompt:
  - signed ticket codes (HMAC-SHA256, a separate secret, no personal data)
  - a QR code on every paid booking
  - `checkinService` plus `POST /api/checkin` plus `checkin.html`, for staff only
  - security headers and rate limiting
  - a CI workflow, a security checklist and `.env.example`
  - tests for a forged code, a duplicate scan, a cancelled booking, the wrong role and two scans at once
- **What came back:**
  - `src/lib/ticketToken.js`, `src/services/checkinService.js`, `src/lib/rateLimit.js` and `src/http/securityHeaders.js`
  - migration `004-checkin.sql`: `checked_in_at`/`checked_in_by`, plus an `event_staff` door list
  - routes for the door list, the staff's events and check-in
  - `public/js/qr.js`, `public/checkin.html`, a QR code on My tickets and on the payment confirmation, and a "Door staff" panel on My events
  - `.github/workflows/ci.yml`, `docs/security-checklist.md`, and `TICKET_SECRET` in `.env.example` and the config
  - `test/checkin.test.js`, `test/security.test.js` and `test/qr.test.js`: 253 tests pass
- **What was wrong (or "nothing"), and what I changed:**
  - **The prompt says to "treat the vendored public/js/qr.js as a black box", but the file wasn't in the course repo.** No outside packages are allowed, so the encoder was written from scratch: byte mode, level M, versions 1 to 10, Reed-Solomon, all eight masks with the penalty score. A wrong QR encoder still draws a convincing black-and-white square, so I checked it with an independent decoder (Apple CoreImage) on 8 samples, from 1 to 213 bytes, including UTF-8 and versions 7 to 10. All 8 decoded correctly. The tests pin that output down. If the instructor gives out their `qr.js`, use theirs.
  - **The prompt names the forged-code and duplicate cases, but not the door list.** Without it, any staff account (anyone can sign up as staff) could check tickets in at any event. Organizers now add staff by email, and staff not on the list get `FORBIDDEN`.
  - A valid signature alone isn't enough: the check-in also requires that the time in the code matches the booking's payment time. That's a second check, not the main defense.
  - **A test passed for the wrong reason.** My first "no refund" check-in test moved the test clock with `clock.advance(9.5 * 86_400_000)`, but `advance` takes `{ days, hours, … }`. A bare number was silently ignored, so the booking got a full refund instead of none, and an S14 test that "advanced one minute" had not moved time at all. `advance` now throws on anything but an object, and the tests use `{ days: 9, hours: 12 }`. This is my "the AI got this wrong" story for the demo: a test helper that accepts bad input quietly makes tests that prove nothing.
  - Mutation checks:
    - Replacing the one-statement check-in with read-then-write failed "two staff scanning at the same moment" (2 admitted).
    - Removing the signature comparison failed 6 tests.
    - Restored: 253 pass.
  - The ticket code isn't included in the organizer's booking list, only for the attendee who owns the booking. There is a test for this.
  - Full path in headless Chrome:
    - The organizer adds door staff; adding an attendee's email is refused.
    - An attendee books 2 and pays; the QR code shows on the confirmation and on My tickets.
    - **CoreImage decoded the QR from a screenshot of the page.** Staff pasted that code: "Admit 2". Again: "Already used", with the first time. An edited code: "Do not admit".
    - No CSP errors in the console.
- **Rules I was unsure about:**
  - `INVALID_TICKET` is 400; `WRONG_EVENT`, `TICKET_CANCELLED` and `ALREADY_CHECKED_IN` are 409.
  - Login is limited to 10 per IP per 15 minutes; check-in to 120 per IP per minute (a busy door).
  - Rate limits ignore `X-Forwarded-For`, because any client can set it.
  - Check-in isn't restricted to the day of the event.
  - Camera scanning uses the browser's built-in `BarcodeDetector` (Chrome on Android and macOS). Other browsers paste the code, or use a USB scanner, which types into the field.
- **A doc went stale.** A final check of every Build's "Done when" list found that `docs/api-examples.md` still used Build 4's `x-user-id` header, which Build 7 had replaced with login tokens: most of its curl calls returned 401. It now covers signup and login tokens plus the Build 8 and 9 calls, and every block was run against the live server with the expected statuses. Lesson: when a Build changes how the API works, re-run the old docs too.
- **Found by hand while clicking through:** after searching "abuja", emptying the search box kept showing only the Abuja event. The text boxes only searched on Enter or "Show events", while City and Sort searched as soon as they changed. The text boxes now search as you type, after a 300 ms pause, so clearing one brings the full list back. Only the newest search may update the list, so a slow older reply can't overwrite a newer one. Checked in the browser: `?q=abuja` gives 1 event, clearing the box gives 7, and typing "lag" gives 4.
- **CI verified:** the first push to GitHub ran the workflow on Node 22.23.5: 253 tests, 253 pass. GitHub warned that `actions/checkout@v4` and `actions/setup-node@v4` run on a deprecated Node 20 runtime; it is a warning, not a failure.
