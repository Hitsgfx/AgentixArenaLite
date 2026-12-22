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
  assert.deepEqual(asked, ['a1@1.5', 'd1@0.5'], 'o.frame is asked first for drive assets too (R12)');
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

test('a detached plain hook still draws its words; stat and behind text items are refused', async () => {
  const { detach } = await import('../src/lib/tracks.ts');
  const edits = { ...proj.shotEdits, w8: { layout: 'behind' as const } };
  const p = { ...proj, shotEdits: edits };
  const tl0 = defaultTimeline(buildEdit(words, 10, pack, 1, { edits, hook: 'lower' }), p);
  for (const key of ['w4', 'w8']) assert.ok(detach(tl0, tl0.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === key)!.id, p, pack.group).refused, key);
  for (const key of ['w0']) {
    const tx = tl0.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === key)!;
    const { tl } = detach(tl0, tx.id, p, pack.group);
    const drawn: string[] = [];
    const ctx = new Proxy({}, { get: (_t, k) => k === 'fillText' ? (s: string) => drawn.push(s) : () => ({ width: 0 }), set: () => true }) as unknown as CanvasRenderingContext2D;
    drawOverlays(ctx, 1080, 1920, tl, (tx.start + tx.end) / 2, { frame: () => null, pack, capStyle: 'box' });
    assert.equal(drawn.length, 1, key);
    assert.ok(drawn[0].trim(), `${key} has words`);
  }
});

// Web Audio is not in Node: a minimal AudioBuffer, enough for buildBed.
class FakeAB {
  length: number; numberOfChannels: number; sampleRate: number; ch: Float32Array[];
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) { this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate; this.ch = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); }
  getChannelData(c: number) { return this.ch[c]; }
  copyToChannel(s: Float32Array, c: number) { this.ch[c].set(s); }
}
const tone = (sr: number, secs: number, v = 0.3) => { const b = new FakeAB({ length: sr * secs, numberOfChannels: 2, sampleRate: sr }); b.ch.forEach((d) => d.fill(v)); return b as unknown as AudioBuffer; };

test('R7/R8: detached auto music is a gen asset in bedInputs, renders non-silent, and ducks under speech at musicVol', async () => {
  (globalThis as any).AudioBuffer = FakeAB;
  const { detach } = await import('../src/lib/tracks.ts');
  const { timelineBed } = await import('../src/lib/overlay.ts');
  const { soundOf } = await import('../src/lib/sound.ts');
  const edit = buildEdit(words, 10, pack, 1, { edits: proj.shotEdits });
  const tl0 = defaultTimeline(edit, proj);
  const mu = tl0.tracks.find((t) => t.kind === 'music')!.items[0];
  const { tl } = detach(tl0, mu.id, proj, pack.group);
  const ins = bedInputs(tl);
  assert.equal(ins.length, 1);
  assert.equal(ins[0].asset.kind, 'gen');
  const sr = 800;
  const loop = async () => ({ buf: tone(sr, 2), loop: 2 });
  const at = async (s: any, t: number) => {
    const b = (await timelineBed(edit, tl, soundOf(s), { sr, decode: async () => null, loop }))!;
    return Math.abs(b.getChannelData(0)[Math.round(t * sr)]);
  };
  assert.ok((await at({}, 3)) > 0.01, 'non-silent');
  assert.ok((await at({ duck: true }, 3)) < (await at({ duck: false }, 3)), 'ducked under speech');
  assert.ok((await at({ musicVol: 1 }, 3)) > (await at({ musicVol: 0.5 }, 3)), 'musicVol');
});

test('R9 itemSpan: an anchored item follows a cut, an unanchored one does not, a cut-out one is skipped', async () => {
  const { itemSpan } = await import('../src/lib/overlay.ts');
  const tl = fresh();
  tl.tracks[0].items = [{ id: 'a', start: 0, end: 2, srcIn: 0, srcOut: 2, props: {} }, { id: 'b', start: 2, end: 9, srcIn: 3, srcOut: 10, props: {} }];
  const anch = { id: 'x', start: 5, end: 6, anchor: { srcS: 5, srcE: 6 }, props: {} };
  const point = { id: 'p', start: 5, end: 5.5, anchor: { srcS: 5, srcE: 5 }, props: {} };
  const free = { id: 'y', start: 5, end: 6, props: {} };
  const gone = { id: 'z', start: 2, end: 3, anchor: { srcS: 2.2, srcE: 2.8 }, props: {} };
  assert.deepEqual(itemSpan(tl, anch), { start: 4, end: 5 });
  assert.deepEqual(itemSpan(tl, point), { start: 4, end: 4.5 });
  assert.deepEqual(itemSpan(tl, free), { start: 5, end: 6 });
  assert.equal(itemSpan(tl, gone), null);
  const tr = tl.tracks.find((t) => t.kind === 'text')!;
  tr.items = [{ ...anch, props: { text: 'a' } }, { ...gone, props: { text: 'g' } }];
  assert.deepEqual(itemsAt(tl, 4.5, ['text']).map((x) => x.item.id), ['x']);
  assert.deepEqual(itemsAt(tl, 2.5, ['text']).map((x) => x.item.id), []);
});

test('itemsAt skips auto items before any span work and derives the Main Video segs once per call', () => {
  const tl = fresh();
  const main = tl.tracks.find((t) => t.kind === 'video')!;
  let reads = 0;
  const items = main.items;
  Object.defineProperty(main, 'items', { get: () => { reads++; return items; } });
  const tx = tl.tracks.find((t) => t.kind === 'text')!;
  assert.ok(tx.items.length && tx.items.every((i) => i.anchor && i.props.auto === true), 'anchored auto text items');
  assert.deepEqual(itemsAt(tl, 1, ['text']), []);
  assert.equal(reads, 0, 'no segs derived for auto items');
  tx.items = tx.items.map((i) => ({ ...i, props: { ...i.props, auto: false } }));
  assert.ok(tx.items.length >= 2);
  itemsAt(tl, 1, ['text']);
  assert.equal(reads, 1, 'segs derived once for all anchored items');
  reads = 0;
  bedInputs(tl);
  assert.equal(reads, 0, 'bedInputs: auto items cost nothing');
});

const gate = (t: number) => ({ id: 'fx', start: t, end: t + 0.5, asset: { kind: 'gen' as const, id: 'click' }, keys: { volume: [{ t: 0, v: 0, ease: 'hold' as const }, { t: 0.3, v: 1, ease: 'hold' as const }] }, props: {} });
const sfxTl = (items: any[]) => ({ version: 1 as const, shotEdits: {}, tracks: [
  { id: 'v', kind: 'video' as const, name: 'v', muted: false, hidden: false, locked: false, items: [{ id: 'm', start: 0, end: 10, srcIn: 0, srcOut: 10, props: {} }] },
  { id: 's', kind: 'sfx' as const, name: 's', muted: false, hidden: false, locked: false, items },
] });

test('M3 gen SFX volume curve runs in item time, not buffer time (anchor 0.2 s)', async () => {
  (globalThis as any).AudioBuffer = FakeAB;
  const { timelineBed } = await import('../src/lib/overlay.ts');
  const { soundOf } = await import('../src/lib/sound.ts');
  const edit = buildEdit(words, 10, pack, 1, {});
  const sr = 1000;
  const sfx = async () => ({ buf: tone(sr, 1, 0.5), anchor: 0.2, level: 1 });
  const b = (await timelineBed(edit, sfxTl([gate(5)]), soundOf({}), { sr, decode: async () => null, sfx }))!;
  const at = (t: number) => Math.abs(b.getChannelData(0)[Math.round(t * sr)]);
  assert.equal(at(5.2), 0, 'item-local 0.2 s is before the 0.3 s key: silent');
  assert.ok(at(5.4) > 0.01, 'item-local 0.4 s is after it: audible');
});

test('M5 timelineBed skips an item whose loop/sfx render fails, and stops on abort', async () => {
  (globalThis as any).AudioBuffer = FakeAB;
  const { timelineBed } = await import('../src/lib/overlay.ts');
  const { soundOf } = await import('../src/lib/sound.ts');
  const edit = buildEdit(words, 10, pack, 1, {});
  const sr = 1000;
  const bad = { ...gate(2), id: 'bad', asset: { kind: 'gen' as const, id: 'whoosh' } };
  const sfx = async (id: string) => { if (id === 'whoosh') throw new Error('no render'); return { buf: tone(sr, 1, 0.5), anchor: 0, level: 1 }; };
  const b = (await timelineBed(edit, sfxTl([bad, gate(5)]), soundOf({}), { sr, decode: async () => null, sfx }))!;
  assert.ok(Math.abs(b.getChannelData(0)[Math.round(5.4 * sr)]) > 0.01, 'the good item still plays');
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(timelineBed(edit, sfxTl([gate(5)]), soundOf({}), { sr, decode: async () => null, sfx, signal: ac.signal }), /cancelled/);
});

const driveTl = (kind: 'broll' | 'music') => ({ version: 1 as const, shotEdits: {}, tracks: [
  { id: 'v', kind: 'video' as const, name: 'v', muted: false, hidden: false, locked: false, items: [{ id: 'm', start: 0, end: 10, srcIn: 0, srcOut: 10, props: {} }] },
  { id: 'k', kind, name: 'k', muted: false, hidden: false, locked: false, items: [{ id: 'd', start: 1, end: 3, asset: { kind: 'drive' as const, id: 'drv1' }, props: {} }] },
] });

test('R12 a drive B-roll item draws through overlayFrames in the export frame lookup', async () => {
  const { frameLookup, itemsAt: at, localT } = await import('../src/lib/overlay.ts');
  const tl = driveTl('broll');
  const t = 1.5;
  // what an overlayFrames(frameIdx, t) callback returns: keyed like bx.items, `${asset.id}@${localT(item, t, start)}`
  const extra = new Map(at(tl, t, ['broll']).map(({ item, start }) => [`${item.asset!.id}@${localT(item, t, start)}`, { img: {} as CanvasImageSource, w: 100, h: 100 }]));
  const { ctx, calls } = spy();
  drawOverlays(ctx, 1080, 1920, tl, t, { frame: frameLookup(null, extra), pack, capStyle: 'box' });
  assert.ok(calls.includes('drawImage'));
  const s2 = spy();
  drawOverlays(s2.ctx, 1080, 1920, tl, t, { frame: frameLookup(new Map(), null), pack, capStyle: 'box' });
  assert.ok(!s2.calls.includes('drawImage'), 'nothing to draw without a frame');
});

test('R12 a drive music item gets its audio through audioBlob; own and local blobs come first', async () => {
  const { itemBlob, bedInputs: bi } = await import('../src/lib/overlay.ts');
  const tl = driveTl('music');
  const [b] = bi(tl);
  const drv = new Blob(['drive']);
  const asked: string[] = [];
  const audioBlob = async (it: any) => { asked.push(it.asset.id); return drv; };
  assert.equal(await itemBlob(b.item, [], audioBlob), drv);
  assert.deepEqual(asked, ['drv1']);
  assert.equal(await itemBlob(b.item, []), null, 'no audioBlob: silent, as before');
  const own = new Blob(['own']), clip = new Blob(['clip']);
  assert.equal(await itemBlob({ ...b.item, props: { blob: own } }, [], audioBlob), own);
  assert.equal(await itemBlob({ ...b.item, asset: { kind: 'local', id: 'c1' } }, [{ id: 'c1', blob: clip }], audioBlob), clip);
  assert.deepEqual(asked, ['drv1'], 'audioBlob only for non-local assets');
});

test('R12 preview: drawMedia falls back to the registered drive source when o.frame has nothing', async () => {
  const { registerFrameSource } = await import('../src/lib/overlay.ts');
  registerFrameSource('drive', (a) => (a.id === 'drv1' ? { img: {} as CanvasImageSource, w: 10, h: 10 } : null));
  const { ctx, calls } = spy();
  drawOverlays(ctx, 1080, 1920, driveTl('broll'), 1.5, { frame: () => null, pack, capStyle: 'box' });
  assert.ok(calls.includes('drawImage'));
});
