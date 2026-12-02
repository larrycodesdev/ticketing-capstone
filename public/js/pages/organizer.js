// The organizer's own events: create, edit, add tiers, publish, and see bookings.
// The server refuses all of this for anyone who is not the event's organizer; this page only arranges it.
import * as api from '../api.js';
import { currentUser, goToLogin } from '../session.js';
import { renderNav } from '../nav.js';
import { el, mount, formatMoney, formatDate, formatTime, nairaToKobo, toLagosInput, fromLagosInput, statusTag, showMessage } from '../ui.js';

const list = document.querySelector('#events');
const message = document.querySelector('#message');
const newEventForm = document.querySelector('#new-event');

const field = (id, label, props = {}) => el('div', { class: 'field' }, [el('label', { for: id, text: label }), el('input', { id, name: props.name ?? id, ...props })]);

/** Wire a form: run `action`, show its error inside the form, reload the list on success. */
function onSubmit(form, action) {
  const errorBox = form.querySelector('[role=alert]') ?? form.appendChild(el('p', { class: 'notice notice-error', role: 'alert', hidden: true }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(errorBox, '');
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    try {
      const done = await action(form);
      if (done) showMessage(message, done, 'ok');
      await load();
    } catch (error) {
      if (error.code === 'UNAUTHENTICATED') return goToLogin('Log in again to manage your events.');
      showMessage(errorBox, error.message);
    } finally {
      button.disabled = false; // also after success: the "New event" form stays on the page for the next event
    }
  });
  return form;
}

function tierTable(event) {
  if (!event.tiers.length) return el('p', { class: 'hint', text: 'No ticket types yet. Add one before you publish.' });
  return el('table', { class: 'table' }, [
    el('thead', {}, el('tr', {}, ['Ticket type', 'Price', 'Sold', 'Left'].map((h) => el('th', { scope: 'col', text: h })))),
    el('tbody', {}, event.tiers.map((t) => el('tr', {}, [
      el('td', { text: t.name }), el('td', { class: 'num', text: formatMoney(t.priceCents) }),
      el('td', { class: 'num', text: `${t.sold} / ${t.capacity}` }), el('td', { class: 'num', text: String(t.seatsLeft) }),
    ]))),
  ]);
}

function addTierForm(event) {
  const p = `tier-${event.id}`;
  return onSubmit(el('form', { class: 'inline-form', novalidate: true, 'aria-label': `Add a ticket type to ${event.title}` }, [
    field(`${p}-name`, 'Ticket type', { name: 'name', required: true, placeholder: 'General' }),
    field(`${p}-price`, 'Price (₦)', { name: 'price', inputmode: 'decimal', required: true, placeholder: '5,000' }),
    field(`${p}-cap`, 'Capacity', { name: 'capacity', inputmode: 'numeric', required: true, placeholder: '100' }),
    el('button', { class: 'button button-secondary', type: 'submit', text: 'Add' }),
  ]), async (form) => {
    const priceCents = nairaToKobo(form.price.value);
    if (priceCents === null) throw new Error('Enter the price in naira, for example 5000 (0 for free).');
    const capacity = Number(form.capacity.value);
    await api.addTier(event.id, { name: form.name.value, priceCents, capacity: Number.isInteger(capacity) ? capacity : form.capacity.value });
    return `Added ${form.name.value} to ${event.title}.`;
  });
}

function editForm(event) {
  const p = `edit-${event.id}`;
  return el('details', { class: 'subpanel' }, [
    el('summary', { text: 'Edit details' }),
    onSubmit(el('form', { class: 'event-form', novalidate: true }, [
      field(`${p}-title`, 'Title', { name: 'title', value: event.title, required: true }),
      field(`${p}-city`, 'City', { name: 'city', value: event.city, required: true }),
      field(`${p}-venue`, 'Venue', { name: 'venue', value: event.venue ?? '' }),
      field(`${p}-starts`, 'Starts (Lagos time)', { name: 'startsAt', type: 'datetime-local', value: toLagosInput(event.startsAt), required: true }),
      el('button', { class: 'button button-secondary', type: 'submit', text: 'Save changes' }),
    ]), async (form) => {
      await api.updateEvent(event.id, { title: form.title.value, city: form.city.value, venue: form.venue.value, startsAt: fromLagosInput(form.startsAt.value) });
      return `Saved ${form.title.value}.`;
    }),
  ]);
}

function bookingsPanel(event) {
  const box = el('div', { class: 'bookings-box' });
  const panel = el('details', { class: 'subpanel' }, [el('summary', { text: 'Bookings' }), box]);
  panel.addEventListener('toggle', async () => {
    if (!panel.open) return;
    mount(box, el('p', { class: 'loading', text: 'Loading…' }));
    try {
      const { bookings } = await api.listEventBookings(event.id);
      mount(box, bookings.length ? el('table', { class: 'table' }, [
        el('thead', {}, el('tr', {}, ['Reference', 'Attendee', 'Tickets', 'Total', 'Status'].map((h) => el('th', { scope: 'col', text: h })))),
        el('tbody', {}, bookings.map((b) => el('tr', {}, [
          el('td', {}, el('code', { text: b.reference })), el('td', { text: b.attendeeEmail }),
          el('td', { text: `${b.quantity} × ${b.tierName}` }), el('td', { class: 'num', text: formatMoney(b.totalCents) }),
          el('td', {}, statusTag(b.status)),
        ]))),
      ]) : el('p', { class: 'hint', text: 'No bookings yet.' }));
    } catch (error) {
      mount(box, el('p', { class: 'notice notice-error', text: error.message }));
    }
  });
  return panel;
}

/** The door list: staff accounts allowed to scan this event's tickets. */
function staffPanel(event) {
  const box = el('div', { class: 'staff-box' });
  const panel = el('details', { class: 'subpanel' }, [el('summary', { text: 'Door staff' }), box]);

  function render(staff) {
    const emailId = `staff-email-${event.id}`;
    const form = el('form', { class: 'inline-form' }, [
      field(emailId, 'Staff email', { name: 'email', type: 'email', required: true, autocomplete: 'off' }),
      el('button', { class: 'button', type: 'submit', text: 'Add to door list' }),
    ]);
    const errorBox = el('p', { class: 'notice notice-error', role: 'alert', hidden: true });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      showMessage(errorBox, '');
      try {
        render((await api.addEventStaff(event.id, form.elements.email.value)).staff);
      } catch (error) {
        showMessage(errorBox, error.message);
      }
    });
    mount(box, [
      staff.length
        ? el('ul', { class: 'staff-list' }, staff.map((s) => el('li', {}, [
          el('span', { text: s.name ? `${s.name} (${s.email})` : s.email }),
          el('button', {
            class: 'link-button', type: 'button', text: 'Remove',
            onclick: async () => render((await api.removeEventStaff(event.id, s.id)).staff),
          }),
        ])))
        : el('p', { class: 'hint', text: 'Nobody yet. Staff sign up with a staff account, then you add their email here.' }),
      form, errorBox,
    ]);
  }

  panel.addEventListener('toggle', async () => {
    if (!panel.open) return;
    mount(box, el('p', { class: 'loading', text: 'Loading…' }));
    try {
      render((await api.listEventStaff(event.id)).staff);
    } catch (error) {
      mount(box, el('p', { class: 'notice notice-error', text: error.message }));
    }
  });
  return panel;
}

function eventCard(event) {
  const published = event.status === 'published';
  const toggle = el('button', {
    class: published ? 'button button-secondary' : 'button', type: 'button',
    text: published ? 'Unpublish' : 'Publish',
    onclick: async () => {
      toggle.disabled = true;
      try {
        await (published ? api.unpublishEvent(event.id) : api.publishEvent(event.id));
        showMessage(message, published ? `${event.title} is hidden from the public list.` : `${event.title} is on sale.`, 'ok');
        await load();
      } catch (error) {
        showMessage(message, error.code === 'INVALID_STATE' ? `${event.title}: ${error.message}.` : error.message);
        toggle.disabled = false;
      }
    },
  });
  return el('li', { class: 'org-event' }, [
    el('header', { class: 'org-event-head' }, [
      el('div', {}, [
        el('h2', { class: 'listing-title' }, published ? el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: event.title }) : event.title),
        el('p', { class: 'listing-meta' }, [
          el('time', { datetime: event.startsAt, text: `${formatDate(event.startsAt)}, ${formatTime(event.startsAt)}` }),
          ' · ', [event.venue, event.city].filter(Boolean).join(', '),
        ]),
      ]),
      el('div', { class: 'actions' }, [statusTag(event.status), toggle]),
    ]),
    tierTable(event),
    addTierForm(event),
    editForm(event),
    bookingsPanel(event),
    staffPanel(event),
  ]);
}

async function load() {
  list.setAttribute('aria-busy', 'true');
  try {
    const { events } = await api.listMyEvents();
    mount(list, events.length ? events.map(eventCard) : el('li', { class: 'empty', text: 'No events yet. Create your first one above.' }));
    if (!events.length) document.querySelector('#new-event-panel').open = true;
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin('Log in to manage your events.');
    mount(list);
    showMessage(message, error.code === 'FORBIDDEN' ? 'This page is for organizer accounts.' : error.message);
  } finally {
    list.setAttribute('aria-busy', 'false');
  }
}

onSubmit(newEventForm, async (form) => {
  await api.createEvent({ title: form.title.value, city: form.city.value, venue: form.venue.value, startsAt: fromLagosInput(form.startsAt.value) });
  const title = form.title.value;
  form.reset();
  return `${title} was created as a draft. Add a ticket type, then publish it.`;
});

renderNav();
const user = currentUser();
if (!user) goToLogin('Log in with an organizer account.');
else if (user.role !== 'organizer') showMessage(message, 'This page is for organizer accounts. Log in as an organizer to create events.');
else load();
