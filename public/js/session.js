/**
 * Who is logged in, kept in localStorage: { token, user }.
 * This only decides what the page shows. The server checks the token and the role on every request.
 */
const KEY = 'boxoffice.session';

export function getSession() {
  try {
    const session = JSON.parse(localStorage.getItem(KEY));
    return session?.token && session?.user ? session : null;
  } catch {
    return null;
  }
}

export const getToken = () => getSession()?.token ?? null;
export const currentUser = () => getSession()?.user ?? null;
export const saveSession = ({ token, user }) => localStorage.setItem(KEY, JSON.stringify({ token, user }));
export const clearSession = () => localStorage.removeItem(KEY);

/** Send the visitor to log in, and bring them back here afterwards. */
export function goToLogin(message) {
  const params = new URLSearchParams({ next: location.pathname + location.search });
  if (message) params.set('why', message);
  location.assign(`/login.html?${params}`);
}

/** Only allow same-site paths as a "next" page, never another website. */
export function safeNext(next, fallback = '/') {
  return typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\') ? next : fallback;
}

export function homeFor(user) {
  if (user?.role === 'organizer') return '/organizer.html';
  if (user?.role === 'staff') return '/checkin.html';
  return '/tickets.html';
}
