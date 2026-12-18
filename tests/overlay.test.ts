import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { defaultTimeline } from '../src/lib/tracks.ts';
import { sampleKey, itemsAt, drawOverlays, bedInputs } from '../src/lib/overlay.ts';

const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const words = T.map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 }));
const pack = PACKS[0];
const proj = { srcDur: 10, words, shotEdits: { w12: { broll: { id: 'b1', mode: 'full' as const } } }, brolls: [], userSfx: [{ id: 'u1', name: 'boom', blob: null, t: 1 }], sound: { music: 'auto' } } as any;
const fresh = () => defaultTimeline(buildEdit(words, 10, pack, 1, { edits: proj.shotEdits }), proj);

/** A ctx that records every property read or method call. */
function spy() {
  const calls: string[] = [];
  const ctx = new Proxy({}, { get: (_t, k) => { calls.push(String(k)); return () => ({ width: 0 }); }, set: (_t, k) => { calls.push(`set ${String(k)}`); return true; } });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

test('sampleKey: linear midpoint', () => {
  assert.equal(sampleKey([{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 10, ease: 'linear' }], 0.5, 0), 5);
});

test('sampleKey: hold keeps the earlier value until the next key', () => {
  const k = [{ t: 0, v: 2, ease: 'hold' as const }, { t: 1, v: 8, ease: 'linear' as const }];
  assert.equal(sampleKey(k, 0.99, 0), 2);
  assert.equal(sampleKey(k, 1, 0), 8);
});

test('sampleKey: before the first key and after the last', () => {
  const k = [{ t: 1, v: 3, ease: 'out' as const }, { t: 2, v: 7, ease: 'inOut' as const }];
  assert.equal(sampleKey(k, 0, 0), 3);
  assert.equal(sampleKey(k, 5, 0), 7);
  const mid = sampleKey(k, 1.5, 0);
  assert.ok(mid > 3 && mid < 7);
});

test('sampleKey: no keys gives the fallback', () => {
  assert.equal(sampleKey(undefined, 1, 42), 42);
  assert.equal(sampleKey([], 1, 42), 42);
});

test('itemsAt skips hidden tracks and keeps track order', () => {
  const tr = (id: string, hidden = false) => ({ id, kind: 'text' as const, name: id, muted: false, hidden, locked: false, items: [{ id: `${id}-i`, start: 0, end: 2, props: {} }] });
  const tl = { version: 1 as const, shotEdits: {}, tracks: [tr('a'), tr('h', true), tr('b'), { ...tr('m'), muted: true }] };
  assert.deepEqual(itemsAt(tl, 1).map((x) => x.track.id), ['a', 'b']);
  assert.deepEqual(itemsAt(tl, 2).map((x) => x.track.id), [], 'end is exclusive');
  assert.deepEqual(itemsAt(tl, 1, ['broll']).map((x) => x.track.id), []);
});

test('Mirror rule: a fresh defaultTimeline draws nothing and adds nothing to the bed', () => {
  const tl = fresh();
  assert.ok(tl.tracks.some((t) => t.items.length), 'fixture has auto items');
  const { ctx, calls } = spy();
  for (let t = 0; t < 10; t += 0.25) drawOverlays(ctx, 1080, 1920, tl, t, { frame: () => { throw new Error('no frame asked'); }, pack, capStyle: 'box' });
  assert.deepEqual(calls, []);
  assert.deepEqual(bedInputs(tl), []);
});

test('drawOverlays never draws video or caption tracks, even when not auto', () => {
  const tl = fresh();
  for (const t of tl.tracks) if (t.kind === 'video' || t.kind === 'caption') for (const it of t.items) it.props = { ...it.props, auto: false, hand: true, text: 'x' };
  const { ctx, calls } = spy();
  drawOverlays(ctx, 1080, 1920, tl, 1, { frame: () => null, pack, capStyle: 'box' });
  assert.deepEqual(calls, []);
});

test('drawOverlays draws a real text item and asks frames for real media; drive draws nothing until registered', () => {
  const asked: string[] = [];
  const tl = { version: 1 as const, shotEdits: {}, tracks: [
    { id: 'b', kind: 'broll' as const, name: 'b', muted: false, hidden: false, locked: false, items: [
      { id: 'l', start: 0, end: 2, srcIn: 1, asset: { kind: 'local' as const, id: 'a1' }, props: { mode: 'pip' } },
      { id: 'd', start: 0, end: 2, asset: { kind: 'drive' as const, id: 'd1' }, props: {} },
    ] },
    { id: 't', kind: 'text' as const, name: 't', muted: false, hidden: false, locked: false, items: [{ id: 'x', start: 0, end: 2, props: { text: 'Hello', style: 'unknown' } }] },
  ] };
  const { ctx, calls } = spy();
  drawOverlays(ctx, 1080, 1920, tl, 0.5, { frame: (a, lt) => { asked.push(`${a.id}@${lt}`); return null; }, pack, capStyle: 'box' });
  assert.deepEqual(asked, ['a1@1.5']);
  assert.ok(calls.includes('fillText'), 'unknown style draws as plain text');
});

test('bedInputs: real audio items on live tracks only', () => {
  const tl = fresh();
  const sfx = tl.tracks.find((t) => t.kind === 'sfx')!;
  const u = sfx.items.find((i) => i.props.userSfx)!;
  u.props = { ...u.props, auto: false };
  u.keys = { volume: [{ t: 0, v: 0.5, ease: 'linear' }] };
  const r = bedInputs(tl);
  assert.equal(r.length, 1);
  assert.equal(r[0].t, u.start);
  assert.deepEqual(r[0].asset, u.asset);
  assert.deepEqual(r[0].volume, u.keys.volume);
  sfx.muted = true;
  assert.deepEqual(bedInputs(tl), []);
});

test('detached hook, stat and behind text items still draw their words', async () => {
  const { detach } = await import('../src/lib/tracks.ts');
  const edits = { ...proj.shotEdits, w8: { layout: 'behind' as const } };
  const p = { ...proj, shotEdits: edits };
  const tl0 = defaultTimeline(buildEdit(words, 10, pack, 1, { edits }), p);
  for (const key of ['w0', 'w4', 'w8']) {
    const tx = tl0.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === key)!;
    const { tl } = detach(tl0, tx.id, p);
    const drawn: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => k === 'fillText' ? (s: string) => drawn.push(s) : () => ({ width: 0 }), set: () => true }) as unknown as CanvasRenderingContext2D;
    drawOverlays(ctx, 1080, 1920, tl, (tx.start + tx.end) / 2, { frame: () => null, pack, capStyle: 'box' });
    assert.equal(drawn.length, 1, key);
    assert.ok(drawn[0].trim(), `${key} has words`);
  }
});
