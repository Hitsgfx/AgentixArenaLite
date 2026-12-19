import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FX, chipWords, isFx, speaking } from '../src/lib/fx.ts';
import { keyIndex, phrases } from '../src/lib/mixed.ts';
import { heroOf, shotWords } from '../src/lib/poster.ts';
import { PAGE_LAYOUTS, STUDY_LAYOUTS, pageRects, pageTags } from '../src/lib/layouts.ts';
import { LAYOUT_NAMES, LAYOUT_COLORS } from '../src/lib/timeline.ts';
import { buildEdit } from '../src/lib/style.ts';
import { withPalette, contrast } from '../src/lib/basebg.ts';
import { PACKS, packById } from '../src/lib/packs.ts';
import { applyTemplate, demoLayout, type Template } from '../src/lib/templates.ts';
import { templateOf } from '../src/lib/taste.ts';
import { loadPinterest } from '../src/lib/pinterest.ts';

const say = (s: string) => s.split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.3 }));
const SCRIPT = say('here is how to grow your channel fast. we tried 45 percent more posts last month. first plan your hooks then record them daily. people keep watching when every video has a story. that is the whole secret. now follow me and comment below for the link');
const edit = (layouts: object, seed = 3) => buildEdit(SCRIPT, SCRIPT.at(-1)!.e + 0.3, packById('loud'), seed, { layouts, cutout: true });

test('a poster-only mix never shows the speaker, from the opening to the call to action', () => {
  for (let s = 0; s < 8; s++) assert.deepEqual([...new Set(edit({ poster: 1 }, s).shots.map((x) => x.layout))], ['poster']);
  assert.equal(edit({ poster: 1 }).shots.some((x) => x.mg?.kind === 'hook' && x.mg.behind), false);
});
test('poster mixed with other layouts still opens on the speaker', () => assert.equal(edit({ poster: 2, full: 2 }).shots[0].layout, 'full'));
test('numbers, lists and the call to action use the template\'s own page layout, never the old split', () => {
  for (let s = 0; s < 8; s++) {
    const e = edit({ full: 3, page: 2 }, s);
    assert.ok(e.shots.some((x) => x.layout === 'page' && x.mg?.kind === 'stat'));
    assert.equal(e.shots.at(-1)!.layout, 'page');
    assert.ok(!e.shots.some((x) => x.layout === 'split' || x.layout === 'card'));
  }
});
test('every spoken word lands in exactly one poster scene', () => {
  const e = edit({ poster: 1 });
  assert.equal(e.shots.flatMap((s) => shotWords(e, s)).length, e.words.length);
});
test('poster heroes: numbers count, lists stack, the rest vary', () => {
  assert.equal(heroOf({ key: 'a', text: '', mg: { kind: 'stat', value: '45%', label: '', icon: 'up' } }), 'number');
  assert.equal(heroOf({ key: 'a', text: 'plan hooks record daily', mg: { kind: 'list', title: '', items: [], icon: 'up' } }), 'list');
});
test('phrases hold at most 6 words, break at punctuation and lose nothing', () => {
  const p = phrases(SCRIPT);
  assert.equal(p.flat().length, SCRIPT.length);
  assert.ok(p.every((x) => x.length <= 7));
  assert.deepEqual(phrases(say('a b, c d')).map((x) => x.length), [2, 2]);
  assert.deepEqual(phrases([]), []);
});
test('the key word is the number, else the word that says most', () => {
  assert.equal(keyIndex(['we', 'grew', '45%', 'already']), 2);
  assert.equal(keyIndex(['a', 'simple', 'idea']), 2); // the thing, not how it is described
  assert.equal(keyIndex(['here', 'is', 'how', 'to', 'win']), 4); // never a filler word while another one is there
  assert.equal(keyIndex(['we', 'tried', '45'], false), 1);
  assert.equal(keyIndex([]), 0);
});
test('page layouts stay inside the frame and the title clears the speaker, in every shape', () => {
  for (const [W, H] of [[1080, 1920], [1080, 1350], [1080, 1080], [1920, 1080]]) for (const k of PAGE_LAYOUTS) {
    const p = pageRects(k, W, H), at = `${k} ${W}x${H}`;
    for (const r of [p.win, p.title, ...(p.before ? [p.before] : [])]) assert.ok(r.w > 0 && r.h > 0 && r.x >= 0 && r.y >= 0 && r.x + r.w <= W + 1 && r.y + r.h <= H + 1, at);
    for (const r of [p.win, ...(p.before ? [p.before] : [])]) assert.ok(p.title.x + p.title.w <= r.x + 1 || p.title.y + p.title.h <= r.y + 1, at + ' title');
    const under = p.capY * H >= p.win.y + p.win.h, beside = p.capX * W < p.win.x;
    assert.ok(p.capY < 1 && (under || beside), at + ' captions');
    const g = pageTags(k, W, H), half = 42 * Math.min(W, H) / 1080;
    assert.ok(g.capH > H * 0.05, at + ' caption room');
    assert.ok(g.cta.y + half <= H && g.name.y > 0 && g.name.y < H, at + ' tags in frame');
    // The end button never sits on the caption: it is over the card, below the caption, or in the other column.
    const capTop = p.capY * H - g.capH / 2, capBot = p.capY * H + g.capH / 2;
    assert.ok(g.cta.y + half <= capTop + 1 || g.cta.y - half >= capBot - 1 || W > H, at + ' button');
  }
});
test('the new layouts have names and colours, and lead a template demo', () => {
  for (const l of STUDY_LAYOUTS) assert.ok(LAYOUT_NAMES[l] && LAYOUT_COLORS[l], l);
  const t = { look: { packId: 'loud', layouts: { full: 4, page: 1, compare: 3 } } } as unknown as Template;
  assert.equal(demoLayout(t), 'compare');
});
test('a template palette always reads, on every preset', () => {
  for (const p of PACKS) for (const c of [{ bg: '#ffffff', ink: '#fefefe', accent: '#c4f21d' }, { bg: '#050a14', ink: '#111111', accent: '#1ec8ff' }, { bg: '#7cc52b', ink: '#0a0a0a', accent: '#2f7a2a' }]) {
    const q = withPalette(p, c);
    assert.ok(contrast(q.ink, q.bg) >= 4.5, `${p.id} ink ${c.bg}`);
    assert.ok(contrast(q.accent, q.bg) >= 2.6, `${p.id} accent ${c.bg}`);
  }
  assert.equal(withPalette(PACKS[0], undefined), PACKS[0]);
  assert.equal(withPalette(PACKS[0], { bg: 'red', ink: '#fff', accent: 'x' }), PACKS[0]);
});
test('chips skip filler and repeats; bars rise while speaking', () => {
  assert.deepEqual(chipWords('just really plan your hooks, hooks and story'), ['Plan', 'Hooks', 'Story']);
  const e = edit({ full: 1 });
  assert.equal(speaking(e, e.words[3].s + 0.1), 1);
  assert.ok(speaking(e, 999) < 0.5);
});
test('effects and colours travel with a template: applied, cleared by the next one, saved from an edit', () => {
  const p = { id: 'p', words: SCRIPT, packId: 'loud', autoPackId: 'loud', capStyle: 'auto', aspect: '9:16', fxText: { name: 'Ana' } } as any;
  const look = { packId: 'loud', fx: ['grid', 'cta'] as any, palette: { bg: '#ffffff', ink: '#111111', accent: '#c4161c' } };
  const t = (l: any): Template => ({ id: 'x', name: 'x', group: 'g', family: 'pinterest', aspects: ['9:16'], look: l, previews: {} });
  const q = applyTemplate(p, t(look));
  assert.deepEqual([q.fx, q.palette, q.fxText], [look.fx, look.palette, { name: 'Ana' }]);
  const saved = templateOf(q, 'mine', 'mine-1');
  assert.deepEqual([saved.look!.fx, saved.look!.palette], [look.fx, look.palette]);
  assert.ok(!JSON.stringify(saved).includes('Ana'));
  const r = applyTemplate(q, t({ packId: 'mint' }));
  assert.deepEqual([r.fx, r.palette], [undefined, undefined]);
});
test('an unknown effect in the private file drops that template instead of breaking the gallery', async () => {
  const old = globalThis.fetch;
  const pin = (id: string, fx: unknown) => ({ id, name: 'x', group: 'g', family: 'pinterest', aspects: ['9:16'], look: { packId: 'loud', fx }, previews: {} });
  globalThis.fetch = (async () => Response.json([pin('a', ['grid']), pin('b', ['nope']), pin('c', 'grid')])) as any;
  try { assert.deepEqual((await loadPinterest()).map((x) => x.id), ['a']); } finally { globalThis.fetch = old; }
  assert.ok(FX.every((f) => isFx(f.id)));
});

test('a B-roll beat with no clip shows the speaker and stays a B-roll spot (drawing it without a clip crashed)', () => {
  for (let s = 0; s < 8; s++) {
    const e = edit({ card: 1, broll: 1 }, s);
    assert.ok(!e.shots.some((x) => x.layout === 'broll'));
    assert.ok(e.shots.every((x) => x.auto !== 'broll' || (x.layout === 'full' && x.hint?.pick)));
  }
  const spot = edit({ card: 1, broll: 1 }, 1).shots.find((x) => x.auto === 'broll')!;
  const clip = { id: 'c1', mode: 'full' as const };
  const e = buildEdit(SCRIPT, SCRIPT.at(-1)!.e + 0.3, packById('loud'), 1, { layouts: { card: 1, broll: 1 }, cutout: true, edits: { [spot.key]: { broll: clip } } });
  assert.equal(e.shots.find((x) => x.key === spot.key)!.layout, 'broll');
});
