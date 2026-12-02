/**
 * Accounts: sign up, log in, and turn a token back into a user.
 * Passwords are stored only as scrypt hashes and never returned, logged or put in a token.
 */
import { DomainError, ErrorCode } from '../domain/errors.js';
import { newId } from '../domain/ids.js';
import { requireText, optionalText } from '../domain/validation.js';
import { hashPassword, verifyPassword, DUMMY_HASH } from '../lib/password.js';
import { signToken, verifyToken } from '../lib/token.js';

export const ROLES = Object.freeze(['attendee', 'organizer', 'staff']);
export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 200;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const invalid = (message, field) => new DomainError(ErrorCode.VALIDATION, message, { field });
const badLogin = () => new DomainError('INVALID_CREDENTIALS', 'The email or password is wrong'); // same for both cases

/** What the outside world may see of a user. Never the password hash. */
export const publicUser = (user) => ({ id: user.id, email: user.email, name: user.name, role: user.role });

export function createAuthService({ repo, secret, tokenTtlSeconds = 12 * 60 * 60, now = () => new Date() }) {
  const issue = (user) => ({
    token: signToken({ sub: user.id, role: user.role }, secret, { ttlSeconds: tokenTtlSeconds, now: now() }),
    user: publicUser(user),
  });

  return {
    async signup({ email, password, role = 'attendee', name } = {}) {
      const cleanEmail = requireText(email, 'email', { maxLength: 254 }).toLowerCase();
      if (!EMAIL.test(cleanEmail)) throw invalid('Enter a valid email address', 'email');
      if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        throw invalid(`The password must be at least ${MIN_PASSWORD_LENGTH} characters`, 'password');
      }
      if (password.length > MAX_PASSWORD_LENGTH) throw invalid(`The password must be at most ${MAX_PASSWORD_LENGTH} characters`, 'password');
      if (!ROLES.includes(role)) throw invalid(`role must be one of: ${ROLES.join(', ')}`, 'role');
      const cleanName = optionalText(name, 'name', { maxLength: 100 });

      if (await repo.getUserByEmail(cleanEmail)) throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
      const user = {
        id: newId(), email: cleanEmail, name: cleanName, role, passwordHash: await hashPassword(password), createdAt: now().toISOString(),
      };
      try {
        await repo.insertUser(user);
      } catch (error) {
        // Two signups with the same email at the same moment: the UNIQUE constraint decides.
        if (/UNIQUE constraint failed: users\.email/.test(error.message)) {
          throw new DomainError('EMAIL_TAKEN', 'An account with this email already exists');
        }
        throw error;
      }
      return issue(user);
    },

    async login({ email, password } = {}) {
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const user = cleanEmail ? await repo.getUserByEmail(cleanEmail) : null;
      // Check a password even when the email is unknown, so the reply takes the same time
      // and nobody can tell which emails have accounts.
      const ok = await verifyPassword(typeof password === 'string' ? password : '', user?.passwordHash ?? DUMMY_HASH);
      if (!user || !user.passwordHash || !ok) throw badLogin();
      return issue(user);
    },

    /** Token -> the current user from the database, or UNAUTHENTICATED. */
    async authenticate(token) {
      const claims = verifyToken(token, secret, { now: now() });
      const user = claims && (await repo.getUser(claims.sub));
      if (!user) throw new DomainError(ErrorCode.UNAUTHENTICATED, 'Log in to continue');
      return publicUser(user); // the role comes from the database, not from the token
    },
  };
}
