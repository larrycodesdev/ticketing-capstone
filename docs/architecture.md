# Architecture

## Layers

```mermaid
flowchart TD
  Browser["Browser: public/ (HTML, CSS, JS)"] -->|HTTP + JSON| Routes
  Routes["Routes: src/http/ (router, app, routes)"] --> Services
  Services["Services: src/services/ (business rules for the API)"] --> Domain
  Services --> Repos
  Services --> Lib
  Domain["Domain rules: src/domain/ (pure functions, no I/O)"]
  Repos["Repositories: src/repositories/ (data access only)"] --> DB[("Database: SQLite from Build 5")]
  Lib["Outside services: src/lib/ (mock payment gateway, tokens)"]
```

Calls only go down the diagram: nothing calls upwards, and a layer never skips to the database.

- **Routes** turn an HTTP request into a service call and the result into a response (status code, JSON, the error shape). They may read headers, params and the body. They may not hold business rules or touch the database.
- **Services** apply the business rules for one use case, such as booking or paying. They may call domain rules, repositories and outside services. They may not know about HTTP (no status codes, no request objects).
- **Domain rules** are pure: validation, the booking state machine, search and sorting, and later the refund policy. They may not do any input or output, so they are the easiest code to test.
- **Repositories** read and write data and nothing else. They may not decide whether something is allowed. Services receive a repository as an argument (dependency injection), so tests can pass a different one.
- **Outside services** wrap things we do not control, such as a payment provider. They may not contain booking rules.

Every error is a `DomainError` with a `code`. `src/http/app.js` maps each code to an HTTP status in one table, and the client always gets `{"error":{"code","message"}}`. An unexpected error is logged on the server and answered with a plain 500 and no detail.

## Data model

```mermaid
erDiagram
  USERS ||--o{ EVENTS : organizes
  USERS ||--o{ BOOKINGS : makes
  EVENTS ||--|{ TICKET_TIERS : has
  TICKET_TIERS ||--o{ BOOKINGS : "is booked in"
  TICKET_TIERS ||--o{ WAITLIST_ENTRIES : "has a line of"
  USERS ||--o{ WAITLIST_ENTRIES : joins

  USERS {
    text id PK
    text email UK
    text password_hash
    text role "attendee | organizer | staff"
  }
  EVENTS {
    text id PK
    text organizer_id FK
    text title
    text city
    text venue
    text starts_at "UTC ISO string"
    text status "draft | published"
  }
  TICKET_TIERS {
    text id PK
    text event_id FK
    text name
    int price_cents "whole cents, >= 0"
    int capacity "> 0"
    int sold "0 <= sold <= capacity"
  }
  BOOKINGS {
    text id PK
    text reference UK "e.g. K7QX-M3TD"
    text tier_id FK
    text attendee_id FK
    int quantity "1 to 10"
    int total_cents
    text status "see the life cycle below"
  }
  WAITLIST_ENTRIES {
    text id PK
    text tier_id FK
    text attendee_id FK
    text joined_at
  }
```

Money is always a whole number of kobo (cents). Times are stored as UTC ISO strings.

## Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending: book (seats taken)
  pending --> paid: pay
  pending --> cancelled: cancel, or the hold expires (seats released)
  paid --> checked_in: staff scan the QR code
  paid --> refunded: cancel with a refund (seats released)
  paid --> cancelled: cancel with no refund (seats released)
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```

The table lives in `src/domain/bookingStateMachine.js`. `cancelled`, `refunded` and `checked_in` are final: nothing leaves them. Any move not in the table, such as paying a cancelled booking, throws `INVALID_TRANSITION`.
