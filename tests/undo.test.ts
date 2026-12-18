import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { defaultTimeline } from '../src/lib/tracks.ts';
import { createUndo, commitTimeline, snapOf, applySnap, changedKeys, patchShotEdits, renderEdit, isTypingTarget } from '../src/lib/undo.ts';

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
  assert.deepEqual(changedKeys(p, { ...p, name: 'n', face: { x: 0, y: 0 } }), []);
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
