// The door: staff pick their event, then scan (camera, where the browser can read QR codes) or paste a code.
// The server decides everything; this page only shows the answer big enough to read at arm's length.
import { listMyDoorEvents, checkIn } from '../api.js';
import { currentUser, goToLogin } from '../session.js';
import { renderNav } from '../nav.js';
import { el, mount, formatDate, formatTime, showMessage } from '../ui.js';

const form = document.querySelector('#scan-form');
const eventSelect = document.querySelector('#event');
const codeInput = document.querySelector('#code');
const cameraButton = document.querySelector('#camera');
const preview = document.querySelector('#preview');
const result = document.querySelector('#result');
const tally = document.querySelector('#tally');
const message = document.querySelector('#message');
let admittedCount = 0;
let busy = false;

const REASONS = {
  INVALID_TICKET: 'Not a valid ticket. It may have been edited or made up.',
  WRONG_EVENT: 'This ticket is for a different event.',
  TICKET_CANCELLED: 'This booking was cancelled or refunded.',
  FORBIDDEN: 'You are not on the door list for this event.',
  RATE_LIMITED: 'Too many scans from this device. Wait a moment.',
};

function showResult(kind, title, lines = []) {
  result.hidden = false;
  result.className = `scan-result is-${kind}`;
  mount(result, [el('p', { class: 'scan-verdict', text: title }), ...lines.map((line) => el('p', { text: line }))]);
}

async function submitCode(code) {
  if (busy || !code.trim()) return;
  busy = true;
  try {
    const { ticket } = await checkIn({ code: code.trim(), eventId: eventSelect.value });
    admittedCount += 1;
    tally.textContent = `${admittedCount} admitted on this device`;
    showResult('ok', `Admit ${ticket.quantity}`, [`${ticket.quantity} × ${ticket.tierName}`, `Booking ${ticket.reference}`]);
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin('Log in again to keep scanning.');
    if (error.code === 'ALREADY_CHECKED_IN') {
      const at = error.details?.checkedInAt;
      showResult('stop', 'Already used', [at ? `First scanned ${formatDate(at)} at ${formatTime(at)}` : '', error.details?.ticket ? `Booking ${error.details.ticket.reference}` : ''].filter(Boolean));
    } else {
      showResult('stop', 'Do not admit', [REASONS[error.code] ?? error.message]);
    }
  } finally {
    busy = false;
    codeInput.value = '';
    codeInput.focus();
  }
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  submitCode(codeInput.value);
});

/** Camera scanning, only where the browser has a built-in QR reader (BarcodeDetector). Pasting always works. */
async function startCamera() {
  const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  } catch {
    showMessage(message, 'The camera could not be opened. Paste the code instead.');
    return;
  }
  preview.srcObject = stream;
  preview.hidden = false;
  await preview.play();
  cameraButton.textContent = 'Stop camera';
  let last = '';
  const timer = setInterval(async () => {
    if (busy) return;
    const [found] = await detector.detect(preview).catch(() => []);
    if (found?.rawValue && found.rawValue !== last) {
      last = found.rawValue; // the same code stays in view: send it once
      await submitCode(found.rawValue);
      setTimeout(() => { last = ''; }, 3000);
    }
  }, 300);
  cameraButton.onclick = () => {
    clearInterval(timer);
    stream.getTracks().forEach((t) => t.stop());
    preview.hidden = true;
    cameraButton.textContent = 'Scan with camera';
    cameraButton.onclick = startCamera;
  };
}

async function load() {
  try {
    const { events } = await listMyDoorEvents();
    if (!events.length) {
      showMessage(message, 'You are not on the door list for any event yet. Ask the organizer to add your email.', 'ok');
      return;
    }
    mount(eventSelect, events.map((e) => el('option', { value: e.id, text: `${e.title} · ${formatDate(e.startsAt)}` })));
    form.hidden = false;
    if ('BarcodeDetector' in window && navigator.mediaDevices?.getUserMedia) {
      cameraButton.hidden = false;
      cameraButton.onclick = startCamera;
    }
    codeInput.focus();
  } catch (error) {
    if (error.code === 'UNAUTHENTICATED') return goToLogin('Log in with a staff account to check tickets.');
    showMessage(message, error.code === 'FORBIDDEN' ? 'Check-in is for staff accounts. Log in with a staff account.' : error.message);
  }
}

renderNav();
if (!currentUser()) goToLogin('Log in with a staff account to check tickets.');
else load();
