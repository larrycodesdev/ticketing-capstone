// Start the web server: npm start
import { loadConfig } from './config.js';
import { buildServer } from './app.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const { server } = buildServer({
  repo: createSqliteRepository(db),
  authSecret: config.authSecret,
  publicDir: config.publicDir,
  holdMinutes: config.holdMinutes,
});

server.listen(config.port, () => {
  console.log(`Ticketing server on http://localhost:${server.address().port} (data: ${config.databasePath})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => {
    db.close();
    process.exit(0);
  }));
}
