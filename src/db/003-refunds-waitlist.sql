-- Build 8: refunds, expiry and the waitlist.
ALTER TABLE bookings ADD COLUMN refund_cents INTEGER CHECK (refund_cents IS NULL OR (typeof(refund_cents) = 'integer' AND refund_cents BETWEEN 0 AND total_cents));
ALTER TABLE bookings ADD COLUMN refund_id TEXT;
ALTER TABLE bookings ADD COLUMN refunded_at TEXT;
-- Why a booking was cancelled: 'attendee', 'expired' (unpaid hold ran out).
ALTER TABLE bookings ADD COLUMN cancel_reason TEXT CHECK (cancel_reason IS NULL OR cancel_reason IN ('attendee', 'expired'));
-- The expiry job looks for old pending bookings: index exactly that.
CREATE INDEX bookings_pending_hold ON bookings (hold_expires_at) WHERE status = 'pending';

CREATE TABLE waitlist_entries (
  id                TEXT PRIMARY KEY,
  tier_id           TEXT NOT NULL REFERENCES ticket_tiers(id) ON DELETE CASCADE,
  attendee_id       TEXT NOT NULL REFERENCES users(id),
  quantity          INTEGER NOT NULL CHECK (typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 10),
  -- waiting -> offered -> accepted | expired ; waiting/offered -> left
  status            TEXT NOT NULL CHECK (status IN ('waiting', 'offered', 'accepted', 'expired', 'left')),
  joined_at         TEXT NOT NULL,
  seq               INTEGER NOT NULL,          -- tie-breaker: who joined first in the same millisecond
  offered_at        TEXT,
  offer_expires_at  TEXT,
  booking_id        TEXT REFERENCES bookings(id),
  CHECK (status <> 'offered' OR offer_expires_at IS NOT NULL)   -- an offer always has a deadline
);
-- One active place in line per person per tier. The database enforces it, even for two requests at once.
CREATE UNIQUE INDEX waitlist_one_active_per_person ON waitlist_entries (tier_id, attendee_id) WHERE status IN ('waiting', 'offered');
CREATE INDEX waitlist_line ON waitlist_entries (tier_id, status, seq);
CREATE INDEX waitlist_offer_expiry ON waitlist_entries (offer_expires_at) WHERE status = 'offered';
