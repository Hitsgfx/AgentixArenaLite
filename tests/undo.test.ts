import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { defaultTimeline } from '../src/lib/tracks.ts';
import { createUndo, commitTimeline, withTimeline, withShotEdits, snapOf, applySnap, changedKeys, patchShotEdits, renderEdit, isTypingTarget } from '../src/lib/undo.ts';

const look = (packId: string) => ({ packId, group: undefined, motif: undefined, hookStyle: undefined, capStyle: 'auto', aspect: '9:16', textProps: {}, sound: undefined, canvas: undefined }) as any;
const snap = (packId: string) => ({ look: look(packId) });

test('101 pushes keep the last 100', () => {
  const u = createUndo();
  for (let i = 0; i < 101; i++) u.push(snap(`p${i}`));
  let cur = snap('now'), n = 0;
  for (let s; (s = u.undo(cur)); cur = s) n++;
  assert.equal(n, 100);
  assert.equal(cur.look.packId, 'p1'); // p0 fell off
  assert.equal(u.canUndo(), false);
});

test('undo then redo round-trips', () => {
  const u = createUndo(100);
  u.push(snap('a'));
  const back = u.undo(snap('b'));
  assert.equal(back?.look.packId, 'a');
  assert.equal(u.canRedo(), true);
  assert.equal(u.redo(back!)?.look.packId, 'b');
  assert.equal(u.canRedo(), false);
  assert.equal(u.undo(snap('b'))?.look.packId, 'a');
});

test('a new push after an undo clears redo', () => {
  const u = createUndo(100);
  u.push(snap('a'));
  u.undo(snap('b'));
  u.push(snap('c'));
  assert.equal(u.canRedo(), false);
  assert.equal(u.redo(snap('d')), null);
});

const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const words = T.map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 }));
const pack = PACKS[0];
const old = () => ({ id: 'x', srcDur: 10, words, seed: 1, cutout: true, shotEdits: { w0: { text: 'Big hook here' }, w8: { layout: 'band' } }, brolls: [], userSfx: [], ...look(pack.id) }) as any;

test('commitTimeline saves the timeline and clears p.shotEdits', () => {
  const p = old();
  const tl = defaultTimeline(renderEdit(p, pack), p);
  const n = commitTimeline(p, tl);
  assert.equal(n.timeline, tl);
  assert.deepEqual(n.shotEdits, {});
  assert.deepEqual(tl.shotEdits, p.shotEdits);
  assert.deepEqual(p.shotEdits, old().shotEdits); // input untouched
});

test('undo of the first timeline change brings the old shotEdits back and drops the timeline', () => {
  const p = old();
  const u = createUndo();
  u.push(snapOf(p));
  const n = commitTimeline(p, defaultTimeline(renderEdit(p, pack), p));
  const back = applySnap(n, u.undo(snapOf(n))!);
  assert.equal(back.timeline, undefined);
  assert.deepEqual(back.shotEdits, old().shotEdits);
  const fwd = applySnap(back, u.redo(snapOf(back))!);
  assert.equal(fwd.timeline, n.timeline);
  assert.deepEqual(fwd.shotEdits, {});
});

test('applySnap restores every look field, including ones that were unset', () => {
  const p = { ...old(), packId: 'b', group: 'g2', textProps: { hook: { size: 120 } } };
  const r = applySnap(p, snapOf(old()));
  for (const k of ['packId', 'group', 'motif', 'hookStyle', 'capStyle', 'aspect', 'textProps', 'sound', 'canvas']) assert.deepEqual(r[k as 'packId'], old()[k], k);
});

test('changedKeys: look keys, timeline and shotEdits by reference; other fields ignored', () => {
  const p = old();
  assert.deepEqual(changedKeys(p, { ...p, name: 'n', exported: 1 }), []);
  assert.deepEqual(changedKeys(p, { ...p, face: { x: 0, y: 0 }, captions: false }), ['captions', 'face']); // R36: undoable now
  assert.deepEqual(changedKeys(p, { ...p, packId: 'other', sound: {} }), ['packId', 'sound']);
  assert.deepEqual(changedKeys(p, { ...p, packId: p.packId }), []);
  assert.deepEqual(changedKeys(p, commitTimeline(p, defaultTimeline(renderEdit(p, pack), p))), ['timeline', 'shotEdits']);
});

test('patchShotEdits keeps null overrides (mg: null) and drops all-undefined ones', () => {
  assert.deepEqual(patchShotEdits({}, 'w4', { mg: null, layout: undefined }), { w4: { mg: null, layout: undefined } });
  assert.deepEqual(patchShotEdits({ w4: { layout: 'band' } }, 'w4', { layout: undefined }), {});
  assert.deepEqual(patchShotEdits({ w4: { mg: null } }, 'w4', null), {}); // Back to auto clears mg too
});

test('renderEdit: an old project gives exactly the old buildEdit result', () => {
  const p = old();
  assert.deepEqual(renderEdit(p, pack, { hook: 'lower' }), buildEdit(words, 10, pack, 1, { edits: p.shotEdits, cutout: true, hook: 'lower' }));
});

test('renderEdit: a fresh default timeline renders the same segs, shots and caps as the old project', () => {
  const p = old();
  const e0 = renderEdit(p, pack);
  const e1 = renderEdit(commitTimeline(p, defaultTimeline(e0, p)), pack);
  assert.deepEqual(e1.segs, e0.segs);
  assert.deepEqual(e1.shots, e0.shots);
  assert.deepEqual(e1.caps, e0.caps);
});

test('renderEdit: hand caption items replace edit.caps', () => {
  const p = old();
  const tl = defaultTimeline(renderEdit(p, pack), p);
  const cap = tl.tracks.find((t) => t.kind === 'caption')!;
  cap.items = [{ ...cap.items[0], props: { ...cap.items[0].props, auto: false, hand: true } }];
  const e = renderEdit(commitTimeline(p, tl), pack);
  assert.equal(e.caps.length, 1);
});

test('isTypingTarget: text fields block undo keys, sliders and buttons do not', () => {
  assert.equal(isTypingTarget({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTypingTarget({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(isTypingTarget({ tagName: 'INPUT', type: 'search' }), true);
  assert.equal(isTypingTarget({ tagName: 'DIV', isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: 'INPUT', type: 'range' }), false);
  assert.equal(isTypingTarget({ tagName: 'INPUT', type: 'color' }), false);
  assert.equal(isTypingTarget({ tagName: 'BUTTON' }), false);
  assert.equal(isTypingTarget(null), false);
});

test('R10: remove a B-roll, undo: the brolls array and the shot\'s broll come back (same references)', () => {
  const clip = { id: 'b1', name: 'c', kind: 'video', blob: new Blob(['x']), w: 1, h: 1, dur: 1, thumb: '' };
  const sfx = [{ id: 'u1', name: 'boom', blob: new Blob(['y']), t: 1 }];
  const p = { ...old(), brolls: [clip], userSfx: sfx, shotEdits: { w12: { layout: 'broll', broll: { id: 'b1', mode: 'full' } } } } as any;
  const u = createUndo();
  u.push(snapOf(p));
  // removeBroll's patch, as Create applies it
  const n = { ...p, ...withShotEdits(p, (cur) => ({ ...cur, w12: { ...cur.w12, layout: undefined, broll: undefined } })), brolls: [], userSfx: [] };
  assert.deepEqual(changedKeys(p, n), ['shotEdits', 'brolls', 'userSfx']);
  const back = applySnap(n, u.undo(snapOf(n))!);
  assert.equal(back.brolls, p.brolls);
  assert.equal(back.brolls![0].blob, clip.blob);
  assert.equal(back.userSfx, sfx);
  assert.deepEqual(back.shotEdits!.w12.broll, { id: 'b1', mode: 'full' });
});

test('R11: withTimeline with no timeline builds the default and moves shotEdits into tl.shotEdits', () => {
  const p = old();
  const e = renderEdit(p, pack);
  let got: any;
  const n = withTimeline(p, e, (tl) => (got = { ...tl })); // R30: a copy is a real change
  assert.equal(n.timeline, got);
  assert.deepEqual(got.shotEdits, old().shotEdits);
  assert.deepEqual(n.shotEdits, {});
  assert.equal(got.tracks[0].kind, 'video');
});

test('R11: withTimeline with an existing timeline passes it to f', () => {
  const p0 = old();
  const p = commitTimeline(p0, defaultTimeline(renderEdit(p0, pack), p0));
  let got: any;
  const n = withTimeline(p, renderEdit(p, pack), (tl) => { got = tl; return { ...tl, shotEdits: {} }; });
  assert.deepEqual(got, p.timeline, 'the saved timeline, synced (nothing stale here)');
  assert.deepEqual(n.timeline!.shotEdits, {});
});

test('M2: withTimeline takes f returning { tl, p } (detach) and carries the project change', async () => {
  const { detach } = await import('../src/lib/tracks.ts');
  const p = old();
  const n = withTimeline(p, renderEdit(p, pack), (tl) => detach(tl, tl.tracks.find((t) => t.kind === 'music')!.items[0].id, p, pack.group));
  assert.equal(n.sound!.music, 'off');
  assert.equal(n.timeline!.tracks.find((t) => t.kind === 'music')!.items[0].props.auto, false);
  assert.deepEqual(n.shotEdits, {});
});

test('R13: withTimeline syncs stale auto items before f', () => {
  const p0 = old();
  const p = commitTimeline(p0, defaultTimeline(renderEdit(p0, pack), p0));
  p.timeline!.tracks.find((t) => t.kind === 'text')!.items = [];
  let got: any;
  withTimeline(p, renderEdit(p, pack), (tl) => (got = tl));
  assert.ok(got.tracks.find((t: any) => t.kind === 'text').items.length > 0);
});

test('R15 renderEdit: hidden or muted caption tracks give no captions, auto or hand', async () => {
  const { detach } = await import('../src/lib/tracks.ts');
  const p0 = old();
  const e0 = renderEdit(p0, pack);
  assert.ok(e0.caps.length);
  for (const flag of ['hidden', 'muted'] as const) {
    const tl = defaultTimeline(e0, p0);
    (tl.tracks.find((t) => t.kind === 'caption') as any)[flag] = true;
    assert.deepEqual(renderEdit(commitTimeline(p0, tl), pack).caps, [], flag);
  }
  const tl = defaultTimeline(e0, p0);
  const { tl: hand } = detach(tl, tl.tracks.find((t) => t.kind === 'caption')!.items[0].id, p0, pack.group);
  hand.tracks.find((t) => t.kind === 'caption')!.hidden = true;
  assert.deepEqual(renderEdit(commitTimeline(p0, hand), pack).caps, [], 'hidden hand captions');
});

test('R15 capsFromTimeline skips hidden caption tracks', async () => {
  const { detach, capsFromTimeline } = await import('../src/lib/tracks.ts');
  const p0 = old();
  const tl = defaultTimeline(renderEdit(p0, pack), p0);
  const { tl: hand } = detach(tl, tl.tracks.find((t) => t.kind === 'caption')!.items[0].id, p0, pack.group);
  assert.ok(capsFromTimeline(hand));
  hand.tracks.find((t) => t.kind === 'caption')!.hidden = true;
  assert.equal(capsFromTimeline(hand), null);
});

test('R15 renderEdit: a hidden Text track drops auto MGs and behind words; a hidden B-roll track drops auto B-roll', () => {
  const p0 = { ...old(), shotEdits: { ...old().shotEdits, w12: { layout: 'broll', broll: { id: 'b1', mode: 'full' } } } };
  const e0 = renderEdit(p0, pack);
  assert.ok(e0.shots.some((s) => s.mg) && e0.shots.some((s) => s.broll));
  const hide = (kind: string) => { const tl = defaultTimeline(e0, p0); tl.tracks.find((t) => t.kind === kind)!.hidden = true; return renderEdit(commitTimeline(p0, tl), pack); };
  const noText = hide('text');
  assert.ok(noText.shots.every((s) => !s.mg && !s.behind));
  assert.ok(noText.shots.some((s) => s.broll), 'B-roll kept');
  const noBroll = hide('broll');
  assert.ok(noBroll.shots.every((s) => !s.broll && s.layout !== 'broll'));
  assert.deepEqual(noBroll.shots.map((s) => s.mg), e0.shots.map((s) => s.mg), 'MGs kept');
  assert.deepEqual(hide('music'), renderEdit(commitTimeline(p0, defaultTimeline(e0, p0)), pack), 'other flags change no picture');
});

test('R15 liveSound: a muted Music track turns auto music off; a muted SFX track drops built-in and library effects', async () => {
  const { liveSound } = await import('../src/lib/tracks.ts');
  const { soundOf } = await import('../src/lib/sound.ts');
  const s = soundOf({ music: 'auto', sfx: ['whoosh'] });
  const u = [{ id: 'u1' }];
  const p0 = old();
  const tl = defaultTimeline(renderEdit(p0, pack), p0);
  const same = liveSound(tl, s, u);
  assert.equal(same.sound, s);
  assert.equal(same.userSfx, u);
  assert.equal(liveSound(undefined, s, u).sound, s, 'old project');
  tl.tracks.find((t) => t.kind === 'music')!.muted = true;
  assert.equal(liveSound(tl, s, u).sound.music, 'off');
  assert.deepEqual(liveSound(tl, s, u).sound.sfx, ['whoosh']);
  tl.tracks.find((t) => t.kind === 'sfx')!.muted = true;
  assert.deepEqual(liveSound(tl, s, u).sound.sfx, []);
  assert.deepEqual(liveSound(tl, s, u).userSfx, []);
});

test('R13 + R15: syncAuto with the flag-filtered edit keeps the auto items of a hidden Text / B-roll / caption track', async () => {
  const { syncAuto } = await import('../src/lib/tracks.ts');
  const p0 = { ...old(), shotEdits: { ...old().shotEdits, w12: { layout: 'broll', broll: { id: 'b1', mode: 'full' } } } };
  for (const kind of ['text', 'broll', 'caption'] as const) {
    const tl = defaultTimeline(renderEdit(p0, pack), p0);
    const tr = tl.tracks.find((t) => t.kind === kind)!;
    const before = tr.items.map((i) => i.id);
    assert.ok(before.length, kind);
    tr.hidden = true;
    const p = commitTimeline(p0, tl);
    const s = syncAuto(tl, renderEdit(p, pack), p);
    assert.deepEqual(s.tracks.find((t) => t.kind === kind)!.items.map((i) => i.id), before, kind);
    assert.deepEqual(withTimeline(p, renderEdit(p, pack), (x) => x).timeline!.tracks.find((t) => t.kind === kind)!.items.map((i) => i.id), before, `${kind} via withTimeline`);
  }
});

test('R21: a refused detach commits nothing: withTimeline returns the same project', async () => {
  const { detach } = await import('../src/lib/tracks.ts');
  const p = old();
  assert.ok(detach(defaultTimeline(renderEdit(p, pack), p), 'auto:text:w0', p, pack.group).refused, 'fixture: the hook text is refused');
  assert.equal(withTimeline(p, renderEdit(p, pack), (tl) => detach(tl, 'auto:text:w0', p, pack.group)), p, 'old project stays old');
  const pt = commitTimeline(p, defaultTimeline(renderEdit(p, pack), p));
  assert.equal(withTimeline(pt, renderEdit(pt, pack), (tl) => detach(tl, 'auto:text:w0', pt, pack.group)), pt, 'timeline project');
});

test('R20 renderEdit: with the Text track hidden, panel and card shots play full; a card layout with a clip keeps its B-roll', () => {
  const p0 = { ...old(), shotEdits: { ...old().shotEdits, w4: { layout: 'card' }, w12: { layout: 'split' } } };
  const shown = renderEdit(commitTimeline(p0, defaultTimeline(renderEdit(p0, pack), p0)), pack);
  assert.equal(shown.shots.find((s) => s.key === 'w4')!.layout, 'card');
  assert.equal(shown.shots.find((s) => s.key === 'w12')!.layout, 'split');
  const tl = defaultTimeline(renderEdit(p0, pack), p0);
  tl.tracks.find((t) => t.kind === 'text')!.hidden = true;
  const hid = renderEdit(commitTimeline(p0, tl), pack);
  for (const k of ['w4', 'w8', 'w12']) {
    const s = hid.shots.find((x) => x.key === k)!;
    assert.equal(s.layout, 'full', k);
    assert.equal(s.mg, undefined, k);
  }
  tl.tracks.find((t) => t.kind === 'text')!.hidden = false;
  assert.deepEqual(renderEdit(commitTimeline(p0, tl), pack), shown, 'un-hidden: back as it was');
  // A floating card with a B-roll clip shows the clip, not text: it stays.
  const p1 = { ...old(), shotEdits: { w4: { layout: 'float', broll: { id: 'b1', mode: 'full' } } } };
  const t1 = defaultTimeline(renderEdit(p1, pack), p1);
  t1.tracks.find((t) => t.kind === 'text')!.hidden = true;
  const f = renderEdit(commitTimeline(p1, t1), pack).shots.find((s) => s.key === 'w4')!;
  assert.equal(f.layout, 'float');
  assert.deepEqual(f.broll, { id: 'b1', mode: 'full' });
});

test('R24 captions with two caption tracks (auto + hand): each track\'s hidden / muted flag acts on its own captions', async () => {
  const { capsFromTimeline, syncAuto } = await import('../src/lib/tracks.ts');
  const p0 = old();
  const e0 = renderEdit(p0, pack);
  const mk = (handItems = true) => {
    const tl = defaultTimeline(e0, p0);
    const a = tl.tracks.find((t) => t.kind === 'caption')!;
    tl.tracks.push({ ...a, id: 'hand', name: 'Captions 2', items: handItems ? [{ ...a.items[0], id: 'h1', props: { ...a.items[0].props, auto: false, hand: true } }] : [] });
    return tl;
  };
  const autoT = (tl: any) => tl.tracks.find((t: any) => t.kind === 'caption');
  const handT = (tl: any) => tl.tracks[tl.tracks.length - 1];
  const caps = (tl: any) => renderEdit(commitTimeline(p0, tl), pack).caps;
  const hand = caps(mk());
  assert.equal(hand.length, 1, 'both live: the hand captions replace the auto ones');

  let tl = mk();
  handT(tl).hidden = true;
  assert.deepEqual(caps(tl), e0.caps, 'hand hidden: auto captions as they are');
  const p = commitTimeline(p0, tl);
  const ids = autoT(tl).items.map((i: any) => i.id);
  assert.deepEqual(autoT(syncAuto(tl, renderEdit(p, pack), p)).items.map((i: any) => i.id), ids, 'hand hidden: syncAuto keeps the auto caption items');

  tl = mk();
  handT(tl).muted = true;
  assert.equal(capsFromTimeline(tl), null, 'capsFromTimeline skips a muted track');
  assert.deepEqual(caps(tl), e0.caps, 'hand muted: auto captions as they are');

  tl = mk();
  autoT(tl).muted = true;
  assert.deepEqual(caps(tl), hand, 'auto muted: the live hand captions still show');
  handT(tl).hidden = true;
  assert.deepEqual(caps(tl), [], 'auto muted, hand hidden: none');
  tl = mk(false);
  autoT(tl).muted = true;
  assert.deepEqual(caps(tl), [], 'auto muted next to a live empty caption track: auto captions off');
});

test('R30: withTimeline commits nothing when f returns its input unchanged', () => {
  const p = old();
  const edit = renderEdit(p, pack);
  assert.equal(withTimeline(p, edit, (tl) => tl), p);
  assert.equal(p.timeline, undefined); // no timeline written on an old project
  assert.equal(withTimeline(p, edit, (tl) => ({ tl, p })), p);
  const q = commitTimeline(p, defaultTimeline(edit, p));
  assert.equal(withTimeline(q, edit, (tl) => tl), q);
  assert.equal(withTimeline(q, edit, (tl) => ({ tl, p: q })), q);
  assert.notEqual(withTimeline(q, edit, (tl) => ({ ...tl })), q); // a real (new) timeline still commits
});

test('0.4: the uploaded music Blob is in the Snap, so undoing "clear upload" brings the audio back', () => {
  const m = { name: 'song.mp3', blob: new Blob(['x']) };
  const p = { ...old(), music: m, sound: { music: 'upload' } };
  const cleared = { ...p, music: undefined, sound: { music: 'auto' } };
  assert.deepEqual(changedKeys(p, cleared).includes('music'), true);
  const back = applySnap(cleared, snapOf(p));
  assert.strictEqual(back.music, m);
  assert.equal((back.sound as any).music, 'upload');
});

test('0.6: hand captions on the first caption track, hidden, next to an empty caption track: the auto captions come back and stay', async () => {
  const { syncAuto, autoLive } = await import('../src/lib/tracks.ts');
  const p0 = old();
  const e0 = renderEdit(p0, pack);
  const tl = defaultTimeline(e0, p0);
  const a = tl.tracks.find((t) => t.kind === 'caption')!;
  const at = tl.tracks.indexOf(a);
  tl.tracks[at] = { ...a, hidden: true, items: a.items.map((i) => ({ ...i, props: { ...i.props, auto: false, hand: true } })) };
  tl.tracks.splice(at + 1, 0, { ...a, id: 'empty', name: 'Captions 2', items: [] });
  let p = commitTimeline(p0, tl);
  assert.deepEqual(renderEdit(p, pack).caps, e0.caps, 'auto captions show');
  for (let k = 0; k < 2; k++) { // sync -> commit -> render, twice: no flip-flop
    const s = syncAuto(p.timeline!, renderEdit(p, pack), p);
    assert.equal(autoLive(s).captions, true);
    assert.ok(s.tracks.find((t) => t.id === 'empty')!.items.length > 0, 'the auto captions go on the empty live track');
    p = commitTimeline(p, s);
    assert.deepEqual(renderEdit(p, pack).caps, e0.caps);
  }
});
