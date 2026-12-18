import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { defaultTimeline, mainTrack, timelineSegs, MIN_ITEM, type Timeline, type Item } from '../src/lib/tracks.ts';
import { itemSpan } from '../src/lib/overlay.ts';
import {
  moveItem, trimItem, blade, removeItems, duplicateItem, addTrack, setTrack, moveTrack, deleteTrack,
  snapTime, snapTargets, setKey, linkToSpeech, addItem, type Result,
} from '../src/lib/tledit.ts';

const it = (id: string, start: number, end: number, extra: Partial<Item> = {}): Item => ({ id, start, end, props: {}, ...extra });
const tr = (id: string, kind: any, items: Item[], extra = {}) => ({ id, kind, name: id, items, muted: false, hidden: false, locked: false, ...extra });
// Main Video: v1 plays source 10–15 at 0–5, v2 source 20–23 at 5–8 (auto: true, as defaultTimeline makes them).
const fixture = (): Timeline => ({
  version: 1, shotEdits: {},
  tracks: [
    tr('v', 'video', [it('v1', 0, 5, { srcIn: 10, srcOut: 15, props: { auto: true, layout: 'split' } }), it('v2', 5, 8, { srcIn: 20, srcOut: 23, props: { auto: true } })]),
    tr('b', 'broll', [it('b1', 6, 7, { srcIn: 0, asset: { kind: 'local', id: 'x' } })]),
    tr('b2', 'broll', []),
    tr('t', 'text', [it('t1', 1, 2), it('ta', 3, 4, { props: { auto: true } })]),
    tr('m', 'music', [it('m1', 6.25, 8)]),
    tr('L', 'media', [it('l1', 6, 7)], { locked: true }),
  ] as any,
});
const ok = (r: Result) => { assert.equal(r.ok, true, r.ok ? '' : r.reason); return (r as { tl: Timeline }).tl; };
const find = (tl: Timeline, id: string) => tl.tracks.flatMap((t) => t.items).find((i) => i.id === id)!;
const items = (tl: Timeline, tid: string) => tl.tracks.find((t) => t.id === tid)!.items;
const pure = (f: (tl: Timeline) => unknown) => { const tl = fixture(); const snap = structuredClone(tl); f(tl); assert.deepEqual(tl, snap, 'input untouched'); };

test('blade at 2.5 s splits a 0–5 s video item: srcIn/srcOut continue, layout copied', () => {
  const tl = ok(blade(fixture(), 2.5, ['v']));
  const [a, b, c] = items(tl, 'v');
  assert.deepEqual([a.start, a.end, a.srcIn, a.srcOut], [0, 2.5, 10, 12.5]);
  assert.deepEqual([b.start, b.end, b.srcIn, b.srcOut], [2.5, 5, 12.5, 15]);
  assert.equal(a.props.layout, 'split');
  assert.equal(b.props.layout, 'split');
  assert.notEqual(b.id, a.id);
  assert.equal(c.id, 'v2');
  assert.deepEqual(timelineSegs(tl).map((g) => g.outE), [2.5, 5, 8]);
  pure((t) => blade(t, 2.5));
});

test('blade with no track list splits every real item under t, skips auto and locked ones', () => {
  const tl = ok(blade(fixture(), 6.5));
  assert.equal(items(tl, 'v').length, 3, 'Main Video split');
  assert.deepEqual(items(tl, 'b').map((i) => [i.start, i.end, i.srcIn]), [[6, 6.5, 0], [6.5, 7, 0.5]]);
  assert.equal(items(tl, 'm').length, 2);
  assert.equal(items(tl, 'L').length, 1, 'locked track left alone');
  assert.equal(ok(blade(fixture(), 3.5)).tracks.find((t) => t.id === 't')!.items.length, 2, 'auto text item not split');
  assert.equal(blade(fixture(), 20).ok, false, 'nothing under t');
  assert.equal(blade(fixture(), MIN_ITEM / 2, ['v']).ok, false, 'a half would be under one frame');
});

test('blade splits keyframes with a boundary key and hand caption words by source time', () => {
  const tl0 = fixture();
  tl0.tracks[1].items[0].keys = { scale: [{ t: 0, v: 1, ease: 'linear' }, { t: 1, v: 2, ease: 'linear' }] };
  const tl = ok(blade(tl0, 6.5, ['b']));
  const [a, b] = items(tl, 'b');
  assert.deepEqual(a.keys!.scale, [{ t: 0, v: 1, ease: 'linear' }, { t: 0.5, v: 1.5, ease: 'linear' }]);
  assert.deepEqual(b.keys!.scale, [{ t: 0, v: 1.5, ease: 'linear' }, { t: 0.5, v: 2, ease: 'linear' }]);
  const cap: Timeline = { ...fixture(), tracks: [...fixture().tracks, tr('c', 'caption', [it('c1', 1, 3, { anchor: { srcS: 11, srcE: 13 }, props: { hand: true, words: [{ w: 'a', s: 11, e: 11.5 }, { w: 'b', s: 12.2, e: 12.8 }] } })]) as any] };
  const [c1, c2] = items(ok(blade(cap, 2, ['c'])), 'c');
  assert.deepEqual((c1.props.words as any[]).map((w) => w.w), ['a']);
  assert.deepEqual((c2.props.words as any[]).map((w) => w.w), ['b']);
  assert.deepEqual([c1.anchor, c2.anchor], [{ srcS: 11, srcE: 12 }, { srcS: 12, srcE: 13 }]);
});

test('ripple delete on Main Video closes the gap and shifts later items on all unlocked tracks', () => {
  const tl = ok(removeItems(fixture(), ['v1'], true));
  assert.deepEqual(items(tl, 'v').map((i) => [i.id, i.start, i.end]), [['v2', 0, 3]]);
  assert.equal(find(tl, 'b1').start, 1);
  assert.equal(find(tl, 'm1').start, 1.25);
  assert.equal(find(tl, 't1').start, 1, 'started before the gap');
  assert.equal(find(tl, 'l1').start, 6, 'locked track does not shift');
  pure((t) => removeItems(t, ['v1'], true));
});

test('plain delete on Main Video still packs the speech (R14) but leaves other tracks in place', () => {
  const tl = ok(removeItems(fixture(), ['v1'], false));
  assert.deepEqual(items(tl, 'v').map((i) => [i.start, i.end]), [[0, 3]]);
  assert.equal(find(tl, 'b1').start, 6);
});

test('ripple delete of an overlay item closes the gap on its own track only', () => {
  const t0 = fixture();
  t0.tracks[1].items.push(it('b3', 7.5, 8));
  const tl = ok(removeItems(t0, ['b1'], true));
  assert.equal(find(tl, 'b3').start, 6.5);
  assert.equal(find(tl, 'm1').start, 6.25, 'other tracks stay');
  assert.equal(ok(removeItems(t0, ['b1'], false)).tracks[1].items[0].start, 7.5);
});

test('a locked track refuses every edit with a reason', () => {
  const t0 = fixture();
  for (const r of [moveItem(t0, 'l1', 2), trimItem(t0, 'l1', 'end', 6.5), blade(t0, 6.5, ['L']), removeItems(t0, ['l1'], false), duplicateItem(t0, 'l1'), deleteTrack(t0, 'L')]) {
    assert.equal(r.ok, false);
    assert.match((r as { reason: string }).reason, /locked/i);
  }
  const t1 = fixture();
  t1.tracks.push(tr('B3', 'broll', [], { locked: true }) as any);
  assert.match((moveItem(t1, 'b1', 2, 'B3') as { reason: string }).reason, /locked/i, 'locked target');
  assert.equal(setKey(t0, 'l1', 'x', 0, 5), t0, 'setKey leaves a locked item alone');
  assert.equal(linkToSpeech(t0, 'l1', timelineSegs(t0)), t0);
  assert.equal(setTrack(t0, 'L', { locked: false }).tracks[5].locked, false, 'unlocking still works');
});

test('moveItem: same kind only; overlay items keep their length', () => {
  const t0 = fixture();
  const r = moveItem(t0, 'b1', 1, 't');
  assert.equal(r.ok, false);
  const tl = ok(moveItem(t0, 'b1', 2, 'b2'));
  assert.equal(items(tl, 'b').length, 0);
  assert.deepEqual(items(tl, 'b2').map((i) => [i.start, i.end]), [[2, 3]]);
  assert.deepEqual([find(ok(moveItem(t0, 't1', -3)), 't1').start, find(ok(moveItem(t0, 't1', -3)), 't1').end], [0, 1], 'no negative times');
  pure((t) => moveItem(t, 'b1', 2, 'b2'));
});

test('moveItem on Main Video reorders and repacks', () => {
  const tl = ok(moveItem(fixture(), 'v1', 4.5));
  assert.deepEqual(items(tl, 'v').map((i) => [i.id, i.start, i.end]), [['v2', 0, 3], ['v1', 3, 8]]);
  assert.equal(moveItem(fixture(), 'v1', 0, 'b').ok, false, 'Main Video clips stay on Main Video');
});

test('auto overlay items refuse edits with "detach first"; Main Video items do not count as auto', () => {
  const t0 = fixture();
  for (const r of [moveItem(t0, 'ta', 0), trimItem(t0, 'ta', 'end', 3.5), removeItems(t0, ['ta'], false), duplicateItem(t0, 'ta')]) assert.deepEqual(r, { ok: false, reason: 'detach first' });
  assert.equal(setKey(t0, 'ta', 'x', 0, 1), t0);
  assert.equal(trimItem(t0, 'v1', 'end', 4).ok, true);
});

test('Review Focus 2: never zero Main Video items, never one under MIN_ITEM', () => {
  const t0 = fixture();
  assert.equal(removeItems(t0, ['v1', 'v2'], true).ok, false);
  assert.equal(removeItems(t0, ['v1', 'v2'], false).ok, false);
  assert.equal(trimItem(t0, 'v2', 'end', 5 + MIN_ITEM / 2).ok, false);
  assert.equal(trimItem(t0, 'v2', 'start', 8).ok, false);
  assert.equal(trimItem(t0, 'b1', 'end', 6).ok, false);
  // from defaultTimeline too: delete every Main Video item
  const words = 'one two three four five six'.split(' ').map((w, i) => ({ w, s: i * 1.5, e: i * 1.5 + 0.4 }));
  const e = buildEdit(words, 9, PACKS[0], 1, {});
  const dt = defaultTimeline(e, { srcDur: 9, words, shotEdits: {}, brolls: [], userSfx: [], sound: { music: 'auto' } } as any);
  const r = removeItems(dt, mainTrack(dt).items.map((i) => i.id), true);
  assert.equal(r.ok, false);
  assert.ok(ok(blade(dt, 0.2)).tracks[0].items.length > mainTrack(dt).items.length, 'Main Video items from defaultTimeline are bladeable');
});

test('trimItem: Main Video start trim moves srcIn and repacks; media start trim shifts srcIn and keys', () => {
  const tl = ok(trimItem(fixture(), 'v1', 'start', 1));
  assert.deepEqual(items(tl, 'v').map((i) => [i.start, i.end, i.srcIn, i.srcOut]), [[0, 4, 11, 15], [4, 7, 20, 23]]);
  const t0 = fixture();
  t0.tracks[1].items[0].keys = { x: [{ t: 0.5, v: 3, ease: 'out' }] };
  const b = find(ok(trimItem(t0, 'b1', 'start', 6.25)), 'b1');
  assert.deepEqual([b.start, b.end, b.srcIn, b.keys!.x![0].t], [6.25, 7, 0.25, 0.25]);
  const e = find(ok(trimItem(fixture(), 'b1', 'end', 9)), 'b1');
  assert.deepEqual([e.start, e.end], [6, 9]);
  pure((t) => trimItem(t, 'v1', 'start', 1));
});

test('duplicateItem places a copy right after; refused on Main Video (R27)', () => {
  const tl = ok(duplicateItem(fixture(), 'b1'));
  const bs = items(tl, 'b');
  assert.deepEqual(bs.map((i) => [i.start, i.end]), [[6, 7], [7, 8]]);
  assert.notEqual(bs[1].id, 'b1');
  assert.deepEqual(duplicateItem(fixture(), 'v1'), { ok: false, reason: "Duplicate isn't available on the main video." });
  pure((t) => duplicateItem(t, 'b1'));
});

test('R27: an item whose speech was cut out is skipped by blade and refused by move/trim/duplicate/ripple delete', () => {
  // Main Video plays source 10–15 at 0–5 only; t1 is anchored to source 30–32 with a stale 1–3 stored
  const cutTl = (): Timeline => ({ version: 1, shotEdits: {}, tracks: [
    tr('v', 'video', [it('v1', 0, 5, { srcIn: 10, srcOut: 15 })]),
    tr('t', 'text', [it('t1', 1, 3, { anchor: { srcS: 30, srcE: 32 } })]),
  ] as any });
  const t0 = cutTl();
  assert.equal(itemSpan(t0, find(t0, 't1')), null);
  const bl = ok(blade(t0, 2));
  assert.deepEqual(items(bl, 't'), items(t0, 't'), 'blade leaves the cut-out item untouched');
  assert.equal(items(bl, 'v').length, 2);
  for (const r of [moveItem(t0, 't1', 0), trimItem(t0, 't1', 'end', 4), duplicateItem(t0, 't1'), removeItems(t0, ['t1'], true)]) assert.deepEqual(r, { ok: false, reason: 'Its speech was cut out.' });
  assert.deepEqual(items(ok(removeItems(t0, ['t1'], false)), 't'), [], 'a plain delete still removes it');
  assert.equal(linkToSpeech(t0, 't1', timelineSegs(t0)), t0);
});

test('tracks: addTrack video makes media, setTrack, moveTrack, deleteTrack rules', () => {
  const t0 = fixture();
  const a = addTrack(t0, 'video');
  assert.equal(a.tracks.length, 7);
  assert.equal(a.tracks.filter((t) => t.kind === 'video').length, 1);
  const added = a.tracks.find((t) => !t0.tracks.some((x) => x.id === t.id))!;
  assert.equal(added.kind, 'media');
  const t2 = addTrack(t0, 'text', 'Titles');
  assert.equal(t2.tracks.findIndex((t) => t.name === 'Titles'), 4, 'after the last Text track');
  assert.equal(setTrack(t0, 'b', { muted: true }).tracks[1].muted, true);
  assert.deepEqual(moveTrack(t0, 'm', 0).tracks.map((t) => t.id), ['v', 'm', 'b', 'b2', 't', 'L'], 'Main Video stays first');
  assert.equal(moveTrack(t0, 'v', 99), t0, 'Main Video does not move');
  assert.equal(deleteTrack(t0, 'b').ok, false, 'not empty');
  assert.equal(ok(deleteTrack(t0, 'b2')).tracks.length, 5);
  const onlyMain: Timeline = { ...t0, tracks: [{ ...t0.tracks[0], items: [] }] };
  assert.equal(deleteTrack(onlyMain, 'v').ok, false, 'never the last video track');
  pure((t) => { addTrack(t, 'video'); setTrack(t, 'b', { name: 'x' }); moveTrack(t, 'm', 0); deleteTrack(t, 'b2'); });
});

test('snapTime: within 8 px snaps, beyond stays', () => {
  assert.equal(snapTime(1.02, [1], 100), 1);
  assert.equal(snapTime(1.2, [1], 100), 1.2);
  assert.equal(snapTime(1.2, [1], 100, 30), 1);
  assert.equal(snapTime(2.04, [1, 2, 2.05], 100), 2.05, 'nearest wins');
  assert.equal(snapTime(5, [], 100), 5);
});

test('snapTargets: playhead, word edges, cuts and item edges, sorted and unique', () => {
  const t0 = fixture();
  const segs = timelineSegs(t0);
  const xs = snapTargets(t0, 4.2, [{ w: 'hi', s: 0.3, e: 0.7 }], segs);
  for (const x of [0, 0.3, 0.7, 1, 2, 4.2, 5, 6, 6.25, 7, 8]) assert.ok(xs.includes(x), String(x));
  assert.deepEqual(xs, [...new Set(xs)].sort((a, b) => a - b));
});

test('setKey: item-relative t, sorted, replaces a key at the same t; Main Video is a no-op', () => {
  const t0 = fixture();
  let tl = setKey(t0, 'b1', 'scale', 0.5, 1.2, 'out');
  tl = setKey(tl, 'b1', 'scale', 0, 1);
  tl = setKey(tl, 'b1', 'scale', 0.5, 1.3);
  assert.deepEqual(find(tl, 'b1').keys!.scale, [{ t: 0, v: 1, ease: 'linear' }, { t: 0.5, v: 1.3, ease: 'out' }]);
  assert.equal(setKey(t0, 'v1', 'x', 0, 1), t0);
  pure((t) => setKey(t, 'b1', 'x', 0, 1));
});

test('linkToSpeech anchors at the current times; the item then follows a cut', () => {
  const t0 = fixture();
  const tl = linkToSpeech(t0, 'b1', timelineSegs(t0));
  assert.deepEqual(find(tl, 'b1').anchor, { srcS: 21, srcE: 22 });
  const cut = ok(removeItems(tl, ['v1'], false));
  assert.deepEqual(itemSpan(cut, find(cut, 'b1')), { start: 1, end: 2 });
  assert.equal(linkToSpeech(t0, 'v1', timelineSegs(t0)), t0, 'Main Video: no-op');
  pure((t) => linkToSpeech(t, 'b1', timelineSegs(t)));
});

test('an anchored item that moves is re-anchored to its new place', () => {
  const t0 = linkToSpeech(fixture(), 'b1', timelineSegs(fixture()));
  const b = find(ok(moveItem(t0, 'b1', 1)), 'b1');
  assert.deepEqual([b.start, b.end, b.anchor], [1, 2, { srcS: 11, srcE: 12 }]);
  const end = find(ok(moveItem(t0, 'b1', 4)), 'b1');
  assert.deepEqual(end.anchor, { srcS: 14, srcE: 15 }, 'an end on the cut stays in the seg it ends');
});

test('addItem puts a new item on a track; refused on Main Video, locked tracks and under one frame', () => {
  const tl = ok(addItem(fixture(), 'b2', it('n1', 2, 4, { props: { text: 'Hi' } })));
  assert.deepEqual(items(tl, 'b2').map((i) => [i.id, i.start, i.end]), [['n1', 2, 4]]);
  assert.equal(addItem(fixture(), 'v', it('n2', 0, 1)).ok, false);
  assert.equal(addItem(fixture(), 'L', it('n3', 0, 1)).ok, false);
  assert.equal(addItem(fixture(), 'b2', it('n4', 1, 1 + MIN_ITEM / 2)).ok, false);
  assert.equal(addItem(fixture(), 'nope', it('n5', 0, 1)).ok, false);
  pure((t) => addItem(t, 'b2', it('n6', 0, 1)));
});
