import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pieceProgress } from '../src/lib/icons.ts';

test('a one-stroke icon draws in over the whole animation', () => {
  assert.equal(pieceProgress(0, 0, 1), 0);
  assert.equal(pieceProgress(0.5, 0, 1), 0.5);
  assert.equal(pieceProgress(1, 0, 1), 1);
});

test('strokes start one after another and all finish by the end', () => {
  const n = 4;
  assert.ok(pieceProgress(0.2, 0, n) > 0, 'first stroke has started');
  assert.equal(pieceProgress(0.2, n - 1, n), 0, 'last stroke waits');
  for (let i = 0; i < n; i++) assert.equal(pieceProgress(1, i, n), 1);
  for (let i = 0; i < n; i++) for (let p = 0; p < 1; p += 0.05) assert.ok(pieceProgress(p + 0.05, i, n) >= pieceProgress(p, i, n));
});
