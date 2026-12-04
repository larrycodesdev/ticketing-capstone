# API examples (curl)

Start the server with `npm start`, then run these blocks in order in another terminal. Each step saves what the next one needs.

You say who you are with a login token: `Authorization: Bearer <token>`. (Until Build 7, this was an `x-user-id` header.)

Every error has the same shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "General is sold out" } }
```

| Code | Status |
|---|---|
| `VALIDATION`, `BAD_JSON`, `INVALID_TICKET` | 400 |
| `UNAUTHENTICATED`, `INVALID_CREDENTIALS` | 401 |
| `PAYMENT_DECLINED` | 402 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION`, `ALREADY_CANCELLED`, `ALREADY_ON_WAITLIST`, `EMAIL_TAKEN`, `NOT_SOLD_OUT`, `EVENT_STARTED`, `WRONG_EVENT`, `TICKET_CANCELLED`, `ALREADY_CHECKED_IN` | 409 |
| `BOOKING_EXPIRED`, `OFFER_EXPIRED` | 410 |
| `RATE_LIMITED` | 429 |

## 0. Accounts

`signup` returns `{ user, token }`. `login` with the same email and password returns a new token.

```bash
BASE=http://localhost:3000
RUN=$(date +%s)   # makes the emails unique, so you can run this file more than once
json() { node -pe "JSON.parse(require('fs').readFileSync(0)).$1"; }
signup() { curl -s -X POST $BASE/api/auth/signup -H 'content-type: application/json' \
  -d "{\"name\":\"$1\",\"email\":\"$1-$RUN@example.com\",\"password\":\"password-1234\",\"role\":\"$2\"}" | json token; }

ORG=$(signup ngozi organizer)
ADA=$(signup ada attendee)
BAYO=$(signup bayo attendee)
SAM=$(signup sam staff)
curl -s $BASE/api/auth/me -H "authorization: Bearer $ADA"
```

## 1. Create an event (organizer)

```bash
EVENT_ID=$(curl -s -X POST $BASE/api/events \
  -H "authorization: Bearer $ORG" -H 'content-type: application/json' \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2027-03-12T17:00:00+01:00"}' \
  | json id)
echo $EVENT_ID
```

`201 Created`, with the event as a `draft`. Only organizers can do this; an attendee's token gets `403 FORBIDDEN`.

## 2. Add a ticket tier

Prices are whole kobo: `500000` is ₦5,000.

```bash
TIER_ID=$(curl -s -X POST $BASE/api/events/$EVENT_ID/tiers \
  -H "authorization: Bearer $ORG" -H 'content-type: application/json' \
  -d '{"name":"General","priceCents":500000,"capacity":3}' \
  | json id)
echo $TIER_ID
```

## 3. Publish it

```bash
curl -s -X POST $BASE/api/events/$EVENT_ID/publish -H "authorization: Bearer $ORG"
```

To hide it again: `POST /api/events/$EVENT_ID/unpublish`. An organizer's own events, drafts included: `GET /api/organizer/events`.

## 4. Search published events (anyone, no token)

```bash
curl -s "$BASE/api/events?q=tech&city=lagos&maxPriceCents=600000&sort=price"
curl -s "$BASE/api/events?from=2027-03-01&to=2027-03-31&onlyAvailable=true&sort=date"
curl -s $BASE/api/events/$EVENT_ID
```

Query parameters, all optional:
- `q`: title or venue
- `city`
- `from`, `to`: dates, inclusive
- `maxPriceCents`
- `onlyAvailable=true`
- `sort`: `date` (the default), `price` or `availability`

## 5. Book tickets (attendee)

```bash
REF=$(curl -s -X POST $BASE/api/bookings \
  -H "authorization: Bearer $ADA" -H 'content-type: application/json' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}" \
  | json reference)
echo $REF
curl -s $BASE/api/bookings/$REF -H "authorization: Bearer $ADA"
curl -s $BASE/api/bookings -H "authorization: Bearer $ADA"   # all of Ada's bookings
```

`201 Created` returns a `pending` booking with its `reference` and `holdExpiresAt` (10 minutes by default). Asking for more seats than are left gives `409 SOLD_OUT`. Another attendee reading Ada's booking gets `403 FORBIDDEN`.

## 6. Pay (mock payment)

The server never sees a card number. The browser swaps the card for a token first, like a real payment provider: `tok_ok` is approved and `tok_declined` is declined.

```bash
# Declined: 402 PAYMENT_DECLINED, and the booking stays pending
curl -s -X POST $BASE/api/bookings/$REF/pay \
  -H "authorization: Bearer $ADA" -H 'content-type: application/json' -d '{"paymentToken":"tok_declined"}'

# Approved: 200, status "paid", with the signed ticketCode that goes in the QR code
TICKET=$(curl -s -X POST $BASE/api/bookings/$REF/pay \
  -H "authorization: Bearer $ADA" -H 'content-type: application/json' -d '{"paymentToken":"tok_ok"}' \
  | json ticketCode)
echo $TICKET

# Paying again: 409 INVALID_TRANSITION, and the card is not charged twice
curl -s -X POST $BASE/api/bookings/$REF/pay \
  -H "authorization: Bearer $ADA" -H 'content-type: application/json' -d '{"paymentToken":"tok_ok"}'
```

If the hold ran out before paying: `410 BOOKING_EXPIRED`, nothing is charged, and the seats are released.

## 7. Cancel, refunds and the waitlist (Build 8)

Bayo takes the last seat and cancels it, unpaid. The seats go straight back on sale.

```bash
REF2=$(curl -s -X POST $BASE/api/bookings \
  -H "authorization: Bearer $BAYO" -H 'content-type: application/json' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}" | json reference)
curl -s -X POST $BASE/api/bookings/$REF2/cancel -H "authorization: Bearer $BAYO"
```

Cancelling again gives `409 ALREADY_CANCELLED`.

The tier has 1 seat left. Bayo books it, which sells the tier out, so Ada can join the waitlist:

```bash
REF3=$(curl -s -X POST $BASE/api/bookings \
  -H "authorization: Bearer $BAYO" -H 'content-type: application/json' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}" | json reference)
curl -s -X POST $BASE/api/bookings/$REF3/pay \
  -H "authorization: Bearer $BAYO" -H 'content-type: application/json' -d '{"paymentToken":"tok_ok"}'

# Sold out: Ada joins the waitlist (201). Joining while seats are left gives 409 NOT_SOLD_OUT.
ENTRY=$(curl -s -X POST $BASE/api/waitlist \
  -H "authorization: Bearer $ADA" -H 'content-type: application/json' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}" | json id)

# Bayo checks his refund first, then cancels: more than 7 days out is 100%.
curl -s $BASE/api/bookings/$REF3/cancel-quote -H "authorization: Bearer $BAYO"
curl -s -X POST $BASE/api/bookings/$REF3/cancel -H "authorization: Bearer $BAYO"
```

The freed seat is now held for Ada, the first in line, for 30 minutes:

```bash
curl -s $BASE/api/waitlist -H "authorization: Bearer $ADA"     # status "offered", offerExpiresAt
curl -s -X POST $BASE/api/waitlist/$ENTRY/accept -H "authorization: Bearer $ADA"   # 201: a pending booking to pay
```

Refunds by time to the event:

| Time before the event | Refund |
|---|---|
| 7 days or more | 100% |
| 2 days or more | 50% |
| Less than 2 days | 0% |
| After it has started | `409 EVENT_STARTED` |

An offer accepted after its deadline gives `410 OFFER_EXPIRED`. To leave the line: `POST /api/waitlist/$ENTRY/leave`.

## 8. Door staff and check-in (Build 9)

```bash
# The organizer puts Sam on the door list for this event
curl -s -X POST $BASE/api/events/$EVENT_ID/staff \
  -H "authorization: Bearer $ORG" -H 'content-type: application/json' -d "{\"email\":\"sam-$RUN@example.com\"}"
curl -s $BASE/api/staff/events -H "authorization: Bearer $SAM"

# First scan: 200 {"admitted":true, ...}
curl -s -X POST $BASE/api/checkin \
  -H "authorization: Bearer $SAM" -H 'content-type: application/json' \
  -d "{\"code\":\"$TICKET\",\"eventId\":\"$EVENT_ID\"}"

# Second scan: 409 ALREADY_CHECKED_IN, with details.checkedInAt from the first scan
curl -s -X POST $BASE/api/checkin \
  -H "authorization: Bearer $SAM" -H 'content-type: application/json' \
  -d "{\"code\":\"$TICKET\",\"eventId\":\"$EVENT_ID\"}"

# An edited code: 400 INVALID_TICKET. An attendee trying to scan: 403 FORBIDDEN.
curl -s -X POST $BASE/api/checkin \
  -H "authorization: Bearer $SAM" -H 'content-type: application/json' \
  -d "{\"code\":\"${TICKET}x\",\"eventId\":\"$EVENT_ID\"}"
curl -s -X POST $BASE/api/checkin \
  -H "authorization: Bearer $ADA" -H 'content-type: application/json' \
  -d "{\"code\":\"$TICKET\",\"eventId\":\"$EVENT_ID\"}"
```

Login and check-in are limited per IP address. Past the limit, the answer is `429 RATE_LIMITED` with a `Retry-After` header.
