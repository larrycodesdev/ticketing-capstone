// Build 9: S14 (scan at the door) and S15 (forged and repeated scans rejected).
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { signTicket, verifyTicket } from '../src/lib/ticketToken.js';
import { addUser } from './helpers.js';
import { world, code } from './build8Helpers.js';

const SECRET = 'ticket-secret-that-is-at-least-32-chars';

describe('ticket codes (HMAC-SHA256)', () => {
  const issuedAt = '2027-01-01T12:00:00.000Z';
  const good = signTicket({ reference: 'ABCD-EFGH', issuedAt }, SECRET);

  test('a code verifies and gives back the reference and time', () => {
    assert.deepEqual(verifyTicket(good, SECRET), { reference: 'ABCD-EFGH', issuedAt: new Date(issuedAt) });
  });

  test('the same booking always gets the same code', () => {
    assert.equal(signTicket({ reference: 'ABCD-EFGH', issuedAt }, SECRET), good);
  });

  test('the code holds only the reference and a time: no name, no email', () => {
    assert.match(good, /^T1\.ABCD-EFGH\.\d+\.[A-Za-z0-9_-]{43}$/);
  });

  test('an edited reference, time or signature is rejected', () => {
    const [v, , iat, sig] = good.split('.');
    assert.equal(verifyTicket(`${v}.ABCD-EFGJ.${iat}.${sig}`, SECRET), null);
    assert.equal(verifyTicket(`${v}.ABCD-EFGH.${Number(iat) + 1}.${sig}`, SECRET), null);
    const flipped = sig.slice(0, -1) + (sig.endsWith('A') ? 'B' : 'A');
    assert.equal(verifyTicket(`${v}.ABCD-EFGH.${iat}.${flipped}`, SECRET), null);
  });

  test('a code signed with another secret (made up) is rejected', () => {
    const forged = signTicket({ reference: 'ABCD-EFGH', issuedAt }, 'someone-elses-secret-of-32-characters!!');
    assert.equal(verifyTicket(forged, SECRET), null);
  });

  test('junk is rejected without throwing', () => {
    for (const junk of ['', 'hello', null, 42, 'T1.ABCD-EFGH.1.x', `${good}.extra`, 'x'.repeat(5000)]) {
      assert.equal(verifyTicket(junk, SECRET), null, String(junk).slice(0, 20));
    }
  });

  test('a short secret is refused', () => {
    assert.throws(() => signTicket({ reference: 'ABCD-EFGH', issuedAt }, 'short'), /32 characters/);
  });
});

describe('check-in service', () => {
  let w;
  let checkin;
  beforeEach(async () => {
    w = await world({ capacity: 5 });
    checkin = w.app.checkinService;
    await addUser(w.repo, 'sam', 'staff');
    await addUser(w.repo, 'tobi', 'staff');
    await checkin.assignStaff('org', w.event.id, { email: 'sam@test.local' });
    await checkin.assignStaff('org', w.event.id, { email: 'tobi@test.local' });
  });

  test('S14: a paid booking is checked in and the time is recorded', async () => {
    const booking = await w.paidBooking('ada', 2);
    w.clock.advance({ minutes: 1 });
    const result = await checkin.checkIn('sam', { code: booking.ticketCode, eventId: w.event.id });
    assert.equal(result.admitted, true);
    assert.equal(result.ticket.quantity, 2);
    assert.equal(result.ticket.checkedInAt, w.clock.now().toISOString());
    const saved = await w.repo.getBookingByReference(booking.reference);
    assert.equal(saved.status, 'checked_in');
    assert.equal(saved.checkedInBy, 'sam');
  });

  test('S15: a second scan is a duplicate and shows when it was first used', async () => {
    const booking = await w.paidBooking('ada');
    const first = await checkin.checkIn('sam', { code: booking.ticketCode, eventId: w.event.id });
    w.clock.advance({ minutes: 5 });
    await assert.rejects(checkin.checkIn('tobi', { code: booking.ticketCode, eventId: w.event.id }), (error) => {
      assert.equal(error.code, 'ALREADY_CHECKED_IN');
      assert.equal(error.details.checkedInAt, first.ticket.checkedInAt);
      return true;
    });
  });

  test('S15: two staff scanning the same code at the same moment: exactly one is admitted', async () => {
    const booking = await w.paidBooking('ada');
    const scans = await Promise.allSettled(Array.from({ length: 10 }, (_, i) =>
      checkin.checkIn(i % 2 ? 'sam' : 'tobi', { code: booking.ticketCode, eventId: w.event.id })));
    assert.equal(scans.filter((s) => s.status === 'fulfilled').length, 1);
    assert.deepEqual([...new Set(scans.filter((s) => s.status === 'rejected').map((s) => s.reason.code))], ['ALREADY_CHECKED_IN']);
  });

  test('S15: an edited code is INVALID_TICKET', async () => {
    const booking = await w.paidBooking('ada');
    const [v, ref, iat, sig] = booking.ticketCode.split('.');
    const other = await w.paidBooking('bayo');
    const swapped = `${v}.${other.reference}.${iat}.${sig}`;
    await assert.rejects(checkin.checkIn('sam', { code: swapped, eventId: w.event.id }), code('INVALID_TICKET'));
    await assert.rejects(checkin.checkIn('sam', { code: `${v}.${ref}.${iat}.${'A'.repeat(43)}`, eventId: w.event.id }), code('INVALID_TICKET'));
  });

  test('S15: a made-up code (signed with the wrong secret) is INVALID_TICKET', async () => {
    const booking = await w.paidBooking('ada');
    const forged = signTicket({ reference: booking.reference, issuedAt: booking.paidAt }, 'a-guessed-secret-that-is-32-chars-long');
    await assert.rejects(checkin.checkIn('sam', { code: forged, eventId: w.event.id }), code('INVALID_TICKET'));
    await assert.rejects(checkin.checkIn('sam', { code: 'not a ticket', eventId: w.event.id }), code('INVALID_TICKET'));
    await assert.rejects(checkin.checkIn('sam', { eventId: w.event.id }), code('INVALID_TICKET'));
    assert.equal((await w.repo.getBookingByReference(booking.reference)).status, 'paid');
  });

  test('S15: the code of a refunded booking is rejected', async () => {
    const booking = await w.paidBooking('ada');
    await w.bookingService.cancel('ada', booking.reference); // 10 days out: refunded
    await assert.rejects(checkin.checkIn('sam', { code: booking.ticketCode, eventId: w.event.id }), code('TICKET_CANCELLED'));
  });

  test('S15: the code of a booking cancelled with no refund is rejected', async () => {
    w.clock.advance({ days: 9, hours: 12 }); // under 2 days to go: 0%, so the booking is cancelled
    const booking = await w.paidBooking('ada');
    await w.bookingService.cancel('ada', booking.reference);
    assert.equal((await w.repo.getBookingByReference(booking.reference)).status, 'cancelled');
    await assert.rejects(checkin.checkIn('sam', { code: booking.ticketCode, eventId: w.event.id }), code('TICKET_CANCELLED'));
  });

  test('S14: a code for a different event is rejected at this event', async () => {
    const other = await w.app.eventService.createEvent('org', { title: 'Other show', city: 'Abuja', startsAt: w.startsAt });
    await checkin.assignStaff('org', other.id, { email: 'sam@test.local' });
    const booking = await w.paidBooking('ada');
    await assert.rejects(checkin.checkIn('sam', { code: booking.ticketCode, eventId: other.id }), code('WRONG_EVENT'));
    assert.equal((await w.repo.getBookingByReference(booking.reference)).status, 'paid');
  });

  test('staff not on this event\'s door list cannot scan it', async () => {
    await addUser(w.repo, 'uche', 'staff');
    const booking = await w.paidBooking('ada');
    await assert.rejects(checkin.checkIn('uche', { code: booking.ticketCode, eventId: w.event.id }), code('FORBIDDEN'));
  });

  test('a pending booking has no ticket code; a paid one does', async () => {
    const pending = await w.bookingService.book('ada', { tierId: w.tier.id, quantity: 1 });
    assert.equal((await w.bookingService.get('ada', pending.reference)).ticketCode, undefined);
    const paid = await w.bookingService.pay('ada', pending.reference, { paymentToken: 'tok_ok' });
    assert.match(paid.ticketCode, new RegExp(`^T1\\.${paid.reference}\\.`));
    const mine = await w.bookingService.listMine('ada');
    assert.equal(mine[0].ticketCode, paid.ticketCode);
  });

  test('only a staff account can be put on the door list, and only by the event\'s organizer', async () => {
    await assert.rejects(checkin.assignStaff('org', w.event.id, { email: 'ada@test.local' }), code('VALIDATION'));
    await assert.rejects(checkin.assignStaff('org', w.event.id, { email: 'nobody@test.local' }), code('VALIDATION'));
    await addUser(w.repo, 'org2', 'organizer');
    await assert.rejects(checkin.assignStaff('org2', w.event.id, { email: 'sam@test.local' }), code('FORBIDDEN'));
    const list = await checkin.removeStaff('org', w.event.id, 'tobi');
    assert.deepEqual(list.map((s) => s.id), ['sam']);
  });
});
