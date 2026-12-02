import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSort } from '../src/domain/sorting.js';

const ascending = (a, b) => a - b;

test('sorts numbers', () => {
  assert.deepEqual(mergeSort([5, 3, 9, 1, 3, 7, 2, 8, 6, 4, 0], ascending), [0, 1, 2, 3, 3, 4, 5, 6, 7, 8, 9]);
});

test('empty list and one item', () => {
  assert.deepEqual(mergeSort([], ascending), []);
  assert.deepEqual(mergeSort([42], ascending), [42]);
});

test('returns a new array and leaves the input unchanged', () => {
  const input = [3, 1, 2];
  const output = mergeSort(input, ascending);
  assert.deepEqual(input, [3, 1, 2]);
  assert.notEqual(output, input);
  const one = [1];
  assert.notEqual(mergeSort(one, ascending), one, 'even a one-item list is copied');
});

test('is stable: equal items keep their original order', () => {
  const people = [
    { name: 'Ada', age: 30 }, { name: 'Bayo', age: 25 }, { name: 'Chidi', age: 30 },
    { name: 'Dayo', age: 25 }, { name: 'Efe', age: 30 }, { name: 'Funmi', age: 25 },
  ];
  const sorted = mergeSort(people, (a, b) => a.age - b.age);
  assert.deepEqual(sorted.map((p) => p.name), ['Bayo', 'Dayo', 'Funmi', 'Ada', 'Chidi', 'Efe']);
});

test('matches a reference sort on many random lists, odd and even lengths', () => {
  for (let length = 0; length < 70; length += 1) {
    const list = Array.from({ length }, (_, i) => ({ key: Math.floor(Math.random() * 5), at: i }));
    const sorted = mergeSort(list, (a, b) => a.key - b.key);
    for (let i = 1; i < sorted.length; i += 1) {
      const [a, b] = [sorted[i - 1], sorted[i]];
      assert.ok(a.key < b.key || (a.key === b.key && a.at < b.at), `out of order at ${i} for length ${length}`);
    }
    assert.equal(sorted.length, length);
  }
});

test('does not call Array.prototype.sort', () => {
  const original = Array.prototype.sort;
  Array.prototype.sort = () => { throw new Error('Array.prototype.sort was called'); };
  try {
    assert.deepEqual(mergeSort([2, 1], ascending), [1, 2]);
  } finally {
    Array.prototype.sort = original;
  }
});

test('rejects bad arguments', () => {
  assert.throws(() => mergeSort('abc', ascending), TypeError);
  assert.throws(() => mergeSort([1, 2]), TypeError);
});
