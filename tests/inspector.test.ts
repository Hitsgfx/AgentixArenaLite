import { test } from 'node:test';
import assert from 'node:assert/strict';
import { type Timeline, type Item } from '../src/lib/tracks.ts';
import { keyDiamonds } from '../src/lib/tlview.ts';
import { moveKey, removeKey, setProps, moveTrack, type Result } from '../src/lib/tledit.ts';

const it = (id: string, start: number, end: number, extra: Partial<Item> = {}): Item => ({ id, start, end, props: {}, ...extra });
const tr = (id: string, kind: any, items: Item[], extra = {}) => ({ id, kind, name: id, items, muted: false, hidden: false, locked: false, ...extra });
const k = (t: number, v: number) => ({ t, v, ease: 'linear' as const });
const fixture = (): Timeline => ({
  version: 1, shotEdits: {},
  tracks: [
    tr('v', 'video', [it('v1', 0, 8, { srcIn: 0, srcOut: 8, props: { auto: true } })]),
    tr('b', 'broll', [it('b1', 2, 6, { keys: { scale: [k(0, 1), k(3, 1.2)], opacity: [k(1, 1)] } })]),
    tr('t', 'text', [it('ta', 1, 2, { props: { auto: true } })]),
    tr('L', 'media', [it('l1', 1, 3, { keys: { x: [k(0, 0.5)] } })], { locked: true }),
  ] as any,
});
const ok = (r: Result) => { assert.equal(r.ok, true, r.ok ? '' : r.reason); return (r as { tl: Timeline }).tl; };
const find = (tl: Timeline, id: string) => tl.tracks.flatMap((t) => t.items).find((i) => i.id === id)!;

test('keyDiamonds: sorted absolute times (item.start + k.t); none without keys', () => {
  const b1 = it('b1', 2, 6, { keys: { scale: [k(3, 1.2), k(0, 1), k(1.5, 1.1)] } });
  assert.deepEqual(keyDiamonds(b1, 'scale'), [2, 3.5, 5]);
  assert.deepEqual(keyDiamonds(b1, 'x'), []);
  assert.deepEqual(keyDiamonds(it('n', 0, 1), 'scale'), []);
  assert.deepEqual(keyDiamonds(b1, 'scale', 10), [10, 11.5, 13], 'an anchored item draws them from where it plays');
});

test('moveKey: moves one key, clamped to the item length, replacing a key at the target', () => {
  const t0 = fixture();
  const a = ok(moveKey(t0, 'b1', 'scale', 3, 2));
  assert.deepEqual(find(a, 'b1').keys!.scale, [k(0, 1), k(2, 1.2)]);
  assert.deepEqual(find(a, 'b1').keys!.opacity, [k(1, 1)], 'other props untouched');
  assert.deepEqual(find(ok(moveKey(t0, 'b1', 'scale', 0, 99)), 'b1').keys!.scale, [k(3, 1.2), k(4, 1)], 'clamped to the 4 s item');
  assert.deepEqual(find(ok(moveKey(t0, 'b1', 'scale', 3, -2)), 'b1').keys!.scale, [k(0, 1.2)], 'clamped to 0; the key there is replaced');
  assert.equal(moveKey(t0, 'b1', 'scale', 1.7, 2).ok, false, 'no key there');
  assert.match((moveKey(t0, 'l1', 'x', 0, 1) as { reason: string }).reason, /locked/i);
  assert.equal(moveKey(t0, 'v1', 'x', 0, 1).ok, false, 'Main Video has no keys');
  const snap = structuredClone(t0);
  moveKey(t0, 'b1', 'scale', 3, 2);
  assert.deepEqual(t0, snap, 'input untouched');
});

test('removeKey: drops the key at t; the last one removes the prop', () => {
  const t0 = fixture();
  assert.deepEqual(find(removeKey(t0, 'b1', 'scale', 3), 'b1').keys!.scale, [k(0, 1)]);
  const r = find(removeKey(t0, 'b1', 'opacity', 1), 'b1');
  assert.equal('opacity' in r.keys!, false);
  assert.equal(removeKey(t0, 'b1', 'scale', 2), t0, 'no key there: same timeline');
  assert.equal(removeKey(t0, 'l1', 'x', 0), t0, 'locked: same timeline');
});

test('setProps: patches props (undefined deletes); Main Video allowed, auto overlay and locked refused', () => {
  const t0 = fixture();
  assert.equal(find(ok(setProps(t0, 'v1', { layout: 'split' })), 'v1').props.layout, 'split');
  const back = ok(setProps(ok(setProps(t0, 'v1', { layout: 'split' })), 'v1', { layout: undefined }));
  assert.equal('layout' in find(back, 'v1').props, false, 'undefined = Auto');
  assert.equal(find(back, 'v1').props.auto, true);
  assert.deepEqual(setProps(t0, 'ta', { text: 'x' }), { ok: false, reason: 'detach first' });
  assert.match((setProps(t0, 'l1', { x: 1 }) as { reason: string }).reason, /locked/i);
  assert.equal(setProps(t0, 'gone', {}).ok, false);
});

test('moveTrack: Main Video stays first', () => {
  const t0 = fixture();
  assert.deepEqual(moveTrack(t0, 't', 0).tracks.map((t) => t.id), ['v', 't', 'b', 'L'], 'nothing goes above Main Video');
  assert.equal(moveTrack(t0, 'v', 2), t0, 'Main Video does not move');
  assert.deepEqual(moveTrack(t0, 'b', 99).tracks.map((t) => t.id), ['v', 't', 'L', 'b']);
});

test('moveTrack: refuses a move that changes which track is first of its kind (R15 gate / auto items live there)', () => {
  const t0: Timeline = { ...fixture(), tracks: [...fixture().tracks, tr('b2', 'broll', [], { hidden: true }) as any] };
  // order: v, b, t, L, b2
  assert.equal(moveTrack(t0, 'b2', 1), t0, 'a second B-roll track cannot go above the first');
  assert.equal(moveTrack(t0, 'b', 4), t0, 'the first B-roll track cannot go below the second');
  assert.deepEqual(moveTrack(t0, 'b2', 2).tracks.map((t) => t.id), ['v', 'b', 'b2', 't', 'L'], 'moving it among other kinds is fine');
  assert.deepEqual(moveTrack(t0, 'b', 3).tracks.map((t) => t.id), ['v', 't', 'L', 'b', 'b2']);
});
