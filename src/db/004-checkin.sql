-- Build 9: check-in at the door, and which staff may scan which event.
ALTER TABLE bookings ADD COLUMN checked_in_at TEXT;
ALTER TABLE bookings ADD COLUMN checked_in_by TEXT REFERENCES users(id);

-- An organizer assigns staff accounts to an event; staff can only scan the events they are assigned to.
CREATE TABLE event_staff (
  event_id     TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  staff_id     TEXT NOT NULL REFERENCES users(id),
  assigned_at  TEXT NOT NULL,
  PRIMARY KEY (event_id, staff_id)
);
CREATE INDEX event_staff_by_staff ON event_staff (staff_id);
