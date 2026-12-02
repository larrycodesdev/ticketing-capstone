-- Build 5: the first schema. Every rule the database can hold, it holds:
-- the application checks too, but the database is the last line of defence.

CREATE TABLE users (
  id          TEXT PRIMARY KEY,
  email       TEXT UNIQUE,            -- filled in from Build 7 (login)
  role        TEXT CHECK (role IS NULL OR role IN ('attendee', 'organizer', 'staff')),
  created_at  TEXT NOT NULL
);

CREATE TABLE events (
  id            TEXT PRIMARY KEY,
  organizer_id  TEXT NOT NULL REFERENCES users(id),
  title         TEXT NOT NULL CHECK (length(trim(title)) > 0),
  city          TEXT NOT NULL CHECK (length(trim(city)) > 0),
  venue         TEXT,
  starts_at     TEXT NOT NULL,          -- UTC ISO string
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_at    TEXT NOT NULL
);
CREATE INDEX events_status ON events (status);

CREATE TABLE ticket_tiers (
  id           TEXT PRIMARY KEY,
  event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name         TEXT NOT NULL CHECK (length(trim(name)) > 0),
  price_cents  INTEGER NOT NULL CHECK (typeof(price_cents) = 'integer' AND price_cents >= 0),
  capacity     INTEGER NOT NULL CHECK (typeof(capacity) = 'integer' AND capacity > 0),
  sold         INTEGER NOT NULL DEFAULT 0,
  CHECK (sold >= 0 AND sold <= capacity)
);
CREATE INDEX ticket_tiers_event ON ticket_tiers (event_id);

CREATE TABLE bookings (
  id                TEXT PRIMARY KEY,
  reference         TEXT NOT NULL UNIQUE,
  event_id          TEXT NOT NULL REFERENCES events(id),
  tier_id           TEXT NOT NULL REFERENCES ticket_tiers(id),
  attendee_id       TEXT NOT NULL REFERENCES users(id),
  quantity          INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10),
  unit_price_cents  INTEGER NOT NULL CHECK (typeof(unit_price_cents) = 'integer' AND unit_price_cents >= 0),
  total_cents       INTEGER NOT NULL CHECK (typeof(total_cents) = 'integer' AND total_cents = unit_price_cents * quantity),
  status            TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled', 'refunded', 'checked_in')),
  created_at        TEXT NOT NULL,
  hold_expires_at   TEXT NOT NULL,
  paid_at           TEXT,
  cancelled_at      TEXT,
  charge_id         TEXT UNIQUE
);
CREATE INDEX bookings_attendee ON bookings (attendee_id);
CREATE INDEX bookings_tier ON bookings (tier_id);
