-- Build 7: real accounts. Existing users rows (bare ids from Build 5) keep working but cannot log in.
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN name TEXT;
CREATE INDEX events_organizer ON events (organizer_id);
