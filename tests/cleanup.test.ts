import { test } from 'node:test';
import assert from 'node:assert/strict';

// Web Audio is not in Node: a minimal AudioBuffer (as in overlay.test.ts).
class FakeAB {
  length: number; numberOfChannels: number; sampleRate: number; ch: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) { this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate; this.ch = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); }
  getChannelData(c: number) { return this.ch[c]; }
}
(globalThis as any).AudioBuffer = FakeAB;
const { noiseGate } = await import('../src/lib/cleanup.ts');

const db = (d: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += d[i] * d[i]; return 10 * Math.log10(s / (b - a) || 1e-20); };

test('noiseGate keeps a tone within 1 dB and turns quiet noise down 25 dB, never to silence (R37)', () => {
  const sr = 48000, n = sr * 3;
  const buf = new FakeAB({ length: n, numberOfChannels: 2, sampleRate: sr });
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed / 2 ** 32 - 0.5) * 0.004; }; // ±0.002, peaks about -54 dBFS
  for (let i = 0; i < n; i++) {
    const v = i >= sr && i < 2 * sr ? 0.3 * Math.sin((2 * Math.PI * 220 * i) / sr) : noise();
    buf.ch[0][i] = v; buf.ch[1][i] = v;
  }
  const before = { quiet: db(buf.ch[0], 0, sr), tone: db(buf.ch[0], sr + 4800, 2 * sr - 4800) };
  assert.ok(before.quiet > -62 && before.quiet < -55, `fixture noise is ${before.quiet.toFixed(1)} dB`);
  const out = noiseGate(buf as unknown as AudioBuffer) as unknown as FakeAB;
  for (const c of [0, 1]) {
    assert.ok(Math.abs(db(out.ch[c], sr + 4800, 2 * sr - 4800) - before.tone) < 1, 'tone RMS within 1 dB');
    assert.ok(Math.abs(db(out.ch[c], 0, sr) - (before.quiet - 25)) < 1, 'leading noise about 25 dB down');
    const tail = db(out.ch[c], 2 * sr + 0.75 * sr, n), orig = db(buf.ch[c], 2 * sr + 0.75 * sr, n);
    assert.ok(Math.abs(tail - (orig - 25)) < 1, `trailing noise about 25 dB down after hold + release (${(tail - orig).toFixed(1)} dB)`);
    assert.ok(Math.abs(db(out.ch[c], 2 * sr + 0.01 * sr, 2 * sr + 0.04 * sr) - db(buf.ch[c], 2 * sr + 0.01 * sr, 2 * sr + 0.04 * sr)) < 1, 'the hold keeps the gate open just after the tone');
  }
  assert.notEqual(out, buf, 'a new buffer');
});
