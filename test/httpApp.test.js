import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createApp } from '../src/http/app.js';
import { buildRouter } from '../src/http/routes.js';
import { loadConfig } from '../src/config.js';
import { listen, quietLogger } from './helpers.js';

const logger = quietLogger();
let server;

before(async () => {
  const router = buildRouter();
  router.post('/api/echo', ({ body }) => ({ status: 201, body }));
  router.get('/api/boom', () => { throw new Error('secret internal detail'); });
  server = await listen(createApp({ router, publicDir: loadConfig({ AUTH_SECRET: 'x'.repeat(32), TICKET_SECRET: 'y'.repeat(32) }).publicDir, logger }));
});
after(() => server.close());

/** Raw request, so paths like /../ are sent exactly as written (fetch would clean them). */
function rawGet(path) {
  const { port } = new URL(server.base);
  return new Promise((resolve, reject) => {
    const socket = net.connect(Number(port), '127.0.0.1', () => {
      socket.write(`GET ${path} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
    });
    let data = '';
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('end', () => resolve({ status: Number(data.split(' ')[1]), text: data }));
    socket.on('error', reject);
  });
}

test('GET /health returns {"status":"ok"}', async () => {
  const res = await fetch(`${server.base}/health`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.deepEqual(await res.json(), { status: 'ok' });
});

test('HEAD /health has the headers but no body', async () => {
  const res = await fetch(`${server.base}/health`, { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.equal(await res.text(), '');
});

test('an unknown /api path is a JSON 404 in the error shape', async () => {
  const res = await fetch(`${server.base}/api/nothing-here`);
  assert.equal(res.status, 404);
  assert.deepEqual(Object.keys((await res.json()).error), ['code', 'message']);
});

test('the wrong method is a 405 with an Allow header', async () => {
  const res = await fetch(`${server.base}/health`, { method: 'POST' });
  assert.equal(res.status, 405);
  assert.equal(res.headers.get('allow'), 'GET');
  assert.equal((await res.json()).error.code, 'METHOD_NOT_ALLOWED');
});

test('bad JSON is a JSON 400', async () => {
  const res = await fetch(`${server.base}/api/echo`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"title": ',
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'BAD_JSON');
});

test('good JSON reaches the handler', async () => {
  const res = await fetch(`${server.base}/api/echo`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"a":1}',
  });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { a: 1 });
});

test('an unexpected error is a 500 with no stack trace or detail', async () => {
  const res = await fetch(`${server.base}/api/boom`);
  const text = await res.text();
  assert.equal(res.status, 500);
  assert.deepEqual(JSON.parse(text), { error: { code: 'INTERNAL', message: 'Something went wrong on our side' } });
  assert.doesNotMatch(text, /secret|at |\.js/);
  assert.equal(logger.errors.length, 1, 'the real error is logged on the server');
});

test('static files are served from public/', async () => {
  const res = await fetch(`${server.base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.match(await res.text(), /<h1 class="page-title">What's on<\/h1>/);
});

test('a missing static file is 404', async () => {
  assert.equal((await fetch(`${server.base}/nope.html`)).status, 404);
});

for (const path of [
  '/../package.json', '/../../etc/passwd', '/%2e%2e/package.json', '/%2e%2e%2fpackage.json',
  '/..%2fsrc%2fconfig.js', '/x/%2e%2e/%2e%2e/package.json', '/%00', '/%E0%A4%A',
]) {
  test(`a path cannot escape public/: ${path}`, async () => {
    const res = await rawGet(path);
    assert.ok([400, 404].includes(res.status), `got ${res.status}`);
    assert.doesNotMatch(res.text, /"name":\s*"ticketing-capstone"|loadConfig|root:/);
  });
}
