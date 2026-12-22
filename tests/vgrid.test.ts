import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibleRange } from '../src/lib/vgrid.ts';

test('top of a long grid', () => {
  assert.deepEqual(visibleRange(0, 600, 200, 4, 100), { from: 0, to: 20, padTop: 0, padBottom: 4000 });
});
test('scrolled into the middle', () => {
  assert.deepEqual(visibleRange(2000, 600, 200, 4, 100), { from: 32, to: 60, padTop: 1600, padBottom: 2000 });
});
test('short list has no padding', () => {
  assert.deepEqual(visibleRange(0, 600, 200, 4, 3), { from: 0, to: 3, padTop: 0, padBottom: 0 });
});
