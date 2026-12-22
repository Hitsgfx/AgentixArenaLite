import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quietRanges } from '../src/lib/waveform.ts';
import { cutPauses, srcToOut } from '../src/lib/style.ts';
import { aiSegs } from '../src/lib/aiedit.ts';

const SR = 16000;
/** A voice (loud tone) over room noise, silent everywhere outside the given ranges. */
function voice(dur: number, talk: [number, number][], room = 0.001): Float32Array {
  const a = new Float32Array(dur * SR);
  for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] = (i % 2 ? room : -room) + (talk.some(([s, e]) => t >= s && t < e) ? 0.3 * Math.sin(t * 1400) : 0); }
  return a;
}
const talk: [number, number][] = [[0.64, 2], [2.2, 4], [5, 7], [7.9, 9]];
const near = (a: number, b: number) => Math.abs(a - b) < 0.03;

test('quietRanges finds the real pauses, in a quiet room and a noisy one', () => {
  for (const room of [0, 0.001, 0.01]) {
    const q = quietRanges(voice(10, talk, room), SR);
    assert.deepEqual(q.map(([a, b]) => [near(a, 0) || a, near(b, 0.64) || b])[0], [true, true]);
    assert.equal(q.length, 5);
    assert.ok(near(q[2][0], 4) && near(q[2][1], 5) && near(q[4][1], 10));
  }
  assert.deepEqual(quietRanges(voice(4, [[0, 4]]), SR), []); // nobody pauses: nothing to cut
  assert.deepEqual(quietRanges(new Float32Array(0), SR), []);
});

test('pause cuts keep every bit of the voice when the word times run late', () => {
  const quiet = quietRanges(voice(10, talk), SR);
  const late = [[0.95, 2.1], [2.5, 4.2], [5.4, 7.1], [8.3, 9.1]].map(([s, e], i) => ({ w: `w${i}`, s, e }));
  const segs = cutPauses(late, 10, quiet), kept = (t: number) => segs.some((g) => t >= g.srcS && t <= g.srcE);
  for (const [s, e] of talk) for (let t = s; t < e; t += 0.01) assert.ok(kept(t), `voice at ${t.toFixed(2)} s was cut`);
  assert.ok(segs.length === 3 && !kept(0.2) && !kept(4.5) && !kept(7.45) && !kept(9.6)); // the long pauses go, the short one (2.0-2.2) stays
  assert.ok(near(segs[1].srcS, 5 - 0.12) && near(segs[0].srcE, 4 + 0.12));
  segs.forEach((g, i) => assert.ok(Math.abs(g.outS - (i ? segs[i - 1].outE : 0)) < 1e-9 && Math.abs(g.outE - g.outS - (g.srcE - g.srcS)) < 1e-9));
});

test('a word whose late time falls inside a pause keeps its caption', () => {
  const words = [{ w: 'a', s: 0.7, e: 1 }, { w: 'late', s: 4.4, e: 4.45 }, { w: 'b', s: 5.2, e: 6 }];
  const segs = cutPauses(words, 10, quietRanges(voice(10, talk), SR));
  for (const w of words) assert.notEqual(srcToOut(segs, w.s), null, w.w);
});

test('the AI edit cuts by the measured silence, and by the words only when there is none', () => {
  const words = [{ w: 'a', s: 1, e: 2 }, { w: 'b', s: 5.4, e: 7 }], quiet = quietRanges(voice(10, talk), SR);
  assert.deepEqual(aiSegs({ words, srcDur: 10, quiet }, true), cutPauses(words, 10, quiet));
  assert.deepEqual(aiSegs({ words, srcDur: 10 }, true), cutPauses(words, 10));
  assert.deepEqual(aiSegs({ words, srcDur: 10, quiet: [] }, true).map((g) => [g.srcS, g.srcE]), [[0, 10]]); // measured, and nobody pauses
});
