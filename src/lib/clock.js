/**
 * The code asks a clock for the time instead of calling new Date() itself,
 * so tests can say "it is now 3 days before the event" and move time forward.
 */
export function systemClock() {
  return { now: () => new Date() };
}

/** A clock that only moves when told to. */
export function testClock(start = '2027-01-01T12:00:00Z') {
  let current = new Date(start).getTime();
  return {
    now: () => new Date(current),
    set(time) { current = new Date(time).getTime(); },
    advance({ days = 0, hours = 0, minutes = 0, seconds = 0, ms = 0 } = {}) {
      current += (((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000 + ms;
    },
  };
}
