/**
 * Merge sort, written by hand (no Array.prototype.sort).
 *
 * - Stable: when compare(a, b) === 0, a stays before b if it was before b.
 * - Pure: returns a NEW array and never touches `items`.
 * - O(n log n) time in every case, O(n) extra space.
 *
 * @template T
 * @param {T[]} items
 * @param {(a: T, b: T) => number} compare negative if a goes first, positive if b goes first, 0 if equal
 * @returns {T[]}
 */
export function mergeSort(items, compare) {
  if (!Array.isArray(items)) throw new TypeError('mergeSort: items must be an array');
  if (typeof compare !== 'function') throw new TypeError('mergeSort: compare must be a function');

  // Work on a copy, bottom-up: merge runs of width 1, 2, 4, ... between two buffers.
  let source = items.slice();
  let target = new Array(source.length);

  for (let width = 1; width < source.length; width *= 2) {
    for (let start = 0; start < source.length; start += 2 * width) {
      const middle = Math.min(start + width, source.length);
      const end = Math.min(start + 2 * width, source.length);
      merge(source, target, start, middle, end, compare);
    }
    [source, target] = [target, source];
  }
  return source;
}

function merge(source, target, start, middle, end, compare) {
  let left = start;
  let right = middle;
  let out = start;
  while (left < middle && right < end) {
    // "<= 0" takes from the left run on a tie: that is what makes the sort stable.
    if (compare(source[left], source[right]) <= 0) target[out++] = source[left++];
    else target[out++] = source[right++];
  }
  while (left < middle) target[out++] = source[left++];
  while (right < end) target[out++] = source[right++];
}
