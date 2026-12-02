/**
 * The ONLY file the pages use to get or change data. Pages never call fetch themselves.
 * Build 7: talks to the real API and sends the login token as Authorization: Bearer <token>.
 */
import { getToken, clearSession } from './session.js';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

async function request(method, path, body) {
  const headers = { accept: 'application/json' };
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';

  let res;
  try {
    res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection and try again.');
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(res.status, 'BAD_RESPONSE', 'The server sent an unexpected reply.');
  }
  if (!res.ok) {
    if (res.status === 401 && token) clearSession(); // the token expired or was revoked
    throw new ApiError(res.status, data?.error?.code ?? 'UNKNOWN', data?.error?.message ?? `Request failed (${res.status})`, data?.error?.details);
  }
  return data;
}

const query = (params) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && String(value).trim() !== '') search.set(key, String(value));
  }
  return search.size ? `?${search}` : '';
};
const ref = (reference) => encodeURIComponent(reference);
const id = (value) => encodeURIComponent(value);

// Accounts
export const signup = (input) => request('POST', '/api/auth/signup', input);
export const login = (input) => request('POST', '/api/auth/login', input);
export const me = () => request('GET', '/api/auth/me');

// Events (public)
export const listEvents = ({ q, city, maxPriceCents, sort } = {}) => request('GET', `/api/events${query({ q, city, maxPriceCents, sort })}`);
export const getEvent = (eventId) => request('GET', `/api/events/${id(eventId)}`);
export async function listCities() {
  const { events } = await listEvents();
  return [...new Set(events.map((e) => e.city))].sort((a, b) => a.localeCompare(b));
}

// Bookings (attendee)
export const createBooking = ({ tierId, quantity }) => request('POST', '/api/bookings', { tierId, quantity });
export const getBooking = (reference) => request('GET', `/api/bookings/${ref(reference)}`);
export const listMyBookings = () => request('GET', '/api/bookings');
export const pay = (reference, { paymentToken }) => request('POST', `/api/bookings/${ref(reference)}/pay`, { paymentToken });
export const cancelBooking = (reference) => request('POST', `/api/bookings/${ref(reference)}/cancel`);

// Organizer
export const listMyEvents = () => request('GET', '/api/organizer/events');
export const createEvent = (input) => request('POST', '/api/events', input);
export const updateEvent = (eventId, input) => request('PATCH', `/api/events/${id(eventId)}`, input);
export const addTier = (eventId, input) => request('POST', `/api/events/${id(eventId)}/tiers`, input);
export const publishEvent = (eventId) => request('POST', `/api/events/${id(eventId)}/publish`);
export const unpublishEvent = (eventId) => request('POST', `/api/events/${id(eventId)}/unpublish`);
export const listEventBookings = (eventId) => request('GET', `/api/organizer/events/${id(eventId)}/bookings`);

// Build 8: refunds and the waitlist
export const quoteCancel = (reference) => request('GET', `/api/bookings/${ref(reference)}/cancel-quote`);
export const listMyWaitlist = () => request('GET', '/api/waitlist');
export const joinWaitlist = ({ tierId, quantity }) => request('POST', '/api/waitlist', { tierId, quantity });
export const acceptOffer = (entryId) => request('POST', `/api/waitlist/${id(entryId)}/accept`);
export const leaveWaitlist = (entryId) => request('POST', `/api/waitlist/${id(entryId)}/leave`);

// Build 9: door staff and check-in
export const listEventStaff = (eventId) => request('GET', `/api/events/${id(eventId)}/staff`);
export const addEventStaff = (eventId, email) => request('POST', `/api/events/${id(eventId)}/staff`, { email });
export const removeEventStaff = (eventId, staffId) => request('DELETE', `/api/events/${id(eventId)}/staff/${id(staffId)}`);
export const listMyDoorEvents = () => request('GET', '/api/staff/events');
export const checkIn = ({ code, eventId }) => request('POST', '/api/checkin', { code, eventId });
