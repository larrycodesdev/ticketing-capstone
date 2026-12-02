/**
 * The waitlist for a sold-out tier: first in, first out, with timed offers that really hold seats.
 *
 *   join -> waiting --(seats freed, you are first)--> offered --accept--> accepted (a pending booking)
 *                                                        |
 *                                            deadline passes -> expired, and the seats go to the next person
 *
 * Holding seats uses the same atomic reserveSeats as booking, so an offer can never oversell.
 */
import { DomainError, ErrorCode } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { parseQuantity, seatsLeft } from '../domain/rules.js';
import { requireText } from '../domain/validation.js';
import { EventStatus } from './eventService.js';
import { newPendingBooking } from './bookingRecords.js';

export function createWaitlistService({ repo, now = () => new Date(), offerMinutes = 30, holdMinutes = 10 }) {
  async function withPosition(entry) {
    const mine = await repo.listWaitlistByAttendee(entry.attendeeId);
    return mine.find((e) => e.id === entry.id) ?? entry;
  }

  const service = {
    async join(userId, { tierId, quantity = 1 } = {}) {
      requireText(tierId, 'tierId');
      const qty = parseQuantity(quantity);
      const tier = await repo.getTier(tierId);
      if (!tier) throw new DomainError(ErrorCode.NOT_FOUND, `No ticket tier with id ${tierId}`);
      const event = await repo.getEvent(tier.eventId);
      if (event.status !== EventStatus.PUBLISHED) throw new DomainError(ErrorCode.INVALID_STATE, 'This event is not on sale');
      if (seatsLeft(tier) > 0) {
        throw new DomainError('NOT_SOLD_OUT', `${tier.name} still has ${seatsLeft(tier)} seat(s): book them instead`);
      }
      if (await repo.getActiveWaitlistEntry(tier.id, userId)) {
        throw new DomainError(ErrorCode.ALREADY_ON_WAITLIST, `You are already on the waitlist for ${tier.name}`);
      }
      try {
        const entry = await repo.insertWaitlistEntry({ id: newId(), tierId: tier.id, attendeeId: userId, quantity: qty, joinedAt: now().toISOString() });
        return withPosition(entry);
      } catch (error) {
        // Two joins at the same moment: the partial UNIQUE index lets only one in.
        if (/UNIQUE constraint failed/.test(error.message)) {
          throw new DomainError(ErrorCode.ALREADY_ON_WAITLIST, `You are already on the waitlist for ${tier.name}`);
        }
        throw error;
      }
    },

    async listMine(userId) {
      return repo.listWaitlistByAttendee(userId);
    },

    /**
     * Seats have come back to a tier: offer them to the line, in order. Each offer holds its seats
     * (an atomic reserve). Strictly first in, first out: if the person at the front wants more seats
     * than are free, nobody behind them jumps ahead; the seats wait until enough are free.
     * @returns {Promise<object[]>} the offers made
     */
    async offerFreedSeats(tierId) {
      const offers = [];
      for (;;) {
        const next = await repo.nextWaiting(tierId);
        if (!next) break;
        if (!(await repo.reserveSeats(tierId, next.quantity))) break;
        const at = now();
        const offered = await repo.updateWaitlistIfStatus(next.id, 'waiting', {
          status: 'offered', offeredAt: at.toISOString(), offerExpiresAt: new Date(at.getTime() + offerMinutes * 60_000).toISOString(),
        });
        if (offered) offers.push(offered);
        else await repo.releaseSeats(tierId, next.quantity); // they left the line at that moment: give the seats back and try the next
      }
      return offers;
    },

    /** Turn an offer into a pending booking. The seats are already held, so this cannot sell out. */
    async accept(userId, entryId) {
      const entry = await repo.getWaitlistEntry(requireText(entryId, 'entryId'));
      if (!entry) throw new DomainError(ErrorCode.NOT_FOUND, 'No such waitlist entry');
      if (entry.attendeeId !== userId) throw new DomainError(ErrorCode.FORBIDDEN, 'This offer belongs to someone else');
      if (entry.status === 'offered' && new Date(entry.offerExpiresAt) <= now()) {
        await service.expireOffer(entry);
        throw new DomainError('OFFER_EXPIRED', 'This offer has expired and the seats have passed to the next person');
      }
      if (entry.status === 'expired') throw new DomainError('OFFER_EXPIRED', 'This offer has expired and the seats have passed to the next person');
      if (entry.status !== 'offered') throw new DomainError(ErrorCode.INVALID_STATE, entry.status === 'waiting' ? 'You have not been offered seats yet' : `This entry is ${entry.status}`);

      const claimed = await repo.updateWaitlistIfStatus(entry.id, 'offered', { status: 'accepted' });
      if (!claimed) throw new DomainError('OFFER_EXPIRED', 'This offer is no longer available');
      const tier = await repo.getTier(entry.tierId);
      const booking = await repo.insertBooking(await newPendingBooking(repo, { tier, attendeeId: userId, quantity: entry.quantity, now: now(), holdMinutes }));
      await repo.updateWaitlistIfStatus(entry.id, 'accepted', { bookingId: booking.id });
      return booking;
    },

    /** Leave the line. Leaving with an offer in hand passes the held seats on. */
    async leave(userId, entryId) {
      const entry = await repo.getWaitlistEntry(requireText(entryId, 'entryId'));
      if (!entry) throw new DomainError(ErrorCode.NOT_FOUND, 'No such waitlist entry');
      if (entry.attendeeId !== userId) throw new DomainError(ErrorCode.FORBIDDEN, 'This entry belongs to someone else');
      for (const status of ['waiting', 'offered']) {
        const left = await repo.updateWaitlistIfStatus(entry.id, status, { status: 'left' });
        if (left) {
          if (status === 'offered') {
            await repo.releaseSeats(entry.tierId, entry.quantity);
            await service.offerFreedSeats(entry.tierId);
          }
          return left;
        }
      }
      throw new DomainError(ErrorCode.INVALID_STATE, `This entry is ${entry.status}`);
    },

    /** One offer ran out: mark it expired (once), release its seats, offer them to the next person. */
    async expireOffer(entry) {
      const expired = await repo.updateWaitlistIfStatus(entry.id, 'offered', { status: 'expired' });
      if (!expired) return false; // someone else expired or accepted it first
      await repo.releaseSeats(entry.tierId, entry.quantity);
      await service.offerFreedSeats(entry.tierId);
      return true;
    },

    /** For the maintenance job: expire every offer whose deadline has passed. */
    async expireOffers() {
      let count = 0;
      for (const entry of await repo.listExpiredOffers(now().toISOString())) {
        if (await service.expireOffer(entry)) count += 1;
      }
      return count;
    },
  };
  return service;
}
