import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clearOf, fitsIn, headAt, hideCuts, pauseCuts, seat, stepAt } from '../src/lib/rules.ts';
import { jumpMarks } from '../src/lib/finalcheck.ts';
import { runAiEdit, aiChoicesOf } from '../src/lib/aiedit.ts';
import { renderEdit } from '../src/lib/undo.ts';
import { packById } from '../src/lib/packs.ts';

const seg = (srcS: number, srcE: number, outS: number) => ({ srcS, srcE, outS, outE: outS + srcE - srcS });
const shot = (outS: number, outE: number, more = {}) => ({ key: `${outS}`, outS, outE, layout: 'full', auto: 'full', zoom: 1, text: '', kw: '', ...more });
const edit = (segs: any[], shots: any[]) => ({ duration: shots.at(-1).outE, segs, shots, words: [], caps: [], hookEnd: 0 }) as any;
/** How much closer he is right after a moment than right before it. */
const change = (e: any, t: number, eff = (_: any) => 1) => { const at = (x: number) => e.shots.find((s: any) => x >= s.outS && x < s.outE); return Math.abs(Math.log((stepAt(hideCuts(e), t + 0.02) * eff(at(t + 0.02))) / (stepAt(hideCuts(e), t - 0.02) * eff(at(t - 0.02))))); };

test('no jump cuts: at every pause cut he is in, the framing changes', () => {
  const e = edit([seg(0, 2, 0), seg(2.6, 5, 2), seg(5.5, 9, 4.4), seg(10, 12, 7.9)], [shot(0, 4.4), shot(4.4, 9.9)]);
  assert.deepEqual(pauseCuts(e), [2, 4.4, 7.9]); for (const t of pauseCuts(e)) assert.ok(change(e, t) > 0.05, `jump at ${t}`);
  for (const [a, b] of [[1.08, 1], [1, 1.08], [1.22, 1.3], [1.14, 1.22], [1.3, 1.08]]) { // whatever the shots' own zooms are
    const z = edit([seg(0, 2, 0), seg(2.6, 4, 2), seg(5, 8, 3.4)], [shot(0, 3.4, { zoom: a, layout: 'punch' }), shot(3.4, 6.4, { zoom: b, layout: 'punch' })]); assert.ok(change(z, 3.4, (s) => s.zoom) > 0.05, `${a} to ${b}`);
  }
});
test('a cut under a graphic page, or a split with nothing taken out, needs no step', () => {
  const page = { scene: { start: 0, on: 'page', graphic: { kind: 'idea', icon: 'star', text: 'a', at: 0 } } };
  assert.equal(hideCuts(edit([seg(0, 2, 0), seg(3, 5, 2)], [shot(0, 4, page)])).length, 1); assert.equal(hideCuts(edit([seg(0, 2, 0), seg(2, 5, 2)], [shot(0, 5)])).length, 1);
});
test('framing: the whole head shows, the window stays filled, and a small window lowers the zoom', () => {
  const r = { x: 0, y: 0, w: 1080, h: 1920 }, f = { x: 0.5, y: 0.2, h: 0.2 }, X = { dx: -270, dy: -400, dw: 1620, dh: 2880 }, s = seat(X, r, f), h = headAt(s, f)!;
  assert.ok(headAt(X, f)!.top < 0 && h.top >= s.dy, 'the hair was cut off'); assert.ok(s.dy <= 0 && s.dy + s.dh >= 1920);
  const thin = { x: 0, y: 900, w: 1080, h: 500 }, z = fitsIn(1.4, 500, 1920, f), t = headAt(seat({ dx: 0, dy: 700, dw: 1080 * z, dh: 1920 * z }, thin, f), f)!; assert.equal(z, 1); assert.ok(t.chin <= 1400, 'the chin is cut off');
  assert.deepEqual(seat(X, r, { x: 0.5, y: 0.2 }), X, 'a face that was never measured changes nothing');
});
test('no caption on the face: under the chin when there is room above the apps\' buttons, else over the hair', () => {
  const h = { top: 700, brow: 900, chin: 1300, left: 0, right: 1 };
  assert.equal(clearOf(1500, 40, h, 1920, 1600), 1500); const under = clearOf(1200, 40, h, 1920, 1600); assert.ok(under - 40 > 1300 && under + 40 <= 1600);
  const over = clearOf(1500, 40, { ...h, chin: 1580 }, 1920, 1600); assert.ok(over + 40 < 700); assert.equal(clearOf(1200, 40, null, 1920, 1600), 1200);
});
test('every generated edit follows the rules, with effects off too; an older edit is only told about its jumps', () => {
  const words = 'Here is a small thing nobody told you about yet. And here is why it matters so much to all of us today.'.split(' ').map((w, i) => ({ w, s: i * 0.3 + (i > 9 ? 1.5 : 0), e: i * 0.3 + 0.28 + (i > 9 ? 1.5 : 0) }));
  const p = { words, srcDur: words.at(-1)!.e + 0.4, seed: 3, face: { x: 0.5, y: 0.3, h: 0.2 }, aspect: '9:16', packId: 'mint', autoPackId: 'mint', captions: true, brolls: [] } as any, c = aiChoicesOf(p);
  for (const effects of [true, false]) for (const director of ['smart', 'claude'] as const) { const q = runAiEdit(p, { ...c, effects, director, face: { x: 0.4, y: 0.3 } }, []), e = renderEdit(q, packById('mint')); assert.ok(e.hide && pauseCuts(e).length > 0); assert.equal(q.face.h, 0.2, 'moving the frame keeps the face size'); assert.equal(jumpMarks(e).length, 0); }
  assert.equal(jumpMarks(edit([seg(0, 2, 0), seg(3, 5, 2)], [shot(0, 4)])).length, 1);
});
