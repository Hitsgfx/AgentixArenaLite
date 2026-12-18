import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit, cutPauses } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { defaultTimeline, timelineSegs, shotEditsOf, detach, capsFromTimeline, mainTrack, anchoredTime } from '../src/lib/tracks.ts';

// 10 s source, a word every 0.5 s, one 1 s pause (6.0–7.0). Shots: w0 hook, w4 card/stat, w8 punch, w12 split/cta.
const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const ts: number[] = [];
for (let t = 0; t < 10; t += 0.5) if (t < 6 || t >= 7) ts.push(t);
const words = T.map((w, i) => ({ w, s: ts[i], e: ts[i] + 0.4 }));
const pack = PACKS[0];
const shotEdits = { w0: { text: 'Big hook here' }, w4: { card: 'stack' as const }, w8: { layout: 'band' as const }, w12: { broll: { id: 'b1', mode: 'full' as const } } };
const proj = () => ({ srcDur: 10, words, shotEdits, brolls: [], userSfx: [], sound: { music: 'auto' } }) as any;
const old = () => buildEdit(words, 10, pack, 1, { edits: proj().shotEdits });
const viaTl = (tl: any, e: any) => buildEdit(words, 10, pack, 1, { segs: timelineSegs(tl), edits: shotEditsOf(tl, e) });
const shot = (e: any, k: string) => e.shots.find((s: any) => s.key === k);

test('defaultTimeline: track order, one Main Video item per cutPauses seg', () => {
  const tl = defaultTimeline(old(), proj());
  assert.deepEqual(tl.tracks.map((t) => t.kind), ['video', 'caption', 'text', 'broll', 'music', 'sfx']);
  assert.equal(mainTrack(tl).items.length, cutPauses(words, 10).length);
});

test('Review Focus 1: old project with all four ShotEdit fields gives the same segs, shots, caps through the timeline', () => {
  const e = old();
  assert.equal(shot(e, 'w0').mg.text, 'Big hook here');
  assert.equal(shot(e, 'w4').card, 'stack');
  assert.equal(shot(e, 'w8').layout, 'band');
  assert.deepEqual(shot(e, 'w12').broll, { id: 'b1', mode: 'full' });
  const e2 = viaTl(defaultTimeline(e, proj()), e);
  assert.deepEqual(e2.segs, e.segs);
  assert.deepEqual(e2.shots, e.shots);
  assert.deepEqual(e2.caps, e.caps);
});

test('blade + layout on the second half changes only shots whose first word is in it', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const m = mainTrack(tl);
  const a = m.items[0]; // source 0–6.02, holds w0 (0), w4 (2.0), w8 (4.0)
  const b = { ...a, id: 'half2', srcIn: 3, start: 3, props: { ...a.props, layout: 'split' } };
  m.items.splice(0, 1, { ...a, srcOut: 3, end: 3 }, b);
  const e2 = viaTl(tl, e);
  for (const s of e.shots) assert.equal(shot(e2, s.key).layout, s.key === 'w8' ? 'split' : s.layout, s.key);
});

test('every default item is auto, and default captions are not hand-made', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  for (const t of tl.tracks) for (const it of t.items) assert.equal(it.props.auto, true, t.kind);
  assert.equal(tl.tracks.find((t) => t.kind === 'broll')!.items.length, 1);
  assert.equal(capsFromTimeline(tl, e.segs), null);
});

test('detach: B-roll turns off the shot broll; music turns music off', () => {
  const e = old();
  const p = proj();
  const tl = defaultTimeline(e, p);
  const br = tl.tracks.find((t) => t.kind === 'broll')!.items[0];
  const r = detach(tl, br.id, p, pack.group);
  const it = r.tl.tracks.find((t) => t.kind === 'broll')!.items[0];
  assert.equal(it.props.auto, false);
  assert.equal(r.tl.shotEdits.w12.broll, null);
  assert.equal(shot(viaTl(r.tl, e), 'w12').broll, undefined);
  assert.deepEqual(tl.shotEdits.w12.broll, { id: 'b1', mode: 'full' }, 'input timeline untouched');
  const mu = tl.tracks.find((t) => t.kind === 'music')!.items[0];
  assert.equal(detach(tl, mu.id, p, pack.group).p.sound!.music, 'off');
});

test('detach: text/MG sets mg: null and that shot loses its MG', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const tx = tl.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === 'w4')!;
  const r = detach(tl, tx.id, proj(), pack.group);
  assert.equal(r.tl.shotEdits.w4.mg, null);
  assert.equal(r.tl.shotEdits.w4.card, 'stack', 'other fields kept');
  assert.equal(shot(viaTl(r.tl, e), 'w4').mg, undefined);
  assert.ok(shot(viaTl(r.tl, e), 'w12').mg, 'other shots keep theirs');
});

test('detach: caption makes the track hand-made and capsFromTimeline gives the same words', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const cap = tl.tracks.find((t) => t.kind === 'caption')!;
  const r = detach(tl, cap.items[0].id, proj(), pack.group);
  const caps = capsFromTimeline(r.tl, e.segs)!;
  assert.ok(caps);
  assert.deepEqual(caps.map((c) => c.words), e.caps.map((c) => c.words));
  caps.forEach((c, i) => { assert.ok(Math.abs(c.outS - e.caps[i].outS) < 1e-9 && Math.abs(c.outE - e.caps[i].outE) < 1e-9, `cap ${i}`); });
});

test('captions follow the speech after cutting 2.0–3.0 s of source', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const m = mainTrack(tl);
  const a = m.items[0];
  m.items.splice(0, 1, { ...a, srcOut: 2 }, { ...a, id: 'rest', srcIn: 3 });
  const e2 = viaTl(tl, e);
  const before = new Map(e.caps.flatMap((c) => c.words).map((w) => [w.i, w.s]));
  const late = e2.caps.flatMap((c) => c.words).filter((w) => words[w.i!].s >= 3);
  assert.equal(late.length, words.filter((w) => w.s >= 3).length);
  for (const w of late) assert.ok(Math.abs(w.s - (before.get(w.i)! - 1)) < 1e-9, `word ${w.i}`);
});

test('anchoredTime is null when the anchored range was cut out', () => {
  const tl = defaultTimeline(old(), proj());
  const m = mainTrack(tl);
  const a = m.items[0];
  m.items.splice(0, 1, { ...a, srcOut: 2 }, { ...a, id: 'rest', srcIn: 3 });
  assert.equal(anchoredTime(tl, { srcS: 2.2, srcE: 2.8 }), null);
  assert.deepEqual(anchoredTime(tl, { srcS: 3.5, srcE: 4 }), { start: 2.5, end: 3 });
});

test('timelineSegs sorts items and makes out times contiguous from 0', () => {
  const tl = defaultTimeline(old(), proj());
  const m = mainTrack(tl);
  m.items = [
    { id: 'b', start: 5, end: 7, srcIn: 6, srcOut: 8, props: {} },
    { id: 'a', start: 1, end: 3, srcIn: 1, srcOut: 3, props: {} },
  ];
  assert.deepEqual(timelineSegs(tl), [{ srcS: 1, srcE: 3, outS: 0, outE: 2 }, { srcS: 6, srcE: 8, outS: 2, outE: 4 }]);
});

test('capsFromTimeline: drops a hand group with no words left, and takes word times from the timeline, not the segs argument', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const cap = tl.tracks.find((t) => t.kind === 'caption')!;
  const r = detach(tl, cap.items[0].id, proj(), pack.group);
  const c2 = r.tl.tracks.find((t) => t.kind === 'caption')!;
  c2.items[1].props = { ...c2.items[1].props, words: [] };
  const caps = capsFromTimeline(r.tl, [])!;
  assert.equal(caps.length, e.caps.length - 1, 'empty group dropped');
  assert.ok(caps.every((c) => c.words.length));
  assert.deepEqual(caps[0].words, e.caps[0].words, 'times from timelineSegs, even with segs = []');
});

test('detach: an auto SFX event makes every event with that SfxId real and drops the id from p.sound.sfx', () => {
  const e = old();
  const p = { ...proj(), sound: { music: 'auto', sfx: ['whoosh', 'click'] } };
  const tl = defaultTimeline(e, p);
  const sfx = tl.tracks.find((t) => t.kind === 'sfx')!;
  const clicks = sfx.items.filter((i) => i.props.sfx === 'click');
  assert.ok(clicks.length >= 2, 'fixture has several clicks');
  const r = detach(tl, clicks[0].id, p, pack.group);
  const s2 = r.tl.tracks.find((t) => t.kind === 'sfx')!;
  for (const i of s2.items) assert.equal(i.props.auto, i.props.sfx !== 'click', String(i.props.sfx));
  assert.deepEqual(r.p.sound!.sfx, ['whoosh']);
});

test('detach: a userSfx item leaves p.userSfx and keeps its Blob', () => {
  const e = old();
  const blob = new Blob(['x']);
  const p = { ...proj(), userSfx: [{ id: 'u1', name: 'boom', blob, t: 1 }, { id: 'u2', name: 'hit', blob: new Blob(['y']), t: 2 }] };
  const tl = defaultTimeline(e, p);
  const u = tl.tracks.find((t) => t.kind === 'sfx')!.items.find((i) => i.props.userSfx === 'u1')!;
  const r = detach(tl, u.id, p, pack.group);
  const it = r.tl.tracks.find((t) => t.kind === 'sfx')!.items.find((i) => i.id === u.id)!;
  assert.equal(it.props.auto, false);
  assert.equal(it.props.blob, blob);
  assert.deepEqual(r.p.userSfx!.map((x: any) => x.id), ['u2']);
  assert.equal(p.userSfx.length, 2, 'input project untouched');
});

test('detach: a text item on the hook shot and on a behind shot sets mg: null; the shot gets no mg and no behind', () => {
  const e = old();
  assert.equal(shot(e, 'w0').mg.kind, 'hook');
  const eb = buildEdit(words, 10, pack, 1, { edits: { ...proj().shotEdits, w8: { layout: 'behind' } } });
  assert.ok(shot(eb, 'w8').behind, 'w8 is a behind shot');
  const pb = { ...proj(), shotEdits: { ...proj().shotEdits, w8: { layout: 'behind' } } };
  for (const [edit, p, key] of [[e, proj(), 'w0'], [eb, pb, 'w8']] as const) {
    const tl = defaultTimeline(edit, p);
    const tx = tl.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === key);
    assert.ok(tx, `${key} has a text item`);
    const r = detach(tl, tx!.id, p, pack.group);
    assert.equal(r.tl.shotEdits[key].mg, null);
    const s = shot(viaTl(r.tl, edit), key);
    assert.equal(s.mg, undefined, `${key} mg`);
    assert.equal(s.behind, undefined, `${key} behind`);
  }
});

test('R7 detach: the auto music item and built-in SFX events become gen assets', async () => {
  const { resolveTrack, soundOf } = await import('../src/lib/sound.ts');
  const e = old();
  const p = { ...proj(), sound: { music: 'auto', sfx: ['whoosh', 'click'] } };
  const tl = defaultTimeline(e, p);
  const mu = tl.tracks.find((t) => t.kind === 'music')!.items[0];
  const rm = detach(tl, mu.id, p, 'tech');
  const m2 = rm.tl.tracks.find((t) => t.kind === 'music')!.items[0];
  assert.deepEqual(m2.asset, { kind: 'gen', id: resolveTrack(soundOf(p.sound), 'tech')!.id });
  assert.equal(m2.props.music, 'auto');
  const click = tl.tracks.find((t) => t.kind === 'sfx')!.items.find((i) => i.props.sfx === 'click')!;
  const rs = detach(tl, click.id, p, pack.group);
  for (const i of rs.tl.tracks.find((t) => t.kind === 'sfx')!.items.filter((i) => i.props.sfx === 'click')) assert.deepEqual(i.asset, { kind: 'gen', id: 'click' });
});

test('detach: auto music with p.group "auto" picks the track for the pack group the caller passes', async () => {
  const { resolveTrack, soundOf } = await import('../src/lib/sound.ts');
  const e = old();
  const p = { ...proj(), group: 'auto' };
  const tl = defaultTimeline(e, p);
  const mu = tl.tracks.find((t) => t.kind === 'music')!.items[0];
  for (const g of ['tech', 'cinema']) {
    const it = detach(tl, mu.id, p, g).tl.tracks.find((t) => t.kind === 'music')!.items[0];
    assert.equal(it.asset!.id, resolveTrack(soundOf(p.sound), g)!.id, g);
  }
});

test('M4 capsFromTimeline derives the Main Video segs once for all hand caption items', () => {
  const e = old();
  const tl0 = defaultTimeline(e, proj());
  const { tl } = detach(tl0, tl0.tracks.find((t) => t.kind === 'caption')!.items[0].id, proj(), pack.group);
  const main = mainTrack(tl);
  const items = main.items;
  let reads = 0;
  Object.defineProperty(main, 'items', { get: () => { reads++; return items; } });
  const caps = capsFromTimeline(tl)!;
  assert.ok(caps.length >= 2 && tl.tracks.find((t) => t.kind === 'caption')!.items.every((i) => i.anchor));
  assert.equal(reads, 1);
});
