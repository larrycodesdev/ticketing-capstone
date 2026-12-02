import { Router } from './router.js';

/** Every route the server answers. Handlers only translate: rules live in services. */
export function buildRouter() {
  const router = new Router();
  router.get('/health', () => ({ body: { status: 'ok' } }));
  return router;
}
