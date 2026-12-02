// Start the web server: npm start
import { loadConfig } from './config.js';
import { buildServer } from './app.js';
import { openDatabase } from './db/connection.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { startMaintenance } from './jobs/maintenance.js';

const config = loadConfig();
const db = openDatabase(config.databasePath);
const { server, bookingService, waitlistService } = buildServer({
  repo: createSqliteRepository(db),
  authSecret: config.authSecret,
  ticketSecret: config.ticketSecret,
  publicDir: config.publicDir,
  holdMinutes: config.holdMinutes,
  offerMinutes: config.offerMinutes,
});
const maintenance = startMaintenance({ bookingService, waitlistService }, { intervalMs: config.maintenanceSeconds * 1000 });

server.listen(config.port, () => {
  console.log(`Ticketing server on http://localhost:${server.address().port} (data: ${config.databasePath})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => {
    maintenance.stop();
    db.close();
    process.exit(0);
  }));
}
