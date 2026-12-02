// Map.get versus Array.find for finding a booking by reference. Run: npm run benchmark
// Try doubling BOOKINGS: which time grows, and which stays flat?
import { performance } from 'node:perf_hooks';
import { randomInt } from 'node:crypto';
import { newReference } from '../src/domain/ids.js';

const BOOKINGS = 100_000;
const LOOKUPS = 500;

const bookings = [];
const byReference = new Map();
while (bookings.length < BOOKINGS) {
  const booking = { reference: newReference(), quantity: 1 };
  if (byReference.has(booking.reference)) continue; // keep references unique
  bookings.push(booking);
  byReference.set(booking.reference, booking);
}

// Look up references spread across the whole list, the same ones for both methods.
const wanted = Array.from({ length: LOOKUPS }, () => bookings[randomInt(BOOKINGS)].reference);

function time(label, find) {
  find(wanted[0]); // warm up, so the first-call compile cost is not counted
  const start = performance.now();
  let hits = 0;
  for (const reference of wanted) if (find(reference)) hits += 1;
  const ms = performance.now() - start;
  if (hits !== LOOKUPS) throw new Error(`${label} found ${hits} of ${LOOKUPS}`);
  return ms;
}

const arrayMs = time('Array.find', (ref) => bookings.find((b) => b.reference === ref));
const mapMs = time('Map.get', (ref) => byReference.get(ref));

console.log(`${LOOKUPS} lookups among ${BOOKINGS.toLocaleString()} bookings`);
console.log(`  Array.find  O(n) per lookup: ${arrayMs.toFixed(2)} ms`);
console.log(`  Map.get     O(1) per lookup: ${mapMs.toFixed(3)} ms`);
console.log(`  Map.get was about ${Math.round(arrayMs / mapMs).toLocaleString()} times faster`);
