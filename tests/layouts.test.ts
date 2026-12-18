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
