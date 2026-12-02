// Start the web server: npm start
import { loadConfig } from './config.js';
import { buildServer } from './app.js';

const config = loadConfig();
const { server } = buildServer({ publicDir: config.publicDir, holdMinutes: config.holdMinutes });

server.listen(config.port, () => {
  console.log(`Ticketing server on http://localhost:${server.address().port}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
