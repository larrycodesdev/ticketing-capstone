// The links at the top of every page, depending on who is logged in.
import { el, mount } from './ui.js';
import { currentUser, clearSession } from './session.js';

export function renderNav() {
  const nav = document.querySelector('#nav');
  if (!nav) return;
  const user = currentUser();
  const here = location.pathname;
  const link = (href, text) => el('a', { href, text, 'aria-current': here === href ? 'page' : undefined });

  const links = [link('/', "What's on")];
  if (user?.role === 'attendee') links.push(link('/tickets.html', 'My tickets'));
  if (user?.role === 'organizer') links.push(link('/organizer.html', 'My events'));
  if (user?.role === 'staff') links.push(link('/checkin.html', 'Check-in'));
  if (user) {
    links.push(el('span', { class: 'nav-user', text: user.email }));
    links.push(el('button', {
      class: 'link-button', type: 'button', text: 'Log out',
      onclick: () => { clearSession(); location.assign('/'); },
    }));
  } else {
    links.push(link('/login.html', 'Log in'));
  }
  mount(nav, links);
}
