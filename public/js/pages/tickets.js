// The attendee's own bookings. The server only ever returns the logged-in person's bookings.
import { listMyBookings, cancelBooking } from '../api.js';
import { currentUser, goToLogin } from '../session.js';
import { renderNav } from '../nav.js';
import { el, mount, formatMoney, formatDate, formatTime, statusTag, showMessage } from '../ui.js';

const list = document.querySelector('#tickets');
const message = document.querySelector('#message');

function actionsFor(booking) {
  if (booking.status !== 'pending') return [];
  const holdOver = new Date(booking.holdExpiresAt) <= new Date();
  const cancel = el('button', {
    class: 'button button-secondary', type: 'button', text: 'Cancel',
    onclick: async () => {
      cancel.disabled = true;
      try {
        await cancelBooking(booking.reference);
        showMessage(message, `Booking ${booking.reference} was cancelled and its seats released.`, 'ok');
        await load();
      } catch (error) {
        showMessage(message, error.message);
        cancel.disabled = false;
      }
    },
  });
  return [
    holdOver ? el('span', { class: 'hint', text: 'The hold has ended.' })
      : el('a', { class: 'button', href: `/event.html?id=${encodeURIComponent(booking.eventId)}&booking=${encodeURIComponent(booking.reference)}`, text: 'Pay now' }),
    cancel,
  ];
}

function ticketRow(booking) {
  return el('li', { class: `ticket ticket-row is-${booking.status}` }, [
    el('div', { class: 'ticket-main' }, [
      el('p', { class: 'ticket-event' }, el('a', { href: `/event.html?id=${encodeURIComponent(booking.eventId)}`, text: booking.eventTitle })),
      el('p', {}, el('time', { datetime: booking.eventStartsAt, text: `${formatDate(booking.eventStartsAt)}, ${formatTime(booking.eventStartsAt)}` })),
      el('p', { text: [booking.eventVenue, booking.eventCity].filter(Boolean).join(', ') }),
      el('p', { text: `${booking.quantity} × ${booking.tierName} · ${formatMoney(booking.totalCents)}` }),
      el('div', { class: 'actions' }, [statusTag(booking.status), ...actionsFor(booking)]),
    ]),
    el('div', { class: 'ticket-stub' }, [
      el('span', { class: 'ticket-label', text: 'Reference' }),
      el('code', { class: 'ticket-ref', text: booking.reference }),
    ]),
  ]);
}

async function load() {
  list.setAttribute('aria-busy', 'true');
  try {
    const { bookings } = await listMyBookings();
    mount(list, bookings.length ? bookings.map(ticketRow)
      : el('li', { class: 'empty' }, ['No tickets yet. ', el('a', { href: '/', text: "See what's on" })]));
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin('Log in to see your tickets.');
    mount(list);
    showMessage(message, error.message);
  } finally {
    list.setAttribute('aria-busy', 'false');
  }
}

renderNav();
if (!currentUser()) goToLogin('Log in to see your tickets.');
else load();
