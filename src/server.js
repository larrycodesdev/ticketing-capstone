// Start the web server: npm start
import { loadConfig } from './config.js';
import { createApp } from './http/app.js';
import { buildRouter } from './http/routes.js';

const config = loadConfig();
const server = createApp({ router: buildRouter(), publicDir: config.publicDir });

server.listen(config.port, () => {
  console.log(`Ticketing server on http://localhost:${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
