/**
 * Fake data for Build 6, shaped exactly like the real API (docs/api-examples.md).
 * Money is whole kobo. Build 7 deletes this file and api.js talks to the server.
 */
export const MOCK_EVENTS = [
  {
    id: 'evt-lagos-tech', organizerId: 'org-1', title: 'Lagos Tech Meetup', city: 'Lagos', venue: 'Landmark Centre',
    startsAt: '2027-01-16T16:00:00.000Z', status: 'published', createdAt: '2026-11-01T09:00:00.000Z',
    tiers: [
      { id: 'tier-lt-general', eventId: 'evt-lagos-tech', name: 'General', priceCents: 500_000, capacity: 200, sold: 154 },
      { id: 'tier-lt-vip', eventId: 'evt-lagos-tech', name: 'VIP', priceCents: 1_500_000, capacity: 20, sold: 20 },
    ],
  },
  {
    id: 'evt-abuja-jazz', organizerId: 'org-2', title: 'Abuja Jazz Night', city: 'Abuja', venue: 'Jabi Lake Mall',
    startsAt: '2027-01-23T18:30:00.000Z', status: 'published', createdAt: '2026-11-02T09:00:00.000Z',
    tiers: [{ id: 'tier-aj-standard', eventId: 'evt-abuja-jazz', name: 'Standard', priceCents: 250_000, capacity: 120, sold: 117 }],
  },
  {
    id: 'evt-lagos-comedy', organizerId: 'org-1', title: 'Lagos Comedy Live', city: 'Lagos', venue: 'Eko Hotel',
    startsAt: '2027-02-06T18:00:00.000Z', status: 'published', createdAt: '2026-11-03T09:00:00.000Z',
    tiers: [
      { id: 'tier-lc-regular', eventId: 'evt-lagos-comedy', name: 'Regular', priceCents: 300_000, capacity: 500, sold: 210 },
      { id: 'tier-lc-table', eventId: 'evt-lagos-comedy', name: 'Table for 4', priceCents: 4_000_000, capacity: 10, sold: 9 },
    ],
  },
  {
    id: 'evt-ibadan-books', organizerId: 'org-3', title: 'Ibadan Book Fair', city: 'Ibadan', venue: 'University of Ibadan',
    startsAt: '2027-02-13T09:00:00.000Z', status: 'published', createdAt: '2026-11-04T09:00:00.000Z',
    tiers: [{ id: 'tier-ib-day', eventId: 'evt-ibadan-books', name: 'Day pass', priceCents: 0, capacity: 1000, sold: 312 }],
  },
  {
    id: 'evt-ph-food', organizerId: 'org-2', title: 'Port Harcourt Food Festival', city: 'Port Harcourt', venue: 'Pleasure Park',
    startsAt: '2027-03-06T11:00:00.000Z', status: 'published', createdAt: '2026-11-05T09:00:00.000Z',
    tiers: [{ id: 'tier-ph-entry', eventId: 'evt-ph-food', name: 'Entry', priceCents: 200_000, capacity: 300, sold: 300 }],
  },
];

export const MOCK_HOLD_MINUTES = 10;
