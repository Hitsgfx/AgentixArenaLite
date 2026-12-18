import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withTimeout } from '../src/lib/timeout.ts';

test('passes a fast answer through', async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
});
test('rejects when the answer never comes', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timeout/);
});
test('passes an error through unchanged', async () => {
  await assert.rejects(withTimeout(Promise.reject(new Error('boom')), 50), /boom/);
});
