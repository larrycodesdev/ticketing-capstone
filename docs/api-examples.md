# API examples (curl)

Start the server with `npm start`, then run these in order in another terminal. Each step saves the id the next one needs.
Until Build 7, you say who you are with an `x-user-id` header.

Every error has the same shape:

```json
{ "error": { "code": "SOLD_OUT", "message": "General is sold out" } }
```

| Code | Status |
|---|---|
| `VALIDATION`, `BAD_JSON` | 400 |
| `UNAUTHENTICATED` | 401 |
| `PAYMENT_DECLINED` | 402 |
| `FORBIDDEN` | 403 |
| `NOT_FOUND` | 404 |
| `SOLD_OUT`, `INVALID_STATE`, `INVALID_TRANSITION`, `ALREADY_CANCELLED` | 409 |

## 1. Create an event (organizer)

```bash
BASE=http://localhost:3000
EVENT_ID=$(curl -s -X POST $BASE/api/events \
  -H 'x-user-id: organizer-1' -H 'content-type: application/json' \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Landmark Centre","startsAt":"2026-12-12T17:00:00+01:00"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
echo $EVENT_ID
```

`201 Created` with the event as a `draft`.

## 2. Add a ticket tier

Prices are whole kobo: `500000` is ₦5,000.

```bash
TIER_ID=$(curl -s -X POST $BASE/api/events/$EVENT_ID/tiers \
  -H 'x-user-id: organizer-1' -H 'content-type: application/json' \
  -d '{"name":"General","priceCents":500000,"capacity":3}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
echo $TIER_ID
```

## 3. Publish it

```bash
curl -s -X POST $BASE/api/events/$EVENT_ID/publish -H 'x-user-id: organizer-1'
```

To hide it again: `POST /api/events/$EVENT_ID/unpublish`.

## 4. Search published events (anyone)

```bash
curl -s "$BASE/api/events?q=tech&city=lagos&maxPriceCents=600000&sort=price"
curl -s "$BASE/api/events?from=2026-12-01&to=2026-12-31&onlyAvailable=true&sort=date"
curl -s $BASE/api/events/$EVENT_ID
```

Query parameters, all optional: `q` (title or venue), `city`, `from`, `to` (dates, inclusive), `maxPriceCents`, `onlyAvailable=true`, `sort` = `date` (default), `price` or `availability`.

## 5. Book tickets (attendee)

```bash
REF=$(curl -s -X POST $BASE/api/bookings \
  -H 'x-user-id: ada' -H 'content-type: application/json' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":2}" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).reference')
echo $REF
curl -s $BASE/api/bookings/$REF -H 'x-user-id: ada'
```

`201 Created` with a `pending` booking, its `reference` and `holdExpiresAt`. Asking for more seats than are left gives `409 SOLD_OUT`.

## 6. Pay (mock payment)

The server never sees a card number. The browser swaps the card for a token first, like a real payment provider:
`tok_ok` is approved and `tok_declined` is declined.

```bash
# Declined: 402 PAYMENT_DECLINED, and the booking stays pending
curl -s -X POST $BASE/api/bookings/$REF/pay \
  -H 'x-user-id: ada' -H 'content-type: application/json' -d '{"paymentToken":"tok_declined"}'

# Approved: 200, status "paid"
curl -s -X POST $BASE/api/bookings/$REF/pay \
  -H 'x-user-id: ada' -H 'content-type: application/json' -d '{"paymentToken":"tok_ok"}'

# Paying again: 409 INVALID_TRANSITION, and the card is not charged twice
curl -s -X POST $BASE/api/bookings/$REF/pay \
  -H 'x-user-id: ada' -H 'content-type: application/json' -d '{"paymentToken":"tok_ok"}'
```

## 7. Cancel an unpaid booking

```bash
REF2=$(curl -s -X POST $BASE/api/bookings \
  -H 'x-user-id: bayo' -H 'content-type: application/json' \
  -d "{\"tierId\":\"$TIER_ID\",\"quantity\":1}" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).reference')
curl -s -X POST $BASE/api/bookings/$REF2/cancel -H 'x-user-id: bayo'
```

The seats go back on sale. Cancelling again gives `409 ALREADY_CANCELLED`. Paid bookings cannot be cancelled until refunds arrive in Build 8.
