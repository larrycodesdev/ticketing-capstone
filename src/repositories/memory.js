/**
 * In-memory repository (Build 4). Data access only: no rules.
 * Every method is async, like a real database, and returns copies so callers
 * cannot change stored records without going through the repository.
 */
const clone = (value) => (value === undefined || value === null ? null : structuredClone(value));

export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map(); // id -> booking
  const bookingIdByReference = new Map();

  return {
    // Events
    async insertEvent(event) {
      events.set(event.id, clone(event));
      return clone(event);
    },
    async getEvent(id) {
      return clone(events.get(id));
    },
    async updateEvent(id, changes) {
      const event = events.get(id);
      if (!event) return null;
      Object.assign(event, changes);
      return clone(event);
    },
    async listEvents({ status } = {}) {
      return [...events.values()].filter((e) => status === undefined || e.status === status).map(clone);
    },

    // Ticket tiers
    async insertTier(tier) {
      tiers.set(tier.id, clone(tier));
      return clone(tier);
    },
    async getTier(id) {
      return clone(tiers.get(id));
    },
    async listTiersByEvent(eventId) {
      return [...tiers.values()].filter((t) => t.eventId === eventId).map(clone);
    },
    /** Build 4: plain write of the new sold count. No locking (see Build 5). */
    async setTierSold(id, sold) {
      const tier = tiers.get(id);
      if (!tier) return null;
      tier.sold = sold;
      return clone(tier);
    },

    // Bookings
    async insertBooking(booking) {
      if (bookingIdByReference.has(booking.reference)) throw new Error(`Duplicate reference ${booking.reference}`);
      bookings.set(booking.id, clone(booking));
      bookingIdByReference.set(booking.reference, booking.id);
      return clone(booking);
    },
    async getBookingByReference(reference) {
      return clone(bookings.get(bookingIdByReference.get(reference)));
    },
    async updateBooking(id, changes) {
      const booking = bookings.get(id);
      if (!booking) return null;
      Object.assign(booking, changes);
      return clone(booking);
    },
  };
}
