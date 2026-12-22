import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tensor, WhisperForConditionalGeneration } from '@huggingface/transformers';
import { onTime, settle } from '../src/lib/wordtime.ts';

// What the model hands the library: one row of attention per token it reads. Reading token k it listens to the word it writes next, k + 1.
// Two start tokens, then <0.00>, "one", "two", "three" and <end>; "one" is said at 0-10, "two" at 10-20, "three" at 20-30 (steps of 20 ms).
const FRAMES = 30, SKIP = 2;
const heardWhileReading = [0, 0, 0, 10, 20, 29]; // start, start, <0.00> -> one, one -> two, two -> three, three -> end
const outputs = () => ({
  sequences: new Tensor('int64', new BigInt64Array(7), [1, 7]),
  cross_attentions: heardWhileReading.map((from) => [new Tensor('float32', Float32Array.from({ length: FRAMES }, (_, f) => (f >= from && f < from + 10 ? 1 : 0.01) + f * 1e-5), [1, 1, 1, FRAMES])]),
});
const model = { config: { median_filter_width: 1, decoder_layers: 1 } };
const stamp = () => { const t = (WhisperForConditionalGeneration.prototype as any)._extract_token_timestamps.call(model, outputs(), [[0, 0]], FRAMES, 0.02, SKIP); return t; };
const near = (a: number, b: number) => Math.abs(a - b) <= 0.041;

test('the caption library stamps a word with the moment the next one starts; onTime puts it back', () => {
  // if this half fails after an upgrade, the library fixed it: remove onTime from whisper.worker.ts
  const late = [...stamp().data] as number[];
  assert.ok(near(late[3], 0.2) && near(late[4], 0.4), `library: ${late}`);
  const [one, two, three] = [...onTime(stamp(), SKIP).data].slice(3) as number[];
  assert.ok(near(one, 0) && near(two, 0.2) && near(three, 0.4), `fixed: ${[one, two, three]}`);
});

test('a word after a pause starts when the voice does, and the one before it ends there', () => {
  const words = [{ w: 'up?', s: 1, e: 1.6 }, { w: 'Or', s: 1.6, e: 2.4 }, { w: 'not', s: 2.4, e: 2.8 }];
  assert.deepEqual(settle(words, [[0, 0.5], [1.5, 2.1]]), [{ w: 'up?', s: 1, e: 1.5 }, { w: 'Or', s: 2.1, e: 2.4 }, { w: 'not', s: 2.4, e: 2.8 }]);
  assert.deepEqual(settle([{ w: 'Hi', s: 0, e: 0.9 }], [[0, 0.64]]), [{ w: 'Hi', s: 0.64, e: 0.9 }]);
});

test('settle leaves words alone when there is no pause, and never turns one inside out or out of order', () => {
  const words = [{ w: 'a', s: 0, e: 0.3 }, { w: 'b', s: 0.3, e: 0.6 }];
  assert.deepEqual(settle(words, []), words);
  const odd = settle([{ w: 'a', s: 0.2, e: 0.4 }, { w: 'b', s: 0.4, e: 0.45 }, { w: 'c', s: 0.45, e: 1.4 }], [[0.1, 1]]);
  odd.forEach((w, i) => assert.ok(w.e > w.s && (!i || w.s >= odd[i - 1].s), JSON.stringify(odd)));
});
