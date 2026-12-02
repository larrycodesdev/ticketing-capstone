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
