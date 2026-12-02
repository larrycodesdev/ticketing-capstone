/**
 * SQLite repository: the same methods as memory.js, so the services do not change.
 * Data access only. Every query uses ? placeholders: values are never joined into SQL.
 */
const eventRow = (r) => r && ({
  id: r.id, organizerId: r.organizer_id, title: r.title, city: r.city, venue: r.venue,
  startsAt: r.starts_at, status: r.status, createdAt: r.created_at,
});
const tierRow = (r) => r && ({
  id: r.id, eventId: r.event_id, name: r.name, priceCents: r.price_cents, capacity: r.capacity, sold: r.sold,
});
const bookingRow = (r) => r && ({
  id: r.id, reference: r.reference, eventId: r.event_id, tierId: r.tier_id, attendeeId: r.attendee_id,
  quantity: r.quantity, unitPriceCents: r.unit_price_cents, totalCents: r.total_cents, status: r.status,
  createdAt: r.created_at, holdExpiresAt: r.hold_expires_at, paidAt: r.paid_at, cancelledAt: r.cancelled_at, chargeId: r.charge_id,
});

const EVENT_COLUMNS = { status: 'status', title: 'title', city: 'city', venue: 'venue', startsAt: 'starts_at' };
const BOOKING_COLUMNS = { status: 'status', paidAt: 'paid_at', cancelledAt: 'cancelled_at', chargeId: 'charge_id' };

/** Builds "a = ?, b = ?" from a fixed allow-list of column names, never from user input. */
function setClause(changes, columns) {
  const keys = Object.keys(changes);
  for (const key of keys) if (!Object.hasOwn(columns, key)) throw new Error(`Cannot update column ${key}`);
  return { sql: keys.map((k) => `${columns[k]} = ?`).join(', '), values: keys.map((k) => changes[k]) };
}

export function createSqliteRepository(db) {
  const q = {
    ensureUser: db.prepare('INSERT OR IGNORE INTO users (id, created_at) VALUES (?, ?)'),
    insertEvent: db.prepare(`INSERT INTO events (id, organizer_id, title, city, venue, starts_at, status, created_at)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`),
    getEvent: db.prepare('SELECT * FROM events WHERE id = ?'),
    listEvents: db.prepare('SELECT * FROM events ORDER BY starts_at'),
    listEventsByStatus: db.prepare('SELECT * FROM events WHERE status = ? ORDER BY starts_at'),
    insertTier: db.prepare('INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold) VALUES (?, ?, ?, ?, ?, ?)'),
    getTier: db.prepare('SELECT * FROM ticket_tiers WHERE id = ?'),
    listTiersByEvent: db.prepare('SELECT * FROM ticket_tiers WHERE event_id = ? ORDER BY rowid'),
    setTierSold: db.prepare('UPDATE ticket_tiers SET sold = ? WHERE id = ?'),
    // The overselling fix: check and take the seats in ONE statement. SQLite runs it
    // as a single step, so no other request can change `sold` between the check and the write.
    reserveSeats: db.prepare('UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity'),
    releaseSeats: db.prepare('UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold - ? >= 0'),
    insertBooking: db.prepare(`INSERT INTO bookings (id, reference, event_id, tier_id, attendee_id, quantity, unit_price_cents,
                               total_cents, status, created_at, hold_expires_at, paid_at, cancelled_at, charge_id)
                               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    getBookingByReference: db.prepare('SELECT * FROM bookings WHERE reference = ?'),
    getBooking: db.prepare('SELECT * FROM bookings WHERE id = ?'),
    countBookingsByTier: db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(quantity), 0) AS seats FROM bookings WHERE tier_id = ? AND status <> 'cancelled'"),
  };

  /** Until Build 7 there is no signup, so make a bare user row the first time an id is seen. */
  const ensureUser = (id) => q.ensureUser.run(id, new Date().toISOString());

  return {
    db,

    async insertEvent(e) {
      ensureUser(e.organizerId);
      q.insertEvent.run(e.id, e.organizerId, e.title, e.city, e.venue, e.startsAt, e.status, e.createdAt);
      return eventRow(q.getEvent.get(e.id));
    },
    async getEvent(id) {
      return eventRow(q.getEvent.get(id)) ?? null;
    },
    async updateEvent(id, changes) {
      const { sql, values } = setClause(changes, EVENT_COLUMNS);
      db.prepare(`UPDATE events SET ${sql} WHERE id = ?`).run(...values, id);
      return eventRow(q.getEvent.get(id)) ?? null;
    },
    async listEvents({ status } = {}) {
      return (status === undefined ? q.listEvents.all() : q.listEventsByStatus.all(status)).map(eventRow);
    },

    async insertTier(t) {
      q.insertTier.run(t.id, t.eventId, t.name, t.priceCents, t.capacity, t.sold);
      return tierRow(q.getTier.get(t.id));
    },
    async getTier(id) {
      return tierRow(q.getTier.get(id)) ?? null;
    },
    async listTiersByEvent(eventId) {
      return q.listTiersByEvent.all(eventId).map(tierRow);
    },
    /** Only for demos and seeding. Services use reserveSeats/releaseSeats. */
    async setTierSold(id, sold) {
      q.setTierSold.run(sold, id);
      return tierRow(q.getTier.get(id)) ?? null;
    },
    /** Atomically take `quantity` seats. Returns true if we got them, false if there were not enough. */
    async reserveSeats(tierId, quantity) {
      return q.reserveSeats.run(quantity, tierId, quantity).changes === 1;
    },
    /** Atomically give `quantity` seats back. Returns false (and changes nothing) if that would go below 0. */
    async releaseSeats(tierId, quantity) {
      return q.releaseSeats.run(quantity, tierId, quantity).changes === 1;
    },

    async insertBooking(b) {
      ensureUser(b.attendeeId);
      q.insertBooking.run(b.id, b.reference, b.eventId, b.tierId, b.attendeeId, b.quantity, b.unitPriceCents,
        b.totalCents, b.status, b.createdAt, b.holdExpiresAt, b.paidAt, b.cancelledAt, b.chargeId);
      return bookingRow(q.getBooking.get(b.id));
    },
    async getBookingByReference(reference) {
      return bookingRow(q.getBookingByReference.get(reference)) ?? null;
    },
    async updateBooking(id, changes) {
      const { sql, values } = setClause(changes, BOOKING_COLUMNS);
      db.prepare(`UPDATE bookings SET ${sql} WHERE id = ?`).run(...values, id);
      return bookingRow(q.getBooking.get(id)) ?? null;
    },
    /**
     * Compare-and-set: apply `changes` only if the booking is still in `expectedStatus`.
     * Returns the updated booking, or null if someone else changed it first.
     */
    async updateBookingIfStatus(id, expectedStatus, changes) {
      const { sql, values } = setClause(changes, BOOKING_COLUMNS);
      const { changes: n } = db.prepare(`UPDATE bookings SET ${sql} WHERE id = ? AND status = ?`).run(...values, id, expectedStatus);
      return n === 1 ? bookingRow(q.getBooking.get(id)) : null;
    },

    /** For demos and tests: how many live bookings and seats a tier really has. */
    async countBookingsForTier(tierId) {
      const { n, seats } = q.countBookingsByTier.get(tierId);
      return { bookings: n, seats };
    },
  };
}
