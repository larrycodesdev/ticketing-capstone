// Log in, or create an account, then go back to where the visitor was heading.
import { login, signup } from '../api.js';
import { saveSession, safeNext, homeFor, currentUser } from '../session.js';
import { renderNav } from '../nav.js';
import { showMessage } from '../ui.js';

const params = new URLSearchParams(location.search);
const why = document.querySelector('#why');
if (params.get('why')) showMessage(why, params.get('why'), 'info');

function done(session) {
  saveSession(session);
  location.assign(safeNext(params.get('next'), homeFor(session.user)));
}

function wire(form, action, collect) {
  const errorBox = form.querySelector('[role=alert]');
  const button = form.querySelector('button[type=submit]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showMessage(errorBox, '');
    button.disabled = true;
    try {
      done(await action(collect(form)));
    } catch (error) {
      showMessage(errorBox, error.code === 'EMAIL_TAKEN' ? 'That email already has an account. Log in instead.' : error.message);
      form.querySelector('input')?.focus();
    } finally {
      button.disabled = false;
    }
  });
}

wire(document.querySelector('#login-form'), login, (f) => ({ email: f.email.value, password: f.password.value }));
wire(document.querySelector('#signup-form'), signup, (f) => ({
  name: f.name.value, email: f.email.value, password: f.password.value, role: f.role.value,
}));

if (currentUser() && !params.get('why')) showMessage(why, `You are logged in as ${currentUser().email}. Logging in again switches account.`, 'info');
renderNav();
