import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASPECTS } from '../src/lib/packs.ts';

test('1:1 is 1080x1080', () => assert.deepEqual(ASPECTS['1:1'], { w: 1080, h: 1080 }));
