import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STATES, canTransition, assertTransition, isFinal } from '../src/domain/bookingStateMachine.js';

const ALLOWED = new Set([
  'pending->paid', 'pending->cancelled',
  'paid->checked_in', 'paid->refunded', 'paid->cancelled',
]);

// Every pair of states, including staying in the same state: 5 x 5 = 25 checks.
for (const from of STATES) {
  for (const to of STATES) {
    const move = `${from}->${to}`;
    if (ALLOWED.has(move)) {
      test(`allowed: ${move}`, () => {
        assert.equal(canTransition(from, to), true);
        assert.equal(assertTransition(from, to), to);
      });
    } else {
      test(`refused: ${move}`, () => {
        assert.equal(canTransition(from, to), false);
        assert.throws(() => assertTransition(from, to), (e) => e.code === 'INVALID_TRANSITION');
      });
    }
  }
}

test('paying a cancelled booking is refused', () => {
  assert.throws(() => assertTransition('cancelled', 'paid'), (e) => e.code === 'INVALID_TRANSITION');
});

test('cancelled, refunded and checked_in are final', () => {
  assert.deepEqual(STATES.filter(isFinal), ['cancelled', 'refunded', 'checked_in']);
});

test('unknown states are refused, including Object properties', () => {
  assert.equal(canTransition('teleported', 'paid'), false);
  assert.equal(canTransition('toString', 'paid'), false);
  assert.throws(() => assertTransition('pending', 'teleported'), (e) => e.code === 'INVALID_TRANSITION');
});
