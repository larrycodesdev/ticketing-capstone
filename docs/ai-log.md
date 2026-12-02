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
