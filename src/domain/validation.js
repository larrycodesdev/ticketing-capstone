import { DomainError, ErrorCode } from './errors.js';

const fail = (message, details) => {
  throw new DomainError(ErrorCode.VALIDATION, message, details);
};

/** A non-empty string after trimming. Returns the trimmed value. */
export function requireText(value, field, { maxLength = 200 } = {}) {
  if (typeof value !== 'string' || value.trim() === '') fail(`${field} is required`, { field });
  const text = value.trim();
  if (text.length > maxLength) fail(`${field} must be at most ${maxLength} characters`, { field });
  return text;
}

/** Same as requireText, but undefined/null/'' are allowed and become null. */
export function optionalText(value, field, options) {
  if (value === undefined || value === null || value === '') return null;
  return requireText(value, field, options);
}

/** A whole number in [min, max]. Rejects strings, NaN, Infinity and fractions. */
export function requireInteger(value, field, { min = -Infinity, max = Infinity } = {}) {
  if (!Number.isSafeInteger(value)) fail(`${field} must be a whole number`, { field });
  if (value < min) fail(`${field} must be at least ${min}`, { field });
  if (value > max) fail(`${field} must be at most ${max}`, { field });
  return value;
}

/** A real date given as an ISO string. Returns it normalised with toISOString(). */
export function requireIsoDate(value, field) {
  if (typeof value !== 'string' || value.trim() === '') fail(`${field} must be an ISO date string`, { field });
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) fail(`${field} is not a real date`, { field });
  // new Date('2026-02-31') rolls over to 3 March; catch that for date-only input.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (dateOnly) {
    const [, y, m, d] = dateOnly.map(Number);
    if (date.getUTCFullYear() !== y || date.getUTCMonth() + 1 !== m || date.getUTCDate() !== d) {
      fail(`${field} is not a real date`, { field });
    }
  }
  return date.toISOString();
}
