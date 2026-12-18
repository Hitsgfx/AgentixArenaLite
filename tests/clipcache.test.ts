import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeAuto, previewUrlOf } from '../src/lib/automatch.ts';
import { fetchForExport, clearExportCache, driveIds, previewId } from '../src/lib/clipcache.ts';
import { anchoredTime, type Timeline, type Item } from '../src/lib/tracks.ts';
import type { LibRow } from '../src/lib/libindex.ts';

const row = (id: string, preview_id = ''): LibRow => ({
  id, name: `${id}.mp4`, tab: 'broll', folder_path: '', mime: 'video/mp4', size: null, duration_s: 5, width: null, height: null, orientation: '',
  thumb_id: '', preview_id, subject: '', mood: '', colour: '', bpm: null, people: null, license: '', updated: '',
});
const tr = (kind: string, items: Item[], extra = {}) => ({ id: kind, kind, name: kind, items, muted: false, hidden: false, locked: false, ...extra }) as Timeline['tracks'][number];
// Main Video: src 0–5 then 7–10 (a 2 s cut), so output 0–5 then 5–8.
const tl = (broll: Item[] = []): Timeline => ({
  version: 1, shotEdits: {},
  tracks: [
    tr('video', [{ id: 'v1', start: 0, end: 5, srcIn: 0, srcOut: 5, props: { auto: true } }, { id: 'v2', start: 5, end: 8, srcIn: 7, srcOut: 10, props: { auto: true } }]),
    tr('broll', broll), tr('broll', []),
  ],
});
const P = (shotKey: string, start: number, end: number, rowId = 'r1') => ({ shotKey, start, end, rowId, score: 2 });
const rows = [row('r1', 'p1'), row('r2')];

test('placeAuto: real drive items on the first broll track, mode full, anchored to the shot source', () => {
  const out = placeAuto(tl(), [P('s1', 1, 3), P('s2', 4, 5, 'r2')], rows);
  const [a, b] = out.tracks[1].items;
  assert.equal(out.tracks[1].items.length, 2);
  assert.equal(out.tracks[2].items.length, 0);
  assert.deepEqual(a.asset, { kind: 'drive', id: 'r1', previewUrl: previewUrlOf(rows[0]) });
  assert.deepEqual(b.asset, { kind: 'drive', id: 'r2' }); // no preview rendition: no previewUrl
  assert.equal(a.props.mode, 'full');
  assert.notEqual(a.props.auto, true);
  assert.deepEqual([a.start, a.end, a.anchor], [1, 3, { srcS: 1, srcE: 3 }]);
});

test('placeAuto: a shot ending exactly at a cut keeps its end in the seg it ends', () => {
  const [a] = placeAuto(tl(), [P('s1', 3, 5)], rows).tracks[1].items;
  assert.deepEqual(a.anchor, { srcS: 3, srcE: 5 });
  const [b] = placeAuto(tl(), [P('s1', 4, 6)], rows).tracks[1].items; // spans the cut
  assert.deepEqual(b.anchor, { srcS: 4, srcE: 8 });
  assert.deepEqual(anchoredTime(tl(), b.anchor!), { start: 4, end: 6 });
});

test('placeAuto: skips shots with B-roll (auto or real) and overlaps with real items; inputs untouched', () => {
  const base = tl([
    { id: 'auto:broll:s1', start: 0, end: 2, props: { auto: true, shotKey: 's1' } },
    { id: 'h', start: 6, end: 7, props: { mode: 'full' } },
  ]);
  const before = structuredClone(base);
  const out = placeAuto(base, [P('s1', 0, 2), P('s2', 5.5, 6.5), P('s3', 3, 4)], rows);
  assert.deepEqual(out.tracks[1].items.map((i) => i.id.startsWith('auto') || i.id === 'h' ? i.id : i.props.shotKey), ['auto:broll:s1', 'h', 's3']);
  assert.deepEqual(base, before);
});

test('placeAuto: a second run adds nothing; unknown rows and no broll track are skipped', () => {
  const once = placeAuto(tl(), [P('s1', 1, 3)], rows);
  assert.equal(placeAuto(once, [P('s1', 1, 3)], rows).tracks[1].items.length, 1);
  assert.equal(placeAuto(tl(), [P('s1', 1, 3, 'gone')], rows).tracks[1].items.length, 0);
  const none: Timeline = { ...tl(), tracks: tl().tracks.filter((t) => t.kind !== 'broll') };
  assert.equal(placeAuto(none, [P('s1', 1, 3)], rows), none);
});

test('driveIds: hand drive assets on live tracks, once each', () => {
  const t = tl([
    { id: 'a', start: 0, end: 1, asset: { kind: 'drive', id: 'd1' }, props: {} },
    { id: 'b', start: 2, end: 3, asset: { kind: 'drive', id: 'd1' }, props: {} },
    { id: 'c', start: 2, end: 3, asset: { kind: 'local', id: 'l1' }, props: {} },
    { id: 'd', start: 2, end: 3, asset: { kind: 'drive', id: 'd2' }, props: { auto: true } },
  ]);
  t.tracks.push(tr('music', [{ id: 'm', start: 0, end: 8, asset: { kind: 'drive', id: 'd3' }, props: {} }]));
  t.tracks.push(tr('broll', [{ id: 'x', start: 0, end: 8, asset: { kind: 'drive', id: 'd4' }, props: {} }], { hidden: true }));
  assert.deepEqual(driveIds(t), ['d1', 'd3']);
});

test('previewId: the preview file named in previewUrl, else the clip itself', () => {
  assert.equal(previewId({ kind: 'drive', id: 'r1', previewUrl: previewUrlOf(rows[0]) }), 'p1');
  assert.equal(previewId({ kind: 'drive', id: 'r2' }), 'r2');
});

test('fetchForExport fills an in-memory map once per id; clearExportCache empties it', async () => {
  const got: string[] = [];
  const m = await fetchForExport(['a', 'b', 'a'], undefined, async (id) => { got.push(id); return new Blob([id]); });
  assert.deepEqual(got, ['a', 'b']);
  assert.equal(m.size, 2);
  clearExportCache();
  assert.equal(m.size, 0);
});

test('fetchForExport: a cancel ends as "cancelled" and leaves nothing cached', async () => {
  const ac = new AbortController();
  const m = fetchForExport(['a', 'b'], ac.signal, async (id) => { if (id === 'b') { ac.abort(); throw Object.assign(new Error('x'), { name: 'AbortError' }); } return new Blob([id]); });
  await assert.rejects(m, /^Error: cancelled$/);
  const again = await fetchForExport([], undefined, async () => new Blob());
  assert.equal(again.size, 0);
});
