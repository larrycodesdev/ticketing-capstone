/**
 * Event use cases for the API: create, add tiers, publish, view and search.
 * Rules come from src/domain/; data comes from the repository passed in.
 */
import { DomainError, ErrorCode } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { parseEventInput, parseTierInput, seatsLeft } from '../domain/rules.js';
import { requireText, optionalText, requireIsoDate } from '../domain/validation.js';
import { searchEvents, toEventSummary } from '../domain/eventSearch.js';

export const EventStatus = Object.freeze({ DRAFT: 'draft', PUBLISHED: 'published' });

export function createEventService({ repo, now = () => new Date() }) {
  const notFound = (id) => new DomainError(ErrorCode.NOT_FOUND, `No event with id ${id}`);

  async function loadOwnedEvent(organizerId, eventId) {
    const event = await repo.getEvent(eventId);
    if (!event) throw notFound(eventId);
    if (event.organizerId !== organizerId) {
      throw new DomainError(ErrorCode.FORBIDDEN, 'Only the organizer of this event can change it');
    }
    return event;
  }

  const tierView = (tier) => ({ ...tier, seatsLeft: seatsLeft(tier) });
  const eventView = (event, tiers) => ({ ...event, tiers: tiers.map(tierView) });

  return {
    async createEvent(organizerId, input) {
      const event = {
        id: newId(),
        organizerId,
        ...parseEventInput(input),
        status: EventStatus.DRAFT,
        createdAt: now().toISOString(),
      };
      return eventView(await repo.insertEvent(event), []);
    },

    async addTier(organizerId, eventId, input) {
      const event = await loadOwnedEvent(organizerId, eventId);
      const tier = { id: newId(), eventId: event.id, ...parseTierInput(input), sold: 0 };
      return tierView(await repo.insertTier(tier));
    },

    /** Edit title, city, venue or date. Only the fields sent are changed. */
    async updateEvent(organizerId, eventId, input = {}) {
      const event = await loadOwnedEvent(organizerId, eventId);
      const changes = {};
      if (input.title !== undefined) changes.title = requireText(input.title, 'title');
      if (input.city !== undefined) changes.city = requireText(input.city, 'city', { maxLength: 100 });
      if (input.venue !== undefined) changes.venue = optionalText(input.venue, 'venue');
      if (input.startsAt !== undefined) changes.startsAt = requireIsoDate(input.startsAt, 'startsAt');
      if (Object.keys(changes).length === 0) {
        throw new DomainError(ErrorCode.VALIDATION, 'Send at least one of title, city, venue, startsAt');
      }
      return eventView(await repo.updateEvent(event.id, changes), await repo.listTiersByEvent(event.id));
    },

    /** An organizer's own events, drafts included, with their tiers. */
    async listMine(organizerId) {
      const events = await repo.listEventsByOrganizer(organizerId);
      return Promise.all(events.map(async (e) => eventView(e, await repo.listTiersByEvent(e.id))));
    },

    /** Bookings for one of the organizer's own events. Another organizer's event is FORBIDDEN. */
    async listBookings(organizerId, eventId) {
      const event = await loadOwnedEvent(organizerId, eventId);
      return repo.listBookingsByEvent(event.id);
    },

    async publish(organizerId, eventId) {
      const event = await loadOwnedEvent(organizerId, eventId);
      const tiers = await repo.listTiersByEvent(event.id);
      if (tiers.length === 0) throw new DomainError(ErrorCode.INVALID_STATE, 'Add at least one ticket tier before publishing');
      return eventView(await repo.updateEvent(event.id, { status: EventStatus.PUBLISHED }), tiers);
    },

    async unpublish(organizerId, eventId) {
      const event = await loadOwnedEvent(organizerId, eventId);
      const tiers = await repo.listTiersByEvent(event.id);
      return eventView(await repo.updateEvent(event.id, { status: EventStatus.DRAFT }), tiers);
    },

    /** Anyone can see a published event; a draft only its organizer (others get NOT_FOUND, not a hint it exists). */
    async getEvent(eventId, viewerId) {
      const event = await repo.getEvent(eventId);
      if (!event || (event.status !== EventStatus.PUBLISHED && event.organizerId !== viewerId)) throw notFound(eventId);
      return eventView(event, await repo.listTiersByEvent(event.id));
    },

    /** Public search over published events only. */
    async search(criteria, sortBy) {
      const events = await repo.listEvents({ status: EventStatus.PUBLISHED });
      const summaries = await Promise.all(events.map(async (e) => toEventSummary(e, await repo.listTiersByEvent(e.id))));
      return searchEvents(summaries, criteria, sortBy);
    },
  };
}
