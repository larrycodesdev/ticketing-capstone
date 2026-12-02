# Debugging write-up (Build 8)

> The course says the instructor hands out `docs/debugging-exercise.md`. It is not in the course repository yet.
> Until it arrives, this write-up follows the same method on three real bugs from this project.
> When the exercise arrives, add it as its own section here.

Every bug below follows the same five steps: **observe → reproduce → isolate → fix → prove with a test**.

## 1. A booking cancelled during payment kept the money

- **Observe:** Build 5 left a known gap. `pay()` charges the card and then marks the booking paid with a compare-and-set. If the booking was cancelled, or its hold expired, between those two steps, the compare-and-set fails. The card has been charged, but there is no ticket.
- **Reproduce:** In `test/refunds.test.js`, a gateway whose `charge` cancels the booking before it returns. Before the fix, `pay()` threw `INVALID_STATE` and the gateway's ledger still held the charge.
- **Isolate:** Only the window between `charge` and `updateBookingIfStatus('pending' → 'paid')` matters. The gateway can't know about bookings, so the service has to fix it.
- **Fix:** When the compare-and-set loses, `pay()` refunds the charge in full with the key `void:<bookingId>`, then reports the booking's real state. The key makes the refund idempotent, so a retry never refunds twice.
- **Prove:** The test checks that the refund ledger holds exactly the charged amount. Removing the refund call makes the test fail.

## 2. "Render process gone" in the browser checks (Build 7)

- **Observe:** In the headless Chrome walkthrough, the page stopped answering after a sign-up, and the next DevTools call timed out.
- **Wrong first guess:** An endless loop in the login redirect (`safeNext`). Changing the code would have been a guess.
- **Isolate:** I paused the page with the DevTools debugger. No JavaScript was running, so it wasn't a loop. Then I loaded a static page in a loop with no app code: the renderer died after about 8 loads every time.
- **Fix:** It's a limit of this environment's headless Chrome, not an app bug. The walkthroughs now run in short phases that share one browser profile (`CDP_PROFILE`).
- **Lesson:** Find out *where* something hangs before changing code.

## 3. ₦2,500.5 (Build 6)

- **Observe:** A price of 250050 kobo showed as "₦2,500.5".
- **Reproduce:** A unit test, `formatMoney(250050)`.
- **Isolate:** One `Intl.NumberFormat` allowed 0 to 2 decimal places, so it dropped the trailing zero.
- **Fix:** Two formatters: whole naira, or always two decimals.
- **Prove:** The test now expects "₦2,500.50".

## How the Build 8 tests were checked

Each rule was broken on purpose to prove its test can fail. Every test went back to passing once the rule was restored.

| Rule broken | Result |
|---|---|
| Refund boundary `>=` changed to `>` | 2 boundary tests failed (exactly 7 days, exactly 2 days) |
| Paid cancel without compare-and-set | "two cancels at the same moment" failed (seats released twice) |
| Waitlist offer not holding seats | 5 waitlist tests failed |
