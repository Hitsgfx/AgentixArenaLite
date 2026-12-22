import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACKS } from '../src/lib/packs.ts';
import { soundOf } from '../src/lib/sound.ts';
import { mainTrack } from '../src/lib/tracks.ts';
import { snapOf, applySnap } from '../src/lib/undo.ts';
import { runAiEdit, AI_DEFAULTS, aiSegs, aiChoicesOf, type AiChoices } from '../src/lib/aiedit.ts';

const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const words = T.map((w, i) => ({ w, s: i * 0.6 + (i === 8 ? 1 : 0), e: i * 0.6 + 0.45 + (i === 8 ? 1 : 0) })); // a long pause before word 8
const proj = () => ({
  id: 'x', name: 'x', srcDur: 12, srcW: 1080, srcH: 1920, words, seed: 1, packId: PACKS[0].id, autoPackId: PACKS[0].id, capStyle: 'auto',
  aspect: '9:16', face: { x: 0.5, y: 0.3 }, captions: true, cutout: true, shotEdits: {}, brolls: [], userSfx: [],
}) as any;
const pick = (o: Partial<AiChoices> = {}): AiChoices => ({ ...AI_DEFAULTS, aspect: '9:16', face: { x: 0.5, y: 0.3 }, ...o });

test('AI_DEFAULTS: everything on except creative', () => {
  assert.deepEqual(AI_DEFAULTS, { cuts: true, broll: true, cleanup: true, effects: true, subtitles: true, creative: false, director: 'smart' });
});

test('cuts: false makes Main Video one item covering the whole source', () => {
  const items = mainTrack(runAiEdit(proj(), pick({ cuts: false }), []).timeline!).items;
  assert.equal(items.length, 1);
  assert.equal(items[0].srcIn, 0);
  assert.equal(items[0].srcOut, 12);
});

test('cuts: true cuts the pauses', () => {
  const p = runAiEdit(proj(), pick(), []);
  assert.ok(mainTrack(p.timeline!).items.length > 1);
  assert.deepEqual(aiSegs(p, true).map((g) => g.srcS), mainTrack(p.timeline!).items.map((i) => i.srcIn));
});

test('effects: false turns zoom and SFX off; effects: true brings them back', () => {
  const off = runAiEdit(proj(), pick({ effects: false }), []);
  assert.equal(off.noZoom, true);
  assert.deepEqual(soundOf(off.sound).sfx, []);
  assert.equal(off.timeline!.tracks.find((t) => t.kind === 'sfx')!.items.length, 0);
  const on = runAiEdit(off, pick(), []);
  assert.equal(on.noZoom, false);
  assert.deepEqual(soundOf(on.sound).sfx, soundOf(undefined).sfx);
});

test('subtitles and cleanup set their project flags; shape and face are written', () => {
  const p = runAiEdit(proj(), pick({ subtitles: false, cleanup: false, aspect: '1:1', face: { x: 0.4, y: 0.2 } }), []);
  assert.equal(p.captions, false);
  assert.equal(p.cleanup, false);
  assert.equal(p.aspect, '1:1');
  assert.deepEqual(p.face, { x: 0.4, y: 0.2 });
  assert.equal(runAiEdit(proj(), pick(), []).cleanup, true);
});

test('creative adds the Creative text track; off leaves it out', () => {
  assert.ok(runAiEdit(proj(), pick({ creative: true }), []).timeline!.tracks.some((t) => t.kind === 'text' && t.name === 'Creative'));
  assert.ok(!runAiEdit(proj(), pick(), []).timeline!.tracks.some((t) => t.name === 'Creative'));
});

test('a project that already has a timeline gets it replaced', () => {
  const first = runAiEdit(proj(), pick(), []);
  const tl = structuredClone(first.timeline!);
  tl.tracks.push({ id: 'h', kind: 'media', name: 'Mine', items: [{ id: 'm', start: 0, end: 1, props: {} }], muted: false, hidden: false, locked: false });
  tl.shotEdits = { w0: { layout: 'band' } };
  const again = runAiEdit({ ...first, timeline: tl }, pick({ cuts: false }), []);
  assert.notEqual(again.timeline, tl);
  assert.ok(!again.timeline!.tracks.some((t) => t.name === 'Mine'));
  assert.deepEqual(again.timeline!.shotEdits, {});
  assert.equal(mainTrack(again.timeline!).items.length, 1);
  assert.deepEqual(again.shotEdits, {});
});

test('the setup starts at AI_DEFAULTS for a fresh project, and from the project after a run', () => {
  assert.deepEqual(aiChoicesOf(proj()), pick());
  assert.equal(aiChoicesOf({ ...proj(), noZoom: true }).effects, false); // a no-zoom template shows Effects off
  const ran = runAiEdit(proj(), pick({ effects: false, subtitles: false, cleanup: false, creative: true }), []);
  assert.deepEqual(aiChoicesOf(ran), pick({ effects: false, subtitles: false, cleanup: false, creative: true }));
});

test('R36: undoing a re-run restores the timeline and everything the run set', () => {
  const p0 = { ...runAiEdit(proj(), pick(), []), layoutMix: { split: 1 } };
  const p1 = runAiEdit(p0, pick({ cuts: false, effects: false, subtitles: false, cleanup: false, aspect: '16:9', face: { x: 0.2, y: 0.6 } }), []);
  const back = applySnap(p1, snapOf(p0));
  for (const k of ['timeline', 'captions', 'noZoom', 'layoutMix', 'face', 'cleanup', 'aspect', 'sound'] as const) assert.deepEqual(back[k], p0[k], k);
});

test('I3: Re-run keeps hand music / SFX: a Music "+" bed (auto music off) and a detached library effect still play', async () => {
  const { addMusic } = await import('../src/lib/musicadd.ts');
  const { detach } = await import('../src/lib/tracks.ts');
  const p0 = runAiEdit({ ...proj(), sound: { music: 'auto' }, userSfx: [{ id: 'u1', name: 'boom', blob: new Blob(['x']), t: 1 }] }, pick({ cuts: false }), []);
  const m = addMusic(p0.timeline!, p0, PACKS[0].group, { kind: 'gen', id: 'keys' }, 12, { name: 'Keys' });
  const u = m.tl.tracks.find((t) => t.kind === 'sfx')!.items.find((i) => i.props.userSfx === 'u1')!;
  const d = detach(m.tl, u.id, m.p, PACKS[0].group);
  const p1 = { ...d.p, timeline: d.tl };
  assert.equal(soundOf(p1.sound).music, 'off', '"+" turned the auto music off');
  assert.equal(p1.userSfx!.length, 0, 'the detached effect left p.userSfx');
  const p2 = runAiEdit(p1, pick(), []); // cuts on: the edit gets shorter
  const music = p2.timeline!.tracks.filter((t) => t.kind === 'music').flatMap((t) => t.items);
  const bed = music.find((i) => i.props.bed === true)!;
  assert.ok(bed, 'the + bed is still on the timeline');
  assert.equal(bed.asset?.id, 'keys');
  assert.ok(bed.end < 12 && bed.end > 0, `the bed spans the new, shorter edit (${bed.end})`);
  assert.ok(p2.timeline!.tracks.filter((t) => t.kind === 'sfx').flatMap((t) => t.items).some((i) => i.props.userSfx === 'u1' && i.props.auto !== true), 'the detached effect is still a real item');
});

test('I3: a carried built-in effect the new auto SFX also plays is dropped (no double), hand items on a muted track stay muted', async () => {
  const p0 = runAiEdit(proj(), pick({ cuts: false }), []);
  const sfxT = p0.timeline!.tracks.find((t) => t.kind === 'sfx')!;
  const hand = { id: 'h', start: 2, end: 2.5, anchor: { srcS: 2, srcE: 2 }, asset: { kind: 'gen' as const, id: 'whoosh' }, props: { auto: false, sfx: 'whoosh' } };
  const audio = { id: 'aud', kind: 'audio' as const, name: 'Audio', muted: true, hidden: false, locked: false, items: [{ id: 'a1', start: 0, end: 3, props: { auto: false, name: 'vo' } }] };
  const p1 = { ...p0, sound: { ...p0.sound, sfx: ['whoosh'] }, timeline: { ...p0.timeline!, tracks: [...p0.timeline!.tracks.map((t) => (t === sfxT ? { ...t, items: [...t.items, hand] } : t)), audio] } };
  const p2 = runAiEdit(p1, pick({ cuts: false }), []);
  assert.ok(!p2.timeline!.tracks.flatMap((t) => t.items).some((i) => i.id === 'h'), 'whoosh is in the auto SFX list, so the hand copy goes');
  const a = p2.timeline!.tracks.find((t) => t.kind === 'audio')!;
  assert.equal(a.muted, true);
  assert.deepEqual(a.items.map((i) => i.id), ['a1']);
});

test("R45: a built-in SFX the user added with '+' (gen asset, no props.sfx) survives a re-run", async () => {
  const { addSfx } = await import('../src/lib/musicadd.ts');
  const p0 = runAiEdit(proj(), pick({ cuts: false }), []);
  const p1 = { ...p0, timeline: addSfx(p0.timeline!, { kind: 'gen', id: 'whoosh' }, 1.0, 0.5, 5, { name: 'Whoosh' }) };
  const p2 = runAiEdit(p1, pick({ cuts: false }), []);
  const hand = p2.timeline!.tracks.filter((t) => t.kind === 'sfx').flatMap((t) => t.items).filter((i) => i.props.auto !== true);
  assert.equal(hand.length, 1);
});
