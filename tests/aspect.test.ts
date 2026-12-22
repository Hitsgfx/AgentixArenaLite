import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASPECTS } from '../src/lib/packs.ts';

test('1:1 is 1080x1080', () => assert.deepEqual(ASPECTS['1:1'], { w: 1080, h: 1080 }));

test('an upright raw video makes 9:16, 4:5 and 1:1, never a stretched 16:9; a wide one makes all four', async () => {
  const { canMake } = await import('../src/lib/packs.ts');
  assert.deepEqual((['9:16', '4:5', '1:1', '16:9'] as const).map((a) => canMake(a, 1080, 1920)), [true, true, true, false]);
  assert.deepEqual((['9:16', '4:5', '1:1', '16:9'] as const).map((a) => canMake(a, 1920, 1080)), [true, true, true, true]);
});
