/**
 * Authentication (who are you?) and authorization (are you allowed?) for routes.
 * Every check happens on the server; hiding a button in the page is only a convenience.
 */
import { DomainError, ErrorCode } from '../domain/errors.js';

export function bearerToken(headers) {
  const match = /^Bearer\s+(\S+)$/i.exec(headers.authorization ?? '');
  return match ? match[1] : null;
}

export function createGuards(authService) {
  /** 401 UNAUTHENTICATED unless the request carries a valid, unexpired token for a real user. */
  async function requireUser({ headers }) {
    const token = bearerToken(headers);
    if (!token) throw new DomainError(ErrorCode.UNAUTHENTICATED, 'Log in to continue');
    return authService.authenticate(token);
  }

  /** The user if logged in, null if not; a bad token still fails. */
  async function optionalUser({ headers }) {
    return bearerToken(headers) ? requireUser({ headers }) : null;
  }

  /** 403 FORBIDDEN unless the user has one of the roles. */
  async function requireRole(request, ...roles) {
    const user = await requireUser(request);
    if (!roles.includes(user.role)) {
      throw new DomainError(ErrorCode.FORBIDDEN, `Only ${roles.join(' or ')} accounts can do this`);
    }
    return user;
  }

  return { requireUser, optionalUser, requireRole };
}
