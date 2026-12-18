import { test } from 'node:test';
import assert from 'node:assert/strict';
import { peaks, cachedPeaks } from '../src/lib/waveform.ts';

const buf = (d: Float32Array) => ({ numberOfChannels: 1, length: d.length, sampleRate: 8000, getChannelData: () => d }) as unknown as AudioBuffer;
const memStore = () => { const m = new Map<string, unknown>(); return { m, get: async (k: string) => m.get(k), set: async (k: string, v: unknown) => { m.set(k, v); } }; };

test('peaks: 1000-sample sine in 10 buckets gives 10 values, all <= 1 and > 0.9', () => {
  const d = Float32Array.from({ length: 1000 }, (_, i) => Math.sin((2 * Math.PI * i) / 50));
  const p = peaks(d, 10);
  assert.equal(p.length, 10);
  for (const v of p) { assert.ok(v <= 1); assert.ok(v > 0.9); }
});

test('peaks: silence gives all zeros; loud samples clamp to 1', () => {
  assert.deepEqual([...peaks(new Float32Array(500), 8)], new Array(8).fill(0));
  assert.deepEqual([...peaks(Float32Array.from([2, -3, 0.5, 0]), 2)], [1, 0.5]);
});

test('cachedPeaks: computes once, stores under wf:key, second call skips get()', async () => {
  const s = memStore();
  let calls = 0;
  const d = Float32Array.from({ length: 640 }, (_, i) => (i % 2 ? 0.5 : -0.25));
  const get = async () => { calls++; return buf(d); };
  const a = await cachedPeaks('t1', get, 64, s);
  assert.equal(a.length, 64);
  assert.ok(s.m.has('wf:t1'));
  const b = await cachedPeaks('t1', get, 64, s);
  assert.equal(calls, 1);
  assert.deepEqual([...b], [...a]);
});

test('cachedPeaks: a cached array of another length is recomputed; a broken store still returns peaks', async () => {
  const s = memStore();
  s.m.set('wf:t2', new Float32Array(10));
  let calls = 0;
  const get = async () => { calls++; return buf(new Float32Array(100).fill(0.3)); };
  assert.equal((await cachedPeaks('t2', get, 64, s)).length, 64);
  assert.equal(calls, 1);
  const broken = { get: async () => { throw new Error('no idb'); }, set: async () => { throw new Error('no idb'); } };
  assert.equal((await cachedPeaks('t3', get, 16, broken)).length, 16);
});
