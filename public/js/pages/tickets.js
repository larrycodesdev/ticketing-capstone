// The attendee's own bookings and waitlist places. The server only ever returns the logged-in person's own.
import { listMyBookings, cancelBooking, quoteCancel, listMyWaitlist, acceptOffer, leaveWaitlist } from '../api.js';
import { currentUser, goToLogin } from '../session.js';
import { renderNav } from '../nav.js';
import { qrSvg } from '../qr.js';
import { el, mount, formatMoney, formatDate, formatTime, formatCountdown, statusTag, showMessage } from '../ui.js';

const list = document.querySelector('#tickets');
const message = document.querySelector('#message');
const waitlistSection = document.querySelector('#waitlist-section');
const waitlistList = document.querySelector('#waitlist');
let ticker = null;

const checkoutUrl = (eventId, reference) =>
  `/event.html?id=${encodeURIComponent(eventId)}&booking=${encodeURIComponent(reference)}`;

/** Cancelling a paid booking first shows what comes back, and only cancels after the second click. */
function cancelControl(booking, actions) {
  const cancel = el('button', { class: 'button button-secondary', type: 'button', text: booking.status === 'paid' ? 'Cancel and refund' : 'Cancel' });

  async function doCancel(button) {
    button.disabled = true;
    try {
      const result = await cancelBooking(booking.reference);
      const text = result.status === 'refunded'
        ? `Booking ${booking.reference} was cancelled. ${formatMoney(result.refundCents)} is on its way back to your card.`
        : `Booking ${booking.reference} was cancelled and its seats released.`;
      showMessage(message, text, 'ok');
      await load();
    } catch (error) {
      showMessage(message, error.message);
      await load();
    }
  }

  cancel.addEventListener('click', async () => {
    if (booking.status === 'pending') return doCancel(cancel);
    cancel.disabled = true;
    try {
      const quote = await quoteCancel(booking.reference);
      const refundText = quote.percent === 0
        ? 'The event starts in under 2 days, so there is no refund.'
        : `You will get back ${formatMoney(quote.refundCents)} (${quote.percent}% of ${formatMoney(quote.amountCents)}).`;
      const confirm = el('button', { class: 'button button-danger', type: 'button', text: 'Yes, cancel' });
      const keep = el('button', { class: 'button button-secondary', type: 'button', text: 'Keep my tickets' });
      confirm.addEventListener('click', () => { keep.disabled = true; doCancel(confirm); });
      keep.addEventListener('click', () => load());
      mount(actions, [
        statusTag(booking.status),
        el('p', { class: 'refund-quote', role: 'status' }, [el('strong', { text: refundText }), ' Cancel this booking?']),
        confirm, keep,
      ]);
      confirm.focus();
    } catch (error) {
      showMessage(message, error.code === 'EVENT_STARTED' ? 'The event has started, so this booking can no longer be cancelled.' : error.message);
      cancel.disabled = false;
    }
  });
  return cancel;
}

function fillActions(booking, actions) {
  const items = [statusTag(booking.status)];
  if (booking.status === 'pending') {
    const holdOver = new Date(booking.holdExpiresAt) <= new Date();
    items.push(holdOver
      ? el('span', { class: 'hint', text: 'The hold has ended.' })
      : el('a', { class: 'button', href: checkoutUrl(booking.eventId, booking.reference), text: 'Pay now' }));
    items.push(cancelControl(booking, actions));
  } else if (booking.status === 'paid' && new Date(booking.eventStartsAt) > new Date()) {
    items.push(cancelControl(booking, actions));
  } else if (booking.status === 'refunded' && booking.refundCents != null) {
    items.push(el('span', { class: 'hint', text: `Refunded ${formatMoney(booking.refundCents)}` }));
  } else if (booking.status === 'cancelled' && booking.cancelReason === 'expired') {
    items.push(el('span', { class: 'hint', text: 'Not paid in time' }));
  }
  mount(actions, items);
}

/** For when there is no camera at the door: the same code as the QR, as text staff can paste. */
function copyCodeButton(code) {
  const button = el('button', { class: 'link-button copy-code', type: 'button', text: 'Copy code' });
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code);
      button.textContent = 'Copied';
    } catch {
      window.prompt('Copy the ticket code:', code);
    }
    setTimeout(() => { button.textContent = 'Copy code'; }, 2000);
  });
  return button;
}

function ticketRow(booking) {
  const actions = el('div', { class: 'actions' });
  fillActions(booking, actions);
  return el('li', { class: `ticket ticket-row is-${booking.status}` }, [
    el('div', { class: 'ticket-main' }, [
      el('p', { class: 'ticket-event' }, el('a', { href: `/event.html?id=${encodeURIComponent(booking.eventId)}`, text: booking.eventTitle })),
      el('p', {}, el('time', { datetime: booking.eventStartsAt, text: `${formatDate(booking.eventStartsAt)}, ${formatTime(booking.eventStartsAt)}` })),
      el('p', { text: [booking.eventVenue, booking.eventCity].filter(Boolean).join(', ') }),
      el('p', { text: `${booking.quantity} × ${booking.tierName} · ${formatMoney(booking.totalCents)}` }),
      actions,
    ]),
    el('div', { class: 'ticket-stub' }, [
      booking.ticketCode && booking.status === 'paid'
        ? el('figure', { class: 'ticket-qr' }, [
          qrSvg(booking.ticketCode, { label: `QR code for booking ${booking.reference}` }),
          el('figcaption', { class: 'hint', text: 'Show this at the door' }),
          copyCodeButton(booking.ticketCode),
        ])
        : null,
      booking.status === 'checked_in' && booking.checkedInAt
        ? el('p', { class: 'hint', text: `Used ${formatDate(booking.checkedInAt)}, ${formatTime(booking.checkedInAt)}` })
        : null,
      el('span', { class: 'ticket-label', text: 'Reference' }),
      el('code', { class: 'ticket-ref', text: booking.reference }),
    ]),
  ]);
}

function waitlistRow(entry) {
  const what = `${entry.quantity} × ${entry.tierName} · ${entry.eventTitle}`;
  const leave = el('button', { class: 'button button-secondary', type: 'button', text: entry.status === 'offered' ? 'Pass' : 'Leave waitlist' });
  leave.addEventListener('click', async () => {
    leave.disabled = true;
    try {
      await leaveWaitlist(entry.id);
      showMessage(message, `You left the waitlist for ${entry.tierName}.`, 'ok');
    } catch (error) {
      showMessage(message, error.message);
    }
    await load();
  });

  if (entry.status !== 'offered') {
    return el('li', { class: 'waitlist-row' }, [
      el('p', { class: 'waitlist-what', text: what }),
      el('p', { class: 'waitlist-status' }, ['Number ', el('strong', { class: 'mono', text: String(entry.position) }), ' in line']),
      leave,
    ]);
  }

  const countdown = el('strong', { class: 'mono countdown-time', 'data-ends': entry.offerExpiresAt, text: formatCountdown(new Date(entry.offerExpiresAt) - Date.now()) });
  const accept = el('button', { class: 'button', type: 'button', text: `Accept · ${formatMoney(entry.priceCents * entry.quantity)}` });
  accept.addEventListener('click', async () => {
    accept.disabled = true;
    leave.disabled = true;
    try {
      const booking = await acceptOffer(entry.id);
      location.assign(checkoutUrl(entry.eventId, booking.reference));
    } catch (error) {
      showMessage(message, error.code === 'OFFER_EXPIRED' ? 'That offer ran out and the seats went to the next person in line.' : error.message);
      await load();
    }
  });
  return el('li', { class: 'waitlist-row is-offered' }, [
    el('p', { class: 'waitlist-what', text: what }),
    el('p', { class: 'waitlist-status' }, ['Seats are held for you for ', countdown]),
    el('div', { class: 'actions' }, [accept, leave]),
  ]);
}

function tick() {
  let expired = false;
  for (const node of document.querySelectorAll('[data-ends]')) {
    const left = new Date(node.dataset.ends) - Date.now();
    node.textContent = formatCountdown(left);
    if (left <= 0) expired = true;
  }
  if (expired) load();
}

async function load() {
  list.setAttribute('aria-busy', 'true');
  try {
    const [{ bookings }, { entries }] = await Promise.all([listMyBookings(), listMyWaitlist()]);
    mount(list, bookings.length ? bookings.map(ticketRow)
      : el('li', { class: 'empty' }, ['No tickets yet. ', el('a', { href: '/', text: "See what's on" })]));
    waitlistSection.hidden = entries.length === 0;
    mount(waitlistList, entries.map(waitlistRow));
    clearInterval(ticker);
    ticker = entries.some((e) => e.status === 'offered') ? setInterval(tick, 1000) : null;
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin('Log in to see your tickets.');
    if (error.code === 'FORBIDDEN') {
      mount(list);
      return showMessage(message, 'My tickets is for attendee accounts. Log in with an attendee account to see bookings.');
    }
    mount(list);
    showMessage(message, error.message);
  } finally {
    list.setAttribute('aria-busy', 'false');
  }
}

renderNav();
if (!currentUser()) goToLogin('Log in to see your tickets.');
else load();
