/**
 * The HTTP layer: turns requests into handler calls and results into responses.
 * Translation only: no business rules live here.
 *
 * A handler receives { params, query, body, headers, req } and returns
 * { status?, body?, headers? }, or throws a DomainError.
 * Every error leaves as {"error":{"code","message"}}; a stack trace never does.
 */
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { DomainError } from '../domain/errors.js';
import { applySecurityHeaders } from './securityHeaders.js';

const MAX_BODY_BYTES = 1024 * 1024;

/** One place that decides the HTTP status for each error code. */
export const STATUS_BY_CODE = Object.freeze({
  VALIDATION: 400,
  BAD_JSON: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  ALREADY_CANCELLED: 409,
  ALREADY_ON_WAITLIST: 409,
  EMAIL_TAKEN: 409,
  NOT_SOLD_OUT: 409,
  EVENT_STARTED: 409,
  BOOKING_EXPIRED: 410,
  OFFER_EXPIRED: 410,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INVALID_TICKET: 400,
  WRONG_EVENT: 409,
  TICKET_CANCELLED: 409,
  ALREADY_CHECKED_IN: 409,
  RATE_LIMITED: 429,
});

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

export class HttpError extends DomainError {}

/**
 * @param {{ router: import('./router.js').Router, publicDir?: string, logger?: Console }} options
 * @returns {http.Server}
 */
export function createApp({ router, publicDir, logger = console }) {
  const root = publicDir ? path.resolve(publicDir) : null;

  return http.createServer(async (req, res) => {
    applySecurityHeaders(res);
    try {
      const url = new URL(req.url, 'http://localhost');
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      const found = router.match(method, url.pathname);

      if (found?.handler) {
        const body = await readJsonBody(req);
        const result = (await found.handler({
          params: found.params, query: url.searchParams, body, headers: req.headers, req,
        })) ?? {};
        return sendJson(res, req, result.status ?? 200, result.body ?? null, result.headers);
      }
      if (found?.allowed) {
        throw new HttpError('METHOD_NOT_ALLOWED', `${req.method} is not allowed here`, { allowed: found.allowed });
      }
      if (url.pathname === '/api' || url.pathname.startsWith('/api/') || !root) {
        throw new HttpError('NOT_FOUND', `No route for ${req.method} ${url.pathname}`);
      }
      return await serveStatic(req, res, root, url.pathname);
    } catch (error) {
      return sendError(res, req, error, logger);
    }
  });
}

async function readJsonBody(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError('PAYLOAD_TOO_LARGE', 'The request body is too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (text.trim() === '') return undefined;
  const type = req.headers['content-type'] ?? '';
  if (!/^application\/json\b/i.test(type)) {
    throw new HttpError('UNSUPPORTED_MEDIA_TYPE', 'Send the body as application/json');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError('BAD_JSON', 'The request body is not valid JSON');
  }
}

export function sendJson(res, req, status, body, headers = {}) {
  const payload = status === 204 || body === null ? '' : JSON.stringify(body);
  res.writeHead(status, {
    ...(payload ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(req.method === 'HEAD' ? undefined : payload);
}

function sendError(res, req, error, logger) {
  if (res.headersSent) {
    logger.error(error);
    res.destroy();
    return;
  }
  if (error instanceof DomainError) {
    const status = STATUS_BY_CODE[error.code] ?? 400;
    const headers = error.code === 'METHOD_NOT_ALLOWED' ? { Allow: error.details.allowed.join(', ') } : {};
    if (error.headers) Object.assign(headers, error.headers);
    const body = { error: { code: error.code, message: error.message } };
    if (error.details && error.code !== 'METHOD_NOT_ALLOWED') body.error.details = error.details;
    return sendJson(res, req, status, body, headers);
  }
  // Anything else is our bug: log it in full here, tell the client nothing about it.
  logger.error(error);
  return sendJson(res, req, 500, { error: { code: 'INTERNAL', message: 'Something went wrong on our side' } });
}

async function serveStatic(req, res, root, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    throw new HttpError('METHOD_NOT_ALLOWED', `${req.method} is not allowed here`, { allowed: ['GET', 'HEAD'] });
  }
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new HttpError('NOT_FOUND', 'Not found');
  }
  if (decoded.includes('\0')) throw new HttpError('NOT_FOUND', 'Not found');

  // Resolve against the public folder, then make sure we are still inside it.
  let filePath = path.resolve(root, `.${path.posix.normalize(`/${decoded}`)}`);
  if (filePath !== root && !filePath.startsWith(root + path.sep)) throw new HttpError('NOT_FOUND', 'Not found');

  let info = await stat(filePath).catch(() => null);
  if (info?.isDirectory()) {
    filePath = path.join(filePath, 'index.html');
    info = await stat(filePath).catch(() => null);
  }
  if (!info?.isFile()) throw new HttpError('NOT_FOUND', 'Not found');

  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': 'no-cache',
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(filePath).pipe(res);
}
