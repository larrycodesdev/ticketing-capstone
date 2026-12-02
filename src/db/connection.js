/**
 * Opens the SQLite database (node:sqlite, built into Node) and brings its schema
 * up to date. Each migration runs once, in order; PRAGMA user_version remembers
 * how many have run, so an existing database file keeps its data when later
 * Builds add tables.
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const sql = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

// Append only: never edit a migration that has shipped, add a new one.
const MIGRATIONS = [
  sql('./schema.sql'), // Build 5
  sql('./002-accounts.sql'), // Build 7
  sql('./003-refunds-waitlist.sql'), // Build 8
  sql('./004-checkin.sql'), // Build 9
];

/** @param {string} file a path, or ':memory:' for a throwaway database (tests) */
export function openDatabase(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  // SQLite ignores FOREIGN KEY constraints unless this is set, on every connection.
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  migrate(db);
  return db;
}

function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  for (let version = current; version < MIGRATIONS.length; version += 1) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new Error(`Database migration ${version + 1} failed: ${error.message}`, { cause: error });
    }
  }
}
