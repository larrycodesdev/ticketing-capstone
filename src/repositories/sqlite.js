/**
 * SQLite repository. (Build 4's memory.js had the same methods; it was removed in Build 7.)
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
  refundCents: r.refund_cents ?? null, refundId: r.refund_id ?? null, refundedAt: r.refunded_at ?? null, cancelReason: r.cancel_reason ?? null,
  checkedInAt: r.checked_in_at ?? null, checkedInBy: r.checked_in_by ?? null,
});
const waitlistRow = (r) => r && ({
  id: r.id, tierId: r.tier_id, attendeeId: r.attendee_id, quantity: r.quantity, status: r.status, joinedAt: r.joined_at,
  offeredAt: r.offered_at, offerExpiresAt: r.offer_expires_at, bookingId: r.booking_id,
  ...(r.position !== undefined && { position: r.position }),
  ...(r.event_title !== undefined && { eventId: r.event_id, eventTitle: r.event_title, eventStartsAt: r.event_starts_at, tierName: r.tier_name, priceCents: r.price_cents }),
});

const userRow = (r) => r && ({
  id: r.id, email: r.email, name: r.name, role: r.role, passwordHash: r.password_hash, createdAt: r.created_at,
});
/** A booking with the event and tier names, for "my tickets" and organizer lists. */
const bookingDetailRow = (r) => r && ({
  ...bookingRow(r), eventTitle: r.event_title, eventStartsAt: r.event_starts_at, eventCity: r.event_city,
  eventVenue: r.event_venue, tierName: r.tier_name, attendeeEmail: r.attendee_email,
});

const EVENT_COLUMNS = { status: 'status', title: 'title', city: 'city', venue: 'venue', startsAt: 'starts_at' };
const BOOKING_COLUMNS = {
  status: 'status', paidAt: 'paid_at', cancelledAt: 'cancelled_at', chargeId: 'charge_id',
  refundCents: 'refund_cents', refundId: 'refund_id', refundedAt: 'refunded_at', cancelReason: 'cancel_reason',
  checkedInAt: 'checked_in_at', checkedInBy: 'checked_in_by',
};
const WAITLIST_COLUMNS = { status: 'status', offeredAt: 'offered_at', offerExpiresAt: 'offer_expires_at', bookingId: 'booking_id' };

/** Builds "a = ?, b = ?" from a fixed allow-list of column names, never from user input. */
function setClause(changes, columns) {
  const keys = Object.keys(changes);
  for (const key of keys) if (!Object.hasOwn(columns, key)) throw new Error(`Cannot update column ${key}`);
  return { sql: keys.map((k) => `${columns[k]} = ?`).join(', '), values: keys.map((k) => changes[k]) };
}

export function createSqliteRepository(db) {
  const BOOKING_DETAIL = `SELECT b.*, e.title AS event_title, e.starts_at AS event_starts_at, e.city AS event_city,
      e.venue AS event_venue, t.name AS tier_name, u.email AS attendee_email
    FROM bookings b JOIN events e ON e.id = b.event_id JOIN ticket_tiers t ON t.id = b.tier_id JOIN users u ON u.id = b.attendee_id`;

  const q = {
    insertUser: db.prepare('INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
    getUser: db.prepare('SELECT * FROM users WHERE id = ?'),
    getUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    listEventsByOrganizer: db.prepare('SELECT * FROM events WHERE organizer_id = ? ORDER BY starts_at'),
    listBookingsByAttendee: db.prepare(`${BOOKING_DETAIL} WHERE b.attendee_id = ? ORDER BY b.created_at DESC`),
    listBookingsByEvent: db.prepare(`${BOOKING_DETAIL} WHERE b.event_id = ? ORDER BY b.created_at DESC`),
    getBookingDetail: db.prepare(`${BOOKING_DETAIL} WHERE b.reference = ?`),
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
    listExpiredPending: db.prepare("SELECT * FROM bookings WHERE status = 'pending' AND hold_expires_at <= ? ORDER BY hold_expires_at"),
    insertWaitlist: db.prepare(`INSERT INTO waitlist_entries (id, tier_id, attendee_id, quantity, status, joined_at, seq)
                                VALUES (?, ?, ?, ?, 'waiting', ?, (SELECT COALESCE(MAX(seq), 0) + 1 FROM waitlist_entries))`),
    getWaitlist: db.prepare('SELECT * FROM waitlist_entries WHERE id = ?'),
    activeWaitlist: db.prepare("SELECT * FROM waitlist_entries WHERE tier_id = ? AND attendee_id = ? AND status IN ('waiting', 'offered')"),
    nextWaiting: db.prepare("SELECT * FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting' ORDER BY seq LIMIT 1"),
    countWaiting: db.prepare("SELECT COUNT(*) AS n FROM waitlist_entries WHERE tier_id = ? AND status = 'waiting'"),
    listExpiredOffers: db.prepare("SELECT * FROM waitlist_entries WHERE status = 'offered' AND offer_expires_at <= ? ORDER BY offer_expires_at"),
    listWaitlistByAttendee: db.prepare(`SELECT w.*, t.event_id, t.name AS tier_name, t.price_cents, e.title AS event_title, e.starts_at AS event_starts_at,
        CASE WHEN w.status = 'waiting'
          THEN (SELECT COUNT(*) FROM waitlist_entries a WHERE a.tier_id = w.tier_id AND a.status = 'waiting' AND a.seq <= w.seq)
        END AS position
      FROM waitlist_entries w JOIN ticket_tiers t ON t.id = w.tier_id JOIN events e ON e.id = t.event_id
      WHERE w.attendee_id = ? AND w.status IN ('waiting', 'offered') ORDER BY w.seq`),
    // Check-in in ONE statement: only a paid booking for this event changes, so of two
    // simultaneous scans exactly one sees a changed row.
    checkIn: db.prepare(`UPDATE bookings SET status = 'checked_in', checked_in_at = ?, checked_in_by = ?
                         WHERE reference = ? AND event_id = ? AND status = 'paid'`),
    assignStaff: db.prepare('INSERT OR IGNORE INTO event_staff (event_id, staff_id, assigned_at) VALUES (?, ?, ?)'),
    unassignStaff: db.prepare('DELETE FROM event_staff WHERE event_id = ? AND staff_id = ?'),
    isStaffAssigned: db.prepare('SELECT 1 AS yes FROM event_staff WHERE event_id = ? AND staff_id = ?'),
    listStaffForEvent: db.prepare(`SELECT u.id, u.email, u.name, s.assigned_at FROM event_staff s JOIN users u ON u.id = s.staff_id
                                   WHERE s.event_id = ? ORDER BY s.assigned_at`),
    listEventsForStaff: db.prepare(`SELECT e.* FROM event_staff s JOIN events e ON e.id = s.event_id
                                    WHERE s.staff_id = ? ORDER BY e.starts_at`),
    countBookingsByTier: db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(quantity), 0) AS seats FROM bookings WHERE tier_id = ? AND status IN ('pending', 'paid', 'checked_in')"),
  };

  return {
    db,

    // Users
    async insertUser(u) {
      q.insertUser.run(u.id, u.email, u.name ?? null, u.role, u.passwordHash, u.createdAt);
      return userRow(q.getUser.get(u.id));
    },
    async getUser(id) {
      return userRow(q.getUser.get(id)) ?? null;
    },
    async getUserByEmail(email) {
      return userRow(q.getUserByEmail.get(email)) ?? null;
    },

    async insertEvent(e) {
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
    async listEventsByOrganizer(organizerId) {
      return q.listEventsByOrganizer.all(organizerId).map(eventRow);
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
      q.insertBooking.run(b.id, b.reference, b.eventId, b.tierId, b.attendeeId, b.quantity, b.unitPriceCents,
        b.totalCents, b.status, b.createdAt, b.holdExpiresAt, b.paidAt, b.cancelledAt, b.chargeId);
      return bookingRow(q.getBooking.get(b.id));
    },
    async getBookingByReference(reference) {
      return bookingRow(q.getBookingByReference.get(reference)) ?? null;
    },
    async getBookingDetail(reference) {
      return bookingDetailRow(q.getBookingDetail.get(reference)) ?? null;
    },
    async listBookingsByAttendee(attendeeId) {
      return q.listBookingsByAttendee.all(attendeeId).map(bookingDetailRow);
    },
    async listBookingsByEvent(eventId) {
      return q.listBookingsByEvent.all(eventId).map(bookingDetailRow);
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

    /** Pending bookings whose hold ran out at or before `nowIso`. */
    async listExpiredPendingBookings(nowIso) {
      return q.listExpiredPending.all(nowIso).map(bookingRow);
    },

    // Waitlist
    async insertWaitlistEntry(w) {
      q.insertWaitlist.run(w.id, w.tierId, w.attendeeId, w.quantity, w.joinedAt);
      return waitlistRow(q.getWaitlist.get(w.id));
    },
    async getWaitlistEntry(id) {
      return waitlistRow(q.getWaitlist.get(id)) ?? null;
    },
    async getActiveWaitlistEntry(tierId, attendeeId) {
      return waitlistRow(q.activeWaitlist.get(tierId, attendeeId)) ?? null;
    },
    /** The person who has waited longest for this tier, or null. */
    async nextWaiting(tierId) {
      return waitlistRow(q.nextWaiting.get(tierId)) ?? null;
    },
    async countWaiting(tierId) {
      return q.countWaiting.get(tierId).n;
    },
    /** Compare-and-set, like updateBookingIfStatus. */
    async updateWaitlistIfStatus(id, expectedStatus, changes) {
      const { sql, values } = setClause(changes, WAITLIST_COLUMNS);
      const { changes: n } = db.prepare(`UPDATE waitlist_entries SET ${sql} WHERE id = ? AND status = ?`).run(...values, id, expectedStatus);
      return n === 1 ? waitlistRow(q.getWaitlist.get(id)) : null;
    },
    async listExpiredOffers(nowIso) {
      return q.listExpiredOffers.all(nowIso).map(waitlistRow);
    },
    async listWaitlistByAttendee(attendeeId) {
      return q.listWaitlistByAttendee.all(attendeeId).map(waitlistRow);
    },

    // Check-in (Build 9)
    /** Returns the checked-in booking, or null if it was not a paid booking for this event (or someone was first). */
    async checkInBooking({ reference, eventId, staffId, at }) {
      const { changes } = q.checkIn.run(at, staffId, reference, eventId);
      return changes === 1 ? bookingRow(q.getBookingByReference.get(reference)) : null;
    },
    async assignStaff(eventId, staffId, at) {
      return q.assignStaff.run(eventId, staffId, at).changes === 1;
    },
    async unassignStaff(eventId, staffId) {
      return q.unassignStaff.run(eventId, staffId).changes === 1;
    },
    async isStaffAssigned(eventId, staffId) {
      return Boolean(q.isStaffAssigned.get(eventId, staffId));
    },
    async listStaffForEvent(eventId) {
      return q.listStaffForEvent.all(eventId).map((r) => ({ id: r.id, email: r.email, name: r.name, assignedAt: r.assigned_at }));
    },
    async listEventsForStaff(staffId) {
      return q.listEventsForStaff.all(staffId).map(eventRow);
    },

    /** For demos and tests: how many live bookings and seats a tier really has. */
    async countBookingsForTier(tierId) {
      const { n, seats } = q.countBookingsByTier.get(tierId);
      return { bookings: n, seats };
    },
  };
}
