import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Queue } from '../src/domain/waitlistQueue.js';

test('first in, first out', () => {
  const queue = new Queue();
  queue.enqueue('A');
  queue.enqueue('B');
  queue.enqueue('C');
  assert.equal(queue.size, 3);
  assert.equal(queue.peek(), 'A');
  assert.equal(queue.dequeue(), 'A');
  assert.equal(queue.dequeue(), 'B');
  assert.equal(queue.size, 1);
  assert.deepEqual(queue.toArray(), ['C']);
});

test('an empty queue returns undefined and can be reused', () => {
  const queue = new Queue();
  assert.equal(queue.dequeue(), undefined);
  assert.equal(queue.peek(), undefined);
  queue.enqueue(1);
  queue.dequeue();
  assert.ok(queue.isEmpty());
  queue.enqueue(2);
  assert.deepEqual(queue.toArray(), [2]);
  assert.equal(queue.peek(), 2);
});

test('the internals are private', () => {
  const queue = new Queue();
  queue.enqueue(1);
  assert.deepEqual(Object.keys(queue), []);
  assert.throws(() => { queue.size = 99; }, TypeError);
});
