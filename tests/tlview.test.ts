import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timelineSegs, type Timeline, type Item } from '../src/lib/tracks.ts';
import { timeToX, xToTime, visibleRange, spansOf, nextEdit, clampTrim, boxSelect, snapMove } from '../src/lib/tlview.ts';

const it = (id: string, start: number, end: number, extra: Partial<Item> = {}): Item => ({ id, start, end, props: {}, ...extra });
const tr = (id: string, kind: any, items: Item[]) => ({ id, kind, name: id, items, muted: false, hidden: false, locked: false });
// Main Video v1 plays source 10–15 at 0–5, v2 source 20–23 at 5–8. A caption anchored to source 12–13 plays at 2–3.
const fixture = (): Timeline => ({
  version: 1, shotEdits: {},
  tracks: [
    tr('v', 'video', [it('v2', 5, 8, { srcIn: 20, srcOut: 23 }), it('v1', 0, 5, { srcIn: 10, srcOut: 15 })]),
    tr('c', 'caption', [it('c1', 99, 99.5, { anchor: { srcS: 12, srcE: 13 } }), it('cx', 1, 2, { anchor: { srcS: 16, srcE: 17 } })]),
    tr('b', 'broll', [it('b1', 6, 7, { srcIn: 0.5 })]),
    tr('t', 'text', [it('t1', 1, 2)]),
  ] as any,
});

test('timeToX and xToTime are inverses', () => {
  for (const [t, zoom, scroll] of [[0, 100, 0], [7.25, 100, 500], [3, 37.5, 12], [120, 8, 900]]) {
    assert.ok(Math.abs(xToTime(timeToX(t, zoom, scroll), zoom, scroll) - t) < 1e-9);
    assert.ok(Math.abs(timeToX(xToTime(t * 10, zoom, scroll), zoom, scroll) - t * 10) < 1e-9);
  }
  assert.equal(timeToX(7, 100, 500), 200);
});

test('visibleRange: a 1000 px view at 100 px/s scrolled 500 px shows 5–15 s', () => {
  assert.deepEqual(visibleRange(1000, 100, 500), [5, 15]);
});

test('spansOf: Main Video in play order, anchored items where their speech plays, cut-out speech null', () => {
  const tl = fixture();
  const sp = spansOf(tl, timelineSegs(tl));
  assert.deepEqual(sp.get('v1'), { start: 0, end: 5 });
  assert.deepEqual(sp.get('v2'), { start: 5, end: 8 });
  assert.deepEqual(sp.get('c1'), { start: 2, end: 3 });
  assert.equal(sp.get('cx'), null);
  assert.deepEqual(sp.get('t1'), { start: 1, end: 2 });
});

test('nextEdit: next and previous edit point, null past the ends', () => {
  const pts = [0, 2, 5, 8];
  assert.equal(nextEdit(pts, 2, 1), 5);
  assert.equal(nextEdit(pts, 2, -1), 0);
  assert.equal(nextEdit(pts, 3, -1), 2);
  assert.equal(nextEdit(pts, 8, 1), null);
  assert.equal(nextEdit(pts, 0, -1), null);
});

test('clampTrim: Main Video stays inside the source and off its neighbours\' source; timed overlays keep srcIn ≥ 0 and the clip length', () => {
  const tl = fixture();
  const sp = spansOf(tl, timelineSegs(tl));
  // v1 source 10–15: head can reach source 0 (to −10, then 0 on the timeline is the floor of its own trim), tail stops at v2's source 20.
  assert.equal(clampTrim(tl, sp, 'v1', 'end', 50, 30), 10);
  assert.equal(clampTrim(tl, sp, 'v1', 'start', -20, 30), -10);
  // v2 source 20–23 at 5–8: head stops at v1's srcOut 15, tail at srcDur 25.
  assert.equal(clampTrim(tl, sp, 'v2', 'start', -5, 25), 0);
  assert.equal(clampTrim(tl, sp, 'v2', 'end', 20, 25), 10);
  // b1 at 6–7 from clip time 0.5: head to 5.5 at most early, tail to 6 + 4 − 0.5 with a 4 s clip.
  assert.equal(clampTrim(tl, sp, 'b1', 'start', 2, 25), 5.5);
  assert.equal(clampTrim(tl, sp, 'b1', 'end', 20, 25, 4), 9.5);
  assert.equal(clampTrim(tl, sp, 'b1', 'end', 20, 25), 20, 'no clip length: no tail clamp');
  assert.equal(clampTrim(tl, sp, 't1', 'start', -3, 25), 0, 'text: not before 0');
});

test('boxSelect: items on the rows in the box whose span overlaps its times', () => {
  const tl = fixture();
  const sp = spansOf(tl, timelineSegs(tl));
  assert.deepEqual(boxSelect(tl, sp, 1.5, 2.5, 1, 3).sort(), ['c1', 't1']);
  assert.deepEqual(boxSelect(tl, sp, 4, 6, 0, 0).sort(), ['v1', 'v2']);
  assert.deepEqual(boxSelect(tl, sp, 9, 10, 0, 3), []);
});

test('snapMove snaps whichever edge is closer and says where', () => {
  assert.deepEqual(snapMove(1.97, 1, [2, 10], 100), { start: 2, at: 2 }, 'start edge');
  assert.deepEqual(snapMove(1.04, 1, [2, 10], 100), { start: 1, at: 2 }, 'end edge');
  assert.deepEqual(snapMove(4, 1, [2, 10], 100), { start: 4, at: null }, 'nothing near');
});

test('clampTrim is one-sided, so its bound can be found once at pointerdown (±Infinity) and applied with max/min', () => {
  const tl = fixture();
  const sp = spansOf(tl, timelineSegs(tl));
  for (const [id, edge, clip] of [['v1', 'start'], ['v1', 'end'], ['v2', 'end'], ['b1', 'start'], ['b1', 'end', 2], ['b1', 'end'], ['t1', 'start']] as [string, 'start' | 'end', number?][]) {
    const bound = clampTrim(tl, sp, id, edge, edge === 'start' ? -Infinity : Infinity, 30, clip);
    for (const to of [-5, 0, 1.5, 4, 6.2, 9, 40]) assert.equal(edge === 'start' ? Math.max(to, bound) : Math.min(to, bound), clampTrim(tl, sp, id, edge, to, 30, clip), `${id} ${edge} ${to}`);
  }
});
