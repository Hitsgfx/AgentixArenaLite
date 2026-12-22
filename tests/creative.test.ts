import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outToSrc, type Edit, type Shot, type Word } from '../src/lib/style.ts';
import { defaultTimeline } from '../src/lib/tracks.ts';
import { itemsAt } from '../src/lib/overlay.ts';
import { creativeItems, withCreative, hasCreative, faceBox, slotBox, pickSlot, SLOTS, CREATIVE } from '../src/lib/creative.ts';

// Output timeline: a word every 0.5 s for 12 s; the source has a 1 s pause cut out at 6 s (after it, source = output + 1).
const ws: Word[] = [];
for (let i = 0; i < 24; i++) ws.push({ w: i === 2 ? 'Money' : i === 9 ? 'Invest' : i === 14 ? 'Growth' : i === 21 ? 'Follow' : `w${i}`, s: i * 0.5, e: i * 0.5 + 0.4, i });
const segs = [{ srcS: 0, srcE: 6, outS: 0, outE: 6 }, { srcS: 7, srcE: 13, outS: 6, outE: 12 }];
const shot = (i: number, outS: number, outE: number, kw: string, extra: Partial<Shot> = {}): Shot =>
  ({ key: `w${i}`, outS, outE, layout: 'full', auto: 'full', zoom: 1, text: '', kw, ...extra });
const edit = (shots: Shot[]): Edit => ({ duration: 12, segs, words: ws, shots, caps: [], hookEnd: 0 });
// shots: 0–3 s (3 s), 3–4.5 s (1.5 s, too short), 4.5–7 s (2.5 s), 7–9 s (exactly 2 s), 9–12 s (3 s)
const E = () => edit([shot(0, 0, 3, 'Money'), shot(6, 3, 4.5, 'w7'), shot(9, 4.5, 7, 'Invest'), shot(14, 7, 9, 'Growth'), shot(18, 9, 12, 'Follow')]);
const overlaps = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const boxOf = (it: { props: Record<string, unknown> }) => slotBox(it.props.x as number, it.props.y as number);

test('no items on shots under 2 s; at most one per shot', () => {
  const items = creativeItems(E(), 1);
  const keys = items.map((i) => i.props.shotKey);
  assert.deepEqual(keys, ['w0', 'w9', 'w14', 'w18'], 'the 1.5 s shot is skipped, the 2 s one kept');
  assert.equal(new Set(keys).size, keys.length);
});

test('items are real kinetic text items with the key word plus up to 3 neighbours', () => {
  for (const it of creativeItems(E(), 1)) {
    assert.equal(it.props.style, 'kinetic');
    assert.notEqual(it.props.auto, true);
    const words = String(it.props.text).split(' ');
    assert.ok(words.includes(it.props.kw as string), `${it.props.text} has ${it.props.kw}`);
    assert.ok(words.length >= 2 && words.length <= 4);
  }
});

test('the same seed gives the same output; positions cycle', () => {
  assert.deepEqual(creativeItems(E(), 7, { x: 0.5, y: 0.3 }), creativeItems(E(), 7, { x: 0.5, y: 0.3 }));
  const pos = creativeItems(E(), 7, { x: 0.5, y: 0.3 }).map((i) => `${i.props.x},${i.props.y}`);
  assert.equal(new Set(pos).size, 4, 'four items, four different slots');
});

test('anchored to the phrase source range, so items follow cuts', () => {
  const it = creativeItems(E(), 1).find((i) => i.props.shotKey === 'w14')!; // 'Growth' at output 7 s = source 8 s
  assert.ok(it.anchor!.srcS > it.start + 0.9, 'source time, not output time');
  assert.ok(Math.abs(it.anchor!.srcS - outToSrc(segs, it.start)) < 1e-9);
  const last = ws.find((w) => Math.abs(w.e - it.end) < 1e-9)!;
  assert.ok(Math.abs(it.anchor!.srcE - (outToSrc(segs, last.s) + 0.4)) < 1e-9);
  // the phrase straddling the 6 s cut ends in the second seg, not on the boundary
  const inv = creativeItems(E(), 1).find((i) => i.props.shotKey === 'w9')!;
  assert.ok(inv.anchor!.srcE > inv.anchor!.srcS);
});

test('shots that already carry a graphic get no creative text', () => {
  const e = edit([shot(0, 0, 3, 'Money', { mg: { kind: 'keyword', text: 'Money', sub: '', icon: '' } }), shot(9, 4.5, 7, 'Invest', { behind: 'Invest' }), shot(14, 7, 9, 'Growth', { layout: 'split' })]);
  assert.deepEqual(creativeItems(e, 1), []);
});

test('no item overlaps the face rect, wherever the face is', () => {
  for (const x of [0.1, 0.2, 0.3, 0.5, 0.7, 0.8, 0.9]) for (const y of [0.15, 0.25, 0.35, 0.45, 0.55]) {
    const face = { x, y };
    for (const seed of [1, 2, 3]) for (const it of creativeItems(E(), seed, face)) assert.ok(!overlaps(boxOf(it), faceBox(face)), `face ${x},${y} seed ${seed}`);
  }
  // a face pinned inside a slot never gets that slot
  for (const s of SLOTS) for (const it of creativeItems(E(), 5, { x: s.x, y: s.y })) assert.ok(it.props.x !== s.x || it.props.y !== s.y);
});

test('when the face covers every slot, the item goes to the bottom-safe area above the captions', () => {
  const big = { x: 0, y: 0, w: 1, h: 0.6 };
  const p = pickSlot(0, big);
  assert.ok(SLOTS.every((s) => s !== p));
  const b = slotBox(p.x, p.y);
  assert.ok(b.y > Math.max(...SLOTS.map((s) => slotBox(s.x, s.y).y)), 'below the mid slots');
  assert.ok(b.y + b.h < 0.785, 'above the tall-format caption line');
});

test('withCreative adds one "Creative" text track after the others, is idempotent, and removes it', () => {
  const e = E();
  const tl = defaultTimeline(e, { srcDur: 13, words: ws, shotEdits: {}, brolls: [], userSfx: [], sound: { music: 'off' } } as any);
  const on = withCreative(tl, creativeItems(e, 1));
  const ct = on.tracks.filter((t) => t.name === CREATIVE);
  assert.equal(ct.length, 1);
  assert.equal(ct[0].kind, 'text');
  assert.equal(on.tracks[on.tracks.length - 1], ct[0], 'appended: the first text track stays the auto MG track');
  assert.equal(on.tracks.find((t) => t.kind === 'text')!.name, 'Text');
  assert.equal(withCreative(on, creativeItems(e, 1)), on, 'on twice: same object, nothing to commit');
  const off = withCreative(on, null);
  assert.equal(off.tracks.length, tl.tracks.length);
  assert.ok(!off.tracks.some((t) => t.name === CREATIVE));
  assert.equal(withCreative(tl, null), tl, 'off when already off: same object');
  // drawn by the overlay pass at the phrase's time
  const it = ct[0].items[0];
  assert.ok(itemsAt(on, it.start + 0.1, ['text']).some((x) => x.item.id === it.id));
});

test('the Creative track is found by its id, not its name: rename + toggle never makes a second one', () => {
  const tl0 = defaultTimeline(E(), { srcDur: 13, words: ws, shotEdits: {}, brolls: [], userSfx: [], sound: {} } as any);
  const on = withCreative(tl0, creativeItems(E(), 1));
  const renamed = { ...on, tracks: on.tracks.map((t) => (t.id === 'creative' ? { ...t, name: 'My phrases' } : t)) };
  assert.equal(withCreative(renamed, creativeItems(E(), 1)), renamed, 'still on: same tl');
  assert.equal(hasCreative(renamed), true);
  const off = withCreative(renamed, null);
  assert.equal(off.tracks.some((t) => t.id === 'creative'), false);
  assert.equal(hasCreative(off), false);
});
