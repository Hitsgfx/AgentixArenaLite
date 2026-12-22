// The set layouts (site to select) and the shipped looks that use them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CLIP_IN, CLIP_WINS, STAGE_LAYOUTS, clipWindows, stageRects } from '../src/lib/layouts.ts';
import { goesDown, pieces, setWords, sides } from '../src/lib/setdraw.ts';
import { isRtl, layWords, lineText } from '../src/lib/text.ts';
import { LAYOUT_NAMES } from '../src/lib/timeline.ts';
import { PACKS } from '../src/lib/packs.ts';
import { isFx } from '../src/lib/fx.ts';

const SHAPES = [[1080, 1920], [1080, 1350], [1080, 1080], [1920, 1080]];

test('stage layouts keep title and drawing inside the frame, and captions clear of both', () => {
  for (const [W, H] of SHAPES) for (const k of STAGE_LAYOUTS) {
    const s = stageRects(k, W, H), at = `${k} ${W}x${H}`;
    for (const r of [s.title, s.win]) assert.ok(r.x >= 0 && r.y >= 0 && r.w > 0 && r.x + r.w <= W + 1 && r.y + r.h <= H + 1, at);
    assert.ok(s.capY * H > s.title.y + s.title.h || s.capX * W > s.title.x + s.title.w, at + ' captions');
  }
});
test('every clip window has a size at every moment; the laptop ends full frame', () => {
  for (const [W, H] of SHAPES) for (const k of CLIP_WINS) for (const lt of [0, CLIP_IN, 1.6, 2.1, 5]) {
    const r = clipWindows(k, W, H, lt, lt + 3);
    assert.ok(r.length && r.every((w) => w.w > 0 && w.h > 0 && w.r >= 0), `${k} ${lt}`);
  }
  assert.deepEqual(clipWindows('laptop', 1080, 1920, 5, 5), [{ x: 0, y: 0, w: 1080, h: 1920, r: 0 }]);
  assert.equal(clipWindows('triptych', 1080, 1920, 1, 1).length, 2); // the middle stays the speaker
});
test('a sentence splits into pieces without losing a word', () => {
  const t = 'most people lose hours every week but this saves them all';
  for (const n of [1, 2, 3]) assert.equal(pieces(t, n).join(' '), t);
  assert.deepEqual(pieces('two words', 3), ['two words']);
  assert.deepEqual(pieces('  ', 2), []);
});
test('a side is crossed out only when the line turns it down', () => {
  assert.deepEqual(sides('most people wait for luck, but winners plan their week'), { a: 'most people wait for luck', b: 'but winners plan their week', off: true });
  assert.equal(sides('do not wait for the camera. record today with your phone').off, true);
  assert.equal(sides('we tried more posts last month and our sales grew').off, false);
  assert.deepEqual(sides('two words'), { a: 'two words', b: undefined, off: false });
});
test('a set never runs out of words', () => {
  assert.deepEqual(setWords({ text: 'we save hours', kw: 'hours' }, 'Growth'), ['Save']);
  assert.deepEqual(setWords({ text: 'it is', kw: '' }, 'Growth'), ['Growth']);
});
test('the line falls only for falling words', () => {
  assert.ok(goesDown('sales dropped again') && goesDown('you lose time'));
  assert.ok(!goesDown('your channel will grow') && !goesDown('write down your plan'));
});
test('right-to-left lines keep their reading order', () => {
  assert.ok(isRtl('الفيلا الجديدة') && !isRtl('new villa'));
  const ctx = { measureText: (s: string) => ({ width: s.length * 10 }) } as never, words = ['هذه', 'الفيلا', 'الجديدة'];
  const lay = layWords(ctx, words, 1000);
  assert.deepEqual(lay.lines, [[2, 1, 0]]); // placed from the left, the first word comes last
  assert.equal(lineText(lay, lay.lines[0]), words.join(' ')); // drawn as one string, the browser orders it
  assert.deepEqual(layWords(ctx, ['one', 'two'], 1000).lines, [[0, 1]]);
});
test('every shipped look can be drawn, and its preview files are there', () => {
  for (const f of ['public/looks/classic/old-styles.json', 'public/looks/pinterest.json']) {
    const list = JSON.parse(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8')) as { id: string; look: { packId: string; layouts?: object; fx?: string[] } | null; previews: Record<string, Record<string, string>> }[];
    assert.equal(new Set(list.map((x) => x.id)).size, list.length);
    for (const t of list) {
      assert.ok(t.look && PACKS.some((p) => p.id === t.look!.packId), t.id);
      for (const l of Object.keys(t.look.layouts ?? {})) assert.ok(l in LAYOUT_NAMES, `${t.id} ${l}`);
      assert.ok((t.look.fx ?? []).every(isFx), t.id);
      for (const u of Object.values(t.previews).flatMap((p) => Object.values(p))) assert.ok(fs.existsSync(new URL('../public' + u, import.meta.url)), u);
    }
  }
});
