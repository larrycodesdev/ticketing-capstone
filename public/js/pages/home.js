// The event list: search, filter by city and price, sort.
import { listEvents, listCities } from '../api.js';
import { renderNav } from '../nav.js';
import { el, mount, formatMoney, nairaToKobo, formatTime, dayOfMonth, shortMonth, showMessage } from '../ui.js';

const form = document.querySelector('#filters');
const results = document.querySelector('#results');
const count = document.querySelector('#count');
const message = document.querySelector('#message');

/** Keep the filters in the address bar, so a search can be shared and Back works. */
function readFiltersFromUrl() {
  const params = new URLSearchParams(location.search);
  for (const name of ['q', 'city', 'maxPrice', 'sort']) {
    if (params.has(name)) form.elements[name].value = params.get(name);
  }
}

function eventRow(event) {
  const soldOut = event.seatsLeft === 0;
  return el('li', { class: `listing-row${soldOut ? ' is-sold-out' : ''}` }, [
    el('div', { class: 'date-block', 'aria-hidden': 'true' }, [
      el('span', { class: 'date-day', text: dayOfMonth(event.startsAt) }),
      el('span', { class: 'date-month', text: shortMonth(event.startsAt) }),
    ]),
    el('div', { class: 'listing-main' }, [
      el('h2', { class: 'listing-title' }, el('a', { href: `/event.html?id=${encodeURIComponent(event.id)}`, text: event.title })),
      el('p', { class: 'listing-meta' }, [
        el('time', { datetime: event.startsAt, text: `${new Date(event.startsAt).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' })}, ${formatTime(event.startsAt)}` }),
        ' · ', [event.venue, event.city].filter(Boolean).join(', '),
      ]),
    ]),
    el('div', { class: 'listing-price' }, [
      el('span', { class: 'price', text: event.minPriceCents === null ? '—' : event.minPriceCents === 0 ? 'Free' : `from ${formatMoney(event.minPriceCents)}` }),
      soldOut ? el('span', { class: 'tag tag-sold-out', text: 'Sold out' }) : el('span', { class: 'seats', text: `${event.seatsLeft.toLocaleString()} left` }),
    ]),
  ]);
}

let latestSearch = 0; // only the newest search may update the list (an older, slower reply is dropped)

async function search() {
  const mine = ++latestSearch;
  showMessage(message, '');
  const data = new FormData(form);
  const maxPriceText = String(data.get('maxPrice') ?? '').trim();
  const maxPriceCents = maxPriceText === '' ? undefined : nairaToKobo(maxPriceText);
  if (maxPriceCents === null) {
    showMessage(message, 'Enter the maximum price as a number of naira, for example 5000.');
    form.elements.maxPrice.focus();
    return;
  }

  const params = new URLSearchParams([...data].filter(([, v]) => String(v).trim() !== ''));
  if (params.get('sort') === 'date') params.delete('sort');
  history.replaceState(null, '', params.size ? `?${params}` : location.pathname);

  results.setAttribute('aria-busy', 'true');
  try {
    const { events } = await listEvents({ q: data.get('q'), city: data.get('city'), maxPriceCents, sort: data.get('sort') });
    if (mine !== latestSearch) return;
    count.textContent = events.length === 1 ? '1 event' : `${events.length} events`;
    mount(results, events.length ? events.map(eventRow) : el('li', { class: 'empty', text: 'No events match. Try a different city or a higher price.' }));
  } catch (error) {
    if (mine !== latestSearch) return;
    count.textContent = '';
    mount(results);
    showMessage(message, `Could not load events. ${error.message}`);
  } finally {
    results.setAttribute('aria-busy', 'false');
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  search();
});
form.elements.sort.addEventListener('change', search);
form.elements.city.addEventListener('change', search);

// The text boxes search as you type, after a short pause. Clearing a box (including the browser's
// own clear button) fires 'input' too, so the full list comes back without pressing Enter.
let typingTimer;
for (const name of ['q', 'maxPrice']) {
  form.elements[name].addEventListener('input', () => {
    clearTimeout(typingTimer);
    typingTimer = setTimeout(search, 300);
  });
}

renderNav();
const cities = await listCities().catch(() => []);
form.elements.city.append(...cities.map((city) => el('option', { value: city, text: city })));
readFiltersFromUrl();
search();
