import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LAYOUT_NAMES } from '../src/lib/timeline.ts';
import { windowRect, cardRects, CARD_LAYOUTS } from '../src/lib/layouts.ts';
import { ASPECTS, PACKS } from '../src/lib/packs.ts';
import { buildEdit } from '../src/lib/style.ts';

test('names of the card layouts', () => {
  assert.equal(LAYOUT_NAMES.float, 'Floating card');
  assert.equal(LAYOUT_NAMES.gallery, 'Gallery cards');
  assert.equal(LAYOUT_NAMES.stacked, 'Stacked cards');
});

const inside = (r: { x: number; y: number; w: number; h: number }, W: number, H: number) =>
  [r.x, r.y, r.w, r.h].every(Number.isFinite) && r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= W + 1e-6 && r.y + r.h <= H + 1e-6;
const overlap = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const [asp, { w: W, h: H }] of Object.entries(ASPECTS)) {
  for (const kind of CARD_LAYOUTS) {
    test(`${kind} at ${asp}: speaker window and cards inside the frame`, () => {
      assert.ok(inside(windowRect(kind, W, H), W, H), JSON.stringify(windowRect(kind, W, H)));
      const cards = cardRects(kind, W, H);
      assert.ok(cards.length >= 1);
      for (const c of cards) assert.ok(inside(c, W, H), JSON.stringify(c));
      // Gallery and stacked: the cards sit beside the speaker, never on it.
      if (kind !== 'float') for (const c of cards) assert.ok(!overlap(c, windowRect(kind, W, H)));
    });
  }
}

test('float keeps the speaker full-frame; gallery shows 2–3 cards', () => {
  assert.deepEqual(windowRect('float', 1080, 1920), { x: 0, y: 0, w: 1080, h: 1920 });
  const n = cardRects('gallery', 1080, 1920).length;
  assert.ok(n >= 2 && n <= 3);
});

test('buildEdit never picks the card layouts on its own', () => {
  const T = ('Most people waste money every month. Here are three tips: save, invest, repeat. ' +
    'About 87 percent of savers quit early. Growth takes patience and real discipline over many years. ' +
    'Compounding works quietly in the background. Start small today with ten dollars. Follow for more tips.').split(' ');
  const words = T.map((w, i) => ({ w, s: i * 0.45, e: i * 0.45 + 0.38 }));
  const dur = T.length * 0.45 + 0.5;
  const bad = new Set<string>(CARD_LAYOUTS);
  for (const pack of PACKS) for (let seed = 1; seed <= 6; seed++) for (const cutout of [false, true]) {
    for (const s of buildEdit(words, dur, pack, seed, { cutout }).shots) {
      assert.ok(!bad.has(s.layout) && !bad.has(s.auto), `${pack.id} seed ${seed}: ${s.layout}`);
    }
  }
});

// Plain talk (no numbers, lists or call to action), so every non-hook shot goes through the layout mix.
const PLAIN = 'Morning light falls across the quiet harbour. Fishermen mend their nets slowly. Gulls circle above the boats. The market opens before sunrise. Everyone gathers near the water.'.split(' ');
const pw = PLAIN.map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 }));
const R18 = (o: object = {}) => buildEdit(pw, pw.length * 0.5, PACKS[0], 3, o);

test('R18 layouts {float: 1} replaces the group mix: every non-hook shot floats', () => {
  const e = R18({ layouts: { float: 1 } });
  assert.ok(e.shots.length > 3);
  assert.equal(e.shots[0].layout, 'full', 'hook');
  for (const s of e.shots.slice(1)) assert.equal(s.layout, 'float', s.key);
});

test('R18 noZoom: zoom 1 on every shot, no punch-in', () => {
  const base = R18({ layouts: { punch: 1, full: 1 } });
  assert.ok(base.shots.some((s) => s.layout === 'punch' && s.zoom > 1), 'fixture has a punch-in');
  for (const s of R18({ layouts: { punch: 1, full: 1 }, noZoom: true }).shots) assert.equal(s.zoom, 1, s.key);
});

test('R18 unset layouts/noZoom: buildEdit output identical; renderEdit passes the project fields', async () => {
  const { renderEdit } = await import('../src/lib/undo.ts');
  assert.deepEqual(R18({ layouts: undefined, noZoom: undefined }), R18());
  const p = { words: pw, srcDur: pw.length * 0.5, seed: 3, shotEdits: {}, cutout: false } as any;
  assert.deepEqual(renderEdit(p, PACKS[0]), buildEdit(pw, pw.length * 0.5, PACKS[0], 3, { edits: {}, cutout: false }));
  const f = renderEdit({ ...p, layoutMix: { float: 1 }, noZoom: true }, PACKS[0]);
  assert.ok(f.shots.slice(1).every((s) => s.layout === 'float' && s.zoom === 1));
});

test('R22 an empty or all-zero layout mix falls back to the group mix; renderEdit drops it', async () => {
  const { renderEdit } = await import('../src/lib/undo.ts');
  const p = { words: pw, srcDur: pw.length * 0.5, seed: 3, shotEdits: {}, cutout: false } as any;
  for (const layouts of [{}, { split: 0, card: 0 }]) {
    assert.deepEqual(R18({ layouts }), R18(), `buildEdit ${JSON.stringify(layouts)}`);
    assert.deepEqual(renderEdit({ ...p, layoutMix: layouts }, PACKS[0]), renderEdit(p, PACKS[0]), `renderEdit ${JSON.stringify(layouts)}`);
  }
});

test('R22 pickWeighted with no positive weight: the fallback mix, else its first layout', async () => {
  const { pickWeighted, rng } = await import('../src/lib/style.ts');
  assert.equal(pickWeighted(rng(1), {}, new Set(), { band: 1 }), 'band');
  assert.equal(pickWeighted(rng(1), { split: 0 }, new Set(), { card: 2 }), 'card');
  assert.equal(pickWeighted(rng(1), { split: 0, card: 0 }, new Set()), 'split');
});

test('R23 speakerZoom: noZoom stops the full (and float) slow push; unset = the old push; punch and card unchanged', async () => {
  const { speakerZoom } = await import('../src/lib/layouts.ts');
  const full = { layout: 'full', zoom: 1 };
  assert.equal(speakerZoom(full, 0, 2), 1);
  assert.equal(speakerZoom(full, 1, 2), 1 + 0.045 * 0.5);
  assert.equal(speakerZoom(full, 3, 2), 1.045);
  assert.equal(speakerZoom({ layout: 'float', zoom: 1 }, 1, 2), 1.08 + 0.04 * 0.5);
  assert.equal(speakerZoom({ layout: 'punch', zoom: 1.2 }, 1, 2), 1.2);
  assert.equal(speakerZoom({ layout: 'card', zoom: 1 }, 1, 2), 1.04);
  for (const lt of [0, 1, 2]) {
    assert.equal(speakerZoom(full, lt, 2, true), 1, `full at ${lt}`);
    assert.equal(speakerZoom({ layout: 'behind', zoom: 1 }, lt, 2, true), 1, `behind at ${lt}`);
    assert.equal(speakerZoom({ layout: 'float', zoom: 1 }, lt, 2, true), 1.08, `float at ${lt}`);
  }
  assert.equal(R18({ noZoom: true }).noZoom, true, 'the edit carries noZoom to the renderer');
  assert.equal('noZoom' in R18(), false, 'unset: no key');
});
