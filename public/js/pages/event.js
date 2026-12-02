// One event: its tiers, a quantity picker, checkout with a countdown, and mock card payment.
import { qrSvg } from '../qr.js';
import { getEvent, getBooking, createBooking, pay, joinWaitlist, listMyWaitlist } from '../api.js';
import { currentUser, goToLogin } from '../session.js';
import { tokenizeCard, TEST_CARDS } from '../payments.js';
import { renderNav } from '../nav.js';
import { el, mount, formatMoney, formatDate, formatTime, formatCountdown, showMessage } from '../ui.js';

const MAX_PER_BOOKING = 10;
const eventBox = document.querySelector('#event');
const checkout = document.querySelector('#checkout');
const message = document.querySelector('#message');
const params = new URLSearchParams(location.search);
const eventId = params.get('id');
const resumeReference = params.get('booking');

let countdownTimer = null;
let myWaitlist = new Map(); // tierId -> my waitlist entry

function tierStub(event, tier) {
  const soldOut = tier.seatsLeft === 0;
  const onList = myWaitlist.get(tier.id);
  const most = soldOut ? MAX_PER_BOOKING : Math.min(MAX_PER_BOOKING, tier.seatsLeft);
  const selectId = `qty-${tier.id}`;
  const quantity = el('select', { id: selectId, name: 'quantity', disabled: Boolean(onList) },
    Array.from({ length: Math.max(most, 1) }, (_, i) => el('option', { value: String(i + 1), text: String(i + 1) })));
  const label = onList ? (onList.status === 'offered' ? 'Offer waiting' : `On the waitlist (#${onList.position})`) : soldOut ? 'Join waitlist' : 'Book';
  const button = el('button', { class: soldOut ? 'button button-secondary' : 'button', type: 'submit', disabled: Boolean(onList), text: label });

  const form = el('form', { class: 'stub-action' }, [
    el('div', { class: 'field field-inline' }, [el('label', { for: selectId, text: 'Tickets' }), quantity]),
    button,
  ]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const user = currentUser();
    if (!user) {
      goToLogin(soldOut ? 'Log in or create an account to join the waitlist.' : 'Log in or create an account to book tickets.');
      return;
    }
    if (user.role !== 'attendee') {
      showMessage(message, `You are logged in as ${user.role === 'organizer' ? 'an organizer' : 'staff'}. Log in with an attendee account to book tickets.`);
      return;
    }
    button.disabled = true;
    button.textContent = soldOut ? 'Joining…' : 'Holding seats…';
    showMessage(message, '');
    try {
      if (soldOut) {
        const entry = await joinWaitlist({ tierId: tier.id, quantity: Number(quantity.value) });
        showMessage(message, `You are number ${entry.position} on the waitlist for ${tier.name}. If seats free up, they are held for you and you will find the offer under My tickets.`, 'ok');
        await load();
        return;
      }
      const booking = await createBooking({ tierId: tier.id, quantity: Number(quantity.value) });
      showCheckout(event, tier, booking);
    } catch (error) {
      if (error.code === 'UNAUTHENTICATED') {
        goToLogin('Your session ended. Log in again to book.');
        return;
      }
      showMessage(message, error.code === 'SOLD_OUT' ? `Sorry: ${error.message}. Try fewer tickets or another ticket type.` : error.message);
      await load(); // refresh the seat counts
    } finally {
      button.disabled = Boolean(onList);
      button.textContent = label;
    }
  });

  return el('li', { class: `stub${soldOut ? ' is-sold-out' : ''}` }, [
    el('div', { class: 'stub-body' }, [
      el('h3', { class: 'stub-name', text: tier.name }),
      el('p', { class: 'stub-price', text: formatMoney(tier.priceCents) }),
      soldOut
        ? el('p', { class: 'tag tag-sold-out', text: 'Sold out' })
        : el('p', { class: 'seats', text: tier.seatsLeft <= 10 ? `Only ${tier.seatsLeft} left` : `${tier.seatsLeft.toLocaleString()} left` }),
    ]),
    form,
  ]);
}

function renderEvent(event) {
  document.title = `${event.title} · Box Office`;
  mount(eventBox,
    el('header', { class: 'event-head' }, [
      el('h1', { class: 'page-title', text: event.title }),
      el('p', { class: 'event-when' }, [
        el('time', { datetime: event.startsAt, text: `${formatDate(event.startsAt)}, ${formatTime(event.startsAt)}` }),
      ]),
      el('p', { class: 'event-where', text: [event.venue, event.city].filter(Boolean).join(', ') }),
    ]),
    el('h2', { class: 'section-title', text: 'Tickets' }),
    el('ol', { class: 'stubs' }, event.tiers.map((tier) => tierStub(event, tier))),
  );
}

function showCheckout(event, tier, booking) {
  clearInterval(countdownTimer);
  eventBox.hidden = true;
  checkout.hidden = false;

  const holdEnds = new Date(booking.holdExpiresAt).getTime();
  const holdLength = holdEnds - new Date(booking.createdAt).getTime();
  const clock = el('span', { class: 'countdown-time' });
  const bar = el('span', { class: 'countdown-bar' });
  const errorBox = el('p', { class: 'notice', role: 'alert', hidden: true });

  const field = (id, label, props) => el('div', { class: 'field' }, [el('label', { for: id, text: label }), el('input', { id, name: id, required: true, ...props })]);
  const payButton = el('button', { class: 'button button-pay', type: 'submit', text: `Pay ${formatMoney(booking.totalCents)}` });
  const cardForm = el('form', { class: 'card-form', novalidate: true }, [
    field('number', 'Card number', { inputmode: 'numeric', autocomplete: 'cc-number', placeholder: '4242 4242 4242 4242', 'aria-describedby': 'card-hint' }),
    el('div', { class: 'field-row' }, [
      field('expiry', 'Expiry (MM/YY)', { inputmode: 'numeric', autocomplete: 'cc-exp', placeholder: '12/29' }),
      field('cvc', 'Security code', { inputmode: 'numeric', autocomplete: 'cc-csc', placeholder: '123' }),
    ]),
    el('p', { class: 'hint', id: 'card-hint' }, [
      'Test cards: ', el('code', { text: TEST_CARDS.approve }), ' is approved, ', el('code', { text: TEST_CARDS.decline }), ' is declined. No real money moves.',
    ]),
    errorBox,
    payButton,
  ]);

  const tick = () => {
    const left = holdEnds - Date.now();
    clock.textContent = formatCountdown(left);
    bar.style.transform = `scaleX(${Math.max(0, left / holdLength)})`;
    if (left <= 0) {
      clearInterval(countdownTimer);
      payButton.disabled = true;
      showMessage(errorBox, 'Your hold has ended and the seats have gone back on sale. Go back to the event to try again.');
    }
  };

  cardForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(errorBox, '');
    const card = { number: cardForm.elements.number.value, expiry: cardForm.elements.expiry.value, cvc: cardForm.elements.cvc.value };
    const result = tokenizeCard(card);
    if (result.error) {
      showMessage(errorBox, result.error);
      cardForm.elements[result.field].setAttribute('aria-invalid', 'true');
      cardForm.elements[result.field].focus();
      return;
    }
    for (const input of cardForm.querySelectorAll('input')) input.removeAttribute('aria-invalid');
    payButton.disabled = true;
    payButton.textContent = 'Paying…';
    try {
      const paid = await pay(booking.reference, { paymentToken: result.token });
      clearInterval(countdownTimer);
      showConfirmation(event, tier, paid);
    } catch (error) {
      const expired = error.code === 'BOOKING_EXPIRED';
      showMessage(errorBox, error.code === 'PAYMENT_DECLINED'
        ? 'Your card was declined. Nothing was charged. Try another card.'
        : expired ? 'Your hold ended before payment went through, so the seats were released. Nothing was charged.' : error.message);
      payButton.disabled = expired || Date.now() >= holdEnds;
      payButton.textContent = `Pay ${formatMoney(booking.totalCents)}`;
    }
  });

  mount(checkout,
    el('h2', { class: 'page-title', id: 'checkout-title', text: 'Checkout' }),
    el('div', { class: 'countdown', role: 'timer', 'aria-label': 'Time left to pay' }, [
      el('p', {}, ['Seats held for ', clock]),
      el('span', { class: 'countdown-track', 'aria-hidden': 'true' }, bar),
    ]),
    el('dl', { class: 'order' }, [
      el('dt', { text: 'Event' }), el('dd', { text: event.title }),
      el('dt', { text: 'Tickets' }), el('dd', { text: `${booking.quantity} × ${tier.name} at ${formatMoney(booking.unitPriceCents)}` }),
      el('dt', { text: 'Total' }), el('dd', { class: 'order-total', text: formatMoney(booking.totalCents) }),
      el('dt', { text: 'Reference' }), el('dd', {}, el('code', { text: booking.reference })),
    ]),
    cardForm,
  );
  tick();
  countdownTimer = setInterval(tick, 1000);
  cardForm.elements.number.focus();
}

function showConfirmation(event, tier, booking) {
  mount(checkout,
    el('h2', { class: 'page-title', id: 'checkout-title', tabindex: '-1', text: "You're going" }),
    el('article', { class: 'ticket', 'aria-label': 'Your ticket' }, [
      el('div', { class: 'ticket-main' }, [
        el('p', { class: 'ticket-event', text: event.title }),
        el('p', { text: `${formatDate(event.startsAt)}, ${formatTime(event.startsAt)}` }),
        el('p', { text: [event.venue, event.city].filter(Boolean).join(', ') }),
        el('p', { text: `${booking.quantity} × ${tier.name} · ${formatMoney(booking.totalCents)} paid` }),
      ]),
      el('div', { class: 'ticket-stub' }, [
        booking.ticketCode
          ? el('figure', { class: 'ticket-qr' }, [qrSvg(booking.ticketCode, { label: `QR code for booking ${booking.reference}` }), el('figcaption', { class: 'hint', text: 'Show this at the door' })])
          : null,
        el('span', { class: 'ticket-label', text: 'Reference' }),
        el('code', { class: 'ticket-ref', text: booking.reference }),
      ]),
    ]),
    el('p', { class: 'actions' }, [el('a', { href: '/tickets.html', text: 'See all my tickets' }), el('a', { href: '/', text: 'Find more events' })]),
  );
  checkout.querySelector('h2').focus();
}

async function load() {
  if (!eventId) {
    mount(eventBox, el('p', { text: 'No event was chosen.' }), el('a', { href: '/', text: 'See all events' }));
    return;
  }
  eventBox.setAttribute('aria-busy', 'true');
  try {
    const user = currentUser();
    const [event, waitlist] = await Promise.all([
      getEvent(eventId),
      user?.role === 'attendee' ? listMyWaitlist().catch(() => ({ entries: [] })) : { entries: [] },
    ]);
    myWaitlist = new Map(waitlist.entries.map((entry) => [entry.tierId, entry]));
    renderEvent(event);
    if (resumeReference && currentUser()) {
      const booking = await getBooking(resumeReference);
      const tier = event.tiers.find((t) => t.id === booking.tierId);
      if (booking.status === 'pending' && tier && new Date(booking.holdExpiresAt) > new Date()) showCheckout(event, tier, booking);
    }
  } catch (error) {
    mount(eventBox, el('p', { class: 'notice notice-error', text: error.message }), el('a', { href: '/', text: 'See all events' }));
  } finally {
    eventBox.setAttribute('aria-busy', 'false');
  }
}

load();
renderNav();
