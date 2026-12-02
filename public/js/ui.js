/**
 * Small DOM helpers. Data is only ever put on the page with textContent (through el()),
 * never innerHTML, so an event titled "<img onerror=...>" shows as text instead of running.
 */

/**
 * el('a', { href: '/x', class: 'link' }, ['text', otherNode])
 * Props: class, text, dataset, on{Event} handlers, aria-* and other attributes, or DOM properties.
 */
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in node && !key.includes('-')) node[key] = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Replace everything inside `parent`. */
export function mount(parent, ...children) {
  parent.replaceChildren(...children.flat().filter(Boolean));
}

const nairaFormat = (digits) => new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', currencyDisplay: 'narrowSymbol', minimumFractionDigits: digits, maximumFractionDigits: digits,
});
const wholeNaira = nairaFormat(0);
const nairaAndKobo = nairaFormat(2);

/** The one place money is formatted. Kobo in, text out: 250000 -> "₦2,500", 250050 -> "₦2,500.50", 0 -> "Free". */
export function formatMoney(kobo) {
  if (!Number.isInteger(kobo)) return '';
  if (kobo === 0) return 'Free';
  return kobo % 100 === 0 ? wholeNaira.format(kobo / 100) : nairaAndKobo.format(kobo / 100);
}

/** Naira typed by a person ("2,500" or "2500.50") -> whole kobo, or null if it is not a sensible amount. */
export function nairaToKobo(input) {
  const text = String(input ?? '').replace(/[,\s₦]/g, '');
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

const LAGOS = 'Africa/Lagos';
export const formatDate = (iso) => new Date(iso).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: LAGOS });
export const formatTime = (iso) => new Date(iso).toLocaleTimeString('en-NG', { hour: 'numeric', minute: '2-digit', timeZone: LAGOS });
export const dayOfMonth = (iso) => new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', timeZone: LAGOS });
export const shortMonth = (iso) => new Date(iso).toLocaleDateString('en-NG', { month: 'short', timeZone: LAGOS });

/** "9:41" for a number of milliseconds left. */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** A message area that screen readers announce when it changes. */
export function showMessage(region, text, kind = 'error') {
  region.className = `notice notice-${kind}`;
  region.textContent = text;
  region.hidden = !text;
}

/** An ISO time -> the value for <input type="datetime-local">, in Lagos time (UTC+1, no daylight saving). */
export function toLagosInput(iso) {
  return new Date(new Date(iso).getTime() + 60 * 60 * 1000).toISOString().slice(0, 16);
}

/** <input type="datetime-local"> value, read as Lagos time -> an ISO string with its offset. */
export function fromLagosInput(value) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+01:00` : value;
}

/** Show a status as a small tag. */
export function statusTag(status) {
  const labels = { pending: 'Awaiting payment', paid: 'Paid', cancelled: 'Cancelled', refunded: 'Refunded', checked_in: 'Checked in', draft: 'Draft', published: 'On sale' };
  return el('span', { class: `tag tag-${status}`, text: labels[status] ?? status });
}
