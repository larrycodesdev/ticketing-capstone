/**
 * The one error type the domain throws. `code` is for programs (later mapped to
 * HTTP status codes); `message` is for people.
 */
export class DomainError extends Error {
  /**
   * @param {string} code    machine-readable, e.g. 'SOLD_OUT'
   * @param {string} message human-readable explanation
   * @param {object} [details] extra facts, e.g. { seatsLeft: 1 }
   */
  constructor(code, message, details) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

/** Every code the domain uses, so a typo is a ReferenceError instead of a silent new code. */
export const ErrorCode = Object.freeze({
  VALIDATION: 'VALIDATION',
  NOT_FOUND: 'NOT_FOUND',
  SOLD_OUT: 'SOLD_OUT',
  ALREADY_CANCELLED: 'ALREADY_CANCELLED',
  ALREADY_ON_WAITLIST: 'ALREADY_ON_WAITLIST',
  INVALID_STATE: 'INVALID_STATE',
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  FORBIDDEN: 'FORBIDDEN',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  PAYMENT_DECLINED: 'PAYMENT_DECLINED',
});
