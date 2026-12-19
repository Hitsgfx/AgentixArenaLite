import { test } from 'node:test';
import assert from 'node:assert/strict';
import { covers, dropPlanClips, planClips, planEdit, planNeeds, readPlan, toOut, type Plan } from '../src/lib/director.ts';
import { buildEdit, cutPauses } from '../src/lib/style.ts';
import { packById } from '../src/lib/packs.ts';
import { autoBroll } from '../src/lib/automatch.ts';
import { defaultTimeline } from '../src/lib/tracks.ts';
import { applySnap, changedKeys, renderEdit, snapOf } from '../src/lib/undo.ts';
import { parseClipName } from '../src/lib/brollname.ts';
import { linkRow } from '../src/lib/librefresh.ts';
import { runAiEdit, AI_DEFAULTS } from '../src/lib/aiedit.ts';
import { sfxEvents } from '../src/lib/sound.ts';
import { fromHit, loudest } from '../src/lib/plansound.ts';

// ten words, with a two-second pause between the fifth and the sixth
const words = 'open the app and look now type the prompt here'.split(' ').map((w, i) => ({ w, s: i * 0.5 + (i > 4 ? 2 : 0), e: i * 0.5 + (i > 4 ? 2 : 0) + 0.4 }));
const plan = (): Plan => ({ name: 'T', end: 7, scenes: [
  { start: 0, on: 'face', title: { lines: [{ text: 'OPEN', at: 0.5, mark: 1 }] } },
  { start: 2, on: 'page', phone: { name: 'App', type: [{ text: '/go', at: 4.5, to: 5 }], send: 5.2 } },
  { start: 5.5, on: 'clip', clip: 'hands.mp4' },
], sounds: [{ at: 0.5, file: 'Pen.wav' }, { at: 4.5, fx: 'pop' }] });
const proj = (over = {}) => ({ id: 'p', words, srcDur: 7, seed: 1, packId: 'career', autoPackId: 'career', capStyle: 'auto', aspect: '9:16', face: { x: 0.5, y: 0.3 }, captions: true, shotEdits: {}, brolls: [], ...over }) as any;
const row = linkRow({ id: 'r1', name: 'hands.mp4' }, 'B-Rolls')!;
const loaded = (): Plan => ({ ...plan(), clips: { 'hands.mp4': row } });

test('moments stay on their words when a pause is cut', () => {
  const segs = cutPauses(words, 7), e = planEdit(buildEdit(words, 7, packById('career'), 1, { segs }), plan());
  const typed = e.words.find((w) => w.w === 'now')!; // spoken at 4.5 s of the raw video, after the cut pause
  assert.ok(segs.length > 1 && typed.s < 4);
  assert.ok(Math.abs(e.shots[1].scene!.phone!.type![0].at - typed.s) < 1e-6);
  assert.deepEqual([e.shots[0].outS, e.shots.at(-1)!.outE], [0, e.duration]);
  for (let i = 1; i < e.shots.length; i++) assert.equal(e.shots[i].outS, e.shots[i - 1].outE);
  assert.equal(toOut(segs, 3.2), segs[1].outS); // inside the removed pause = at the cut
});
test('a plan replaces the shots: words and length are the edit\'s own, and no plan changes nothing', () => {
  const e = buildEdit(words, 7, packById('career'), 1, {}), q = planEdit(e, plan());
  assert.deepEqual([q.words, q.duration], [e.words, e.duration]);
  assert.deepEqual(q.caps.flatMap((c) => c.words), e.caps.flatMap((c) => c.words)); // every word is still captioned, once
  for (const c of q.caps) assert.ok(q.shots.some((s) => c.outS >= s.outS - 1e-6 && c.outE <= s.outE + 1e-6 && c.outE > c.outS), 'a caption stays inside one scene');
  assert.equal(planEdit(e, undefined), e);
  assert.deepEqual(q.shots.map((s) => covers(s.scene)), [false, true, false]);
  assert.deepEqual(sfxEvents(q, ['whoosh', 'click']), []); // the plan has its own sounds
});
test('broken plans are refused with the scene that is wrong', () => {
  const broken = (f: (p: any) => void) => { const p = plan(); f(p); return () => readPlan(JSON.stringify(p)); };
  assert.equal(readPlan(JSON.stringify(plan())).scenes.length, 3);
  assert.throws(() => readPlan('hello'), /not a scene plan/);
  assert.throws(() => readPlan('{"scenes":[]}'), /not a scene plan/);
  assert.throws(broken((p) => { p.scenes[1].start = 6; }), /Scene 2/);
  assert.throws(broken((p) => { p.scenes[1].phone.send = 6.5; }), /Scene 2: "send" at 6.5s/);
  assert.throws(broken((p) => { p.scenes[0].title.lines[0].at = 'x'; }), /Scene 1/);
  assert.throws(broken((p) => { p.scenes[0].start = 1; }), /Scene 1/);
  assert.throws(broken((p) => { delete p.scenes[2].clip; }), /Scene 3/);
  assert.throws(broken((p) => { p.sounds[0] = { at: 1 }; }), /sound/);
});
test('the plan\'s clip goes on the B-roll track for its scene, in place of matched clips, and leaves with the plan', () => {
  const e = buildEdit(words, 7, packById('career'), 1, {}), p = proj(), tl = defaultTimeline(e, p);
  const old = { id: 'x', start: 0, end: 1, asset: { kind: 'drive' as const, id: 'old' }, props: { mode: 'full' } };
  const withOld = { ...tl, tracks: tl.tracks.map((t) => (t.kind === 'broll' ? { ...t, items: [old] } : t)) };
  const got = planClips(withOld, loaded(), e).tracks.find((t) => t.kind === 'broll')!.items;
  assert.deepEqual(got.map((i) => [i.asset!.id, i.props.shotKey]), [['r1', 'plan2']]);
  assert.equal(dropPlanClips(planClips(tl, loaded(), e)).tracks.find((t) => t.kind === 'broll')!.items.length, 0);
});
test('the AI edit, automatic B-roll and undo all respect a plan', () => {
  const p = runAiEdit(proj({ plan: loaded() }), { ...AI_DEFAULTS, director: 'claude', aspect: '9:16', face: { x: 0.5, y: 0.3 } }, [{ ...row, id: 'other', name: 'app-prompt.mp4', fields: parseClipName('app-prompt.mp4', '') }]);
  assert.deepEqual(p.timeline!.tracks.filter((t) => t.kind === 'broll').flatMap((t) => t.items).map((i) => i.asset!.id), ['r1']);
  const e = renderEdit(p, packById('career'));
  assert.equal(e.shots.length, 3);
  assert.deepEqual(autoBroll(e, [{ ...row, fields: parseClipName('app-prompt.mp4', '') }]).placements, []);
  const before = proj(), after = { ...before, plan: plan() };
  assert.deepEqual(changedKeys(before, after), ['plan']);
  assert.equal(applySnap(after, snapOf(before)).plan, undefined);
});
test('what a plan needs is listed once each', () => {
  const p = plan(); p.scenes[1].phone!.asked = { text: 'x', pic: 'a.png' }; p.scenes[1].picture = { pic: 'a.png', at: 2 };
  assert.deepEqual(planNeeds(p), { pics: ['a.png'], clips: ['hands.mp4'], files: ['Pen.wav'] });
});
test('a sound starts at its first hit, keeps its length, and its loudest point is known', () => {
  class Buf { d: Float32Array[]; length: number; numberOfChannels: number; sampleRate: number; constructor(o: any) { this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate; this.d = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); } getChannelData(c: number) { return this.d[c]; } }
  const g = globalThis as any, old = g.AudioBuffer; g.AudioBuffer = Buf;
  try {
    const b = new Buf({ length: 3000, numberOfChannels: 1, sampleRate: 1000 }); b.d[0].fill(0.3, 1000, 2000); b.d[0][1250] = 0.6; // a second of silence, then the sound
    const h = fromHit(b as any, 0.5) as any;
    assert.equal(h.length, 500);
    assert.ok(Math.abs(loudest(h) - 0.262) < 0.002);
    assert.ok(Math.abs(h.d[0][262] - 0.5) < 1e-6 && h.d[0][499] < 0.02);
  } finally { g.AudioBuffer = old; }
});
