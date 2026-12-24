import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smartPlan, type ClipHit } from '../src/lib/smart.ts';
import { readPlan, texts, covers } from '../src/lib/director.ts';
import { RECIPES, recipeFor, PACE } from '../src/lib/recipes.ts';
import { applyTemplate, type Template } from '../src/lib/templates.ts';
import { renderEdit } from '../src/lib/undo.ts';
import { usesCutout } from '../src/lib/style.ts';
import { packById } from '../src/lib/packs.ts';
import { clipText, linesOf, matchClips } from '../src/lib/meaning.ts';
import { stageOf } from '../src/lib/skins.ts';
import { paceMarks } from '../src/lib/finalcheck.ts';
import { middleOf } from '../src/lib/segment.ts';

const say = (text: string) => text.split(' ').map((w, i) => ({ w, s: i * 0.3, e: i * 0.3 + 0.28 }));
const OPEN = 'Here is a small thing that nobody told you about yet. ';
const LONG = OPEN + 'Most people think the hard part is getting started, but the hard part is the part where you keep going when nobody is watching and nothing seems to change. The team bought old laptops and phones. We spent $400 on tools. Then a friend called from Boston and asked why we were still working on it so late. The answer was simple, because we liked the work more than the plan. Would you have stayed?';
const proj = (text: string, more = {}) => { const words = say(text), srcDur = words.at(-1)!.e + 0.4; return { words, srcDur, seed: 3, shotEdits: {}, cutout: true, plan: smartPlan(words, srcDur), ...more } as any; };

test('pace: once everything in a shot has landed it does not stay for long, and no shot is a flash', () => {
  const w = say(LONG), end = w.at(-1)!.e + 0.4, sc = smartPlan(w, end).scenes;
  sc.forEach((s, i) => {
    const stop = sc[i + 1]?.start ?? end, last = Math.max(s.start, ...texts(s).map((x) => x.at));
    assert.ok(stop - s.start >= 1.4, // a whole short sentence
      `scene ${i} is ${(stop - s.start).toFixed(1)} s`);
    assert.ok(stop - last <= PACE.longest + 0.2, `scene ${i} stands still for ${(stop - last).toFixed(1)} s`);
  });
});
test('a figure is about what was said before its comma, and "10 to 15" is one figure', () => {
  const count = (x: string) => smartPlan(say(OPEN + x), say(OPEN + x).at(-1)!.e + 0.4).scenes.flatMap((s) => (s.graphic?.kind === 'count' ? [s.graphic] : s.graphic?.kind === 'bars' && s.graphic.items.length === 1 ? [{ ...s.graphic, value: s.graphic.items[0].value, label: s.graphic.items[0].text }] : []));
  assert.equal(count('Tesla was worth about $1.6 trillion, and SpaceX was worth about $1.8 trillion.')[0].label, 'Tesla');
  const r = count('They do the work of 10 to 15 hires.'); assert.deepEqual([r.length, r[0].pre, r[0].value, r[0].label], [1, '10–', 15, 'Hires']);
});
test('a recipe stages every scene from the first one; without a recipe nothing changes', () => {
  for (const skin of ['glass', 'ring', 'paper'] as const) {
    const e = renderEdit(proj(LONG, { recipe: skin }), packById('ignite'));
    assert.equal(e.shots[0].skin, skin); assert.ok(e.shots[0].panel, 'he and his words share the first frame');
    assert.ok(e.shots.some((s) => covers(s.scene) && !s.panel), 'a graphic gets the whole page now and then');
    assert.ok(e.shots.filter((s) => s.panel).length > e.shots.length / 2, 'he is in most of it');
  }
  assert.ok(usesCutout(renderEdit(proj(LONG, { recipe: 'ring' }), packById('ignite'))), 'the cut-out has to be loaded for it');
  assert.ok(renderEdit(proj(LONG), packById('ignite')).shots.every((s) => !s.skin));
  const old = proj(LONG, { recipe: 'glass' }); for (const s of old.plan.scenes) delete s.said; // a plan made before recipes keeps its titles
  for (const s of renderEdit(old, packById('ignite')).shots) assert.ok(s.scene!.graphic, 'a title was lost');
});
test('without a recipe there are never more than two graphics alone in a row when the next one fits beside him', () => {
  const e = renderEdit(proj(LONG, { layoutMix: { full: 1 } }), packById('mint')); let run = 0;
  for (const s of e.shots) { run = covers(s.scene) && !s.panel ? run + 1 : 0; const g = s.scene?.graphic; if (run > 2) assert.ok(g && ('items' in g ? g.items.length > 3 : g.kind === 'text' ? g.words.length > 7 : ['site', 'search'].includes(g.kind)), `${run} in a row: ${g?.kind}`); }
});
test('the words of a title come in groups, all of them, in order, and the plan can be saved and read', () => {
  const p = smartPlan(say(LONG), 60);
  for (const s of p.scenes) if (s.said) { let n = 0; s.said.forEach((x, i) => { if (x.cut) { assert.ok(n >= 2, 'a group of one'); n = 0; } n++; assert.ok(n <= 8); assert.ok(!i || x.at >= s.said![i - 1].at); }); }
  readPlan(JSON.stringify(p));
});
test('a template brings its recipe and caption font, and another template takes them away', () => {
  const t = (id: string) => ({ id, look: { packId: 'ignite' }, aspects: ['9:16'] }) as unknown as Template, a = applyTemplate({} as any, t('TPL_081'));
  assert.deepEqual([a.recipe, a.fonts?.caption], ['glass', 'Archivo']); assert.equal(applyTemplate(a, t('reboot-mint')).recipe, undefined); assert.equal(recipeFor('nope'), undefined);
});
test('clips: by meaning, only when good enough, each once; never on the opening or the last line, and 8 seconds apart', () => {
  assert.equal(clipText('AI_task-management_board_1080p_clip-a.mp4'), 'ai task management board');
  const rows = ['a', 'b', 'c'].map((id) => ({ id, name: `${id}.mp4`, folder_path: '', tab: 'broll' })) as any[], ls = [{ s: 0, e: 2 }, { s: 2, e: 4 }];
  const hits = matchClips(ls, [[1, 0], [0.9, 0.43]], [1, 0], rows, [[1, 0], [0.2, 0.98], [0.95, 0.3]]);
  assert.deepEqual(hits.map((h) => [h.s, h.row.id]), [[0, 'a'], [2, 'c']]); assert.deepEqual(matchClips(ls, [[0, 1], [0, 1]], [0, 1], rows, [[1, 0], [1, 0], [1, 0]]), []);
  const w = say(LONG), end = w.at(-1)!.e + 0.4, all: ClipHit[] = linesOf(w).map((l, i) => ({ ...l, row: { ...rows[0], id: String(i), name: `${i}.mp4` }, score: 1 }));
  const sc = smartPlan(w, end, { clips: all }).scenes, at = sc.map((s, i) => (s.on === 'clip' ? i : -1)).filter((i) => i >= 0);
  assert.ok(at.length > 0); assert.ok(!at.includes(0) && !at.includes(sc.length - 1)); at.forEach((i, k) => k && assert.ok(sc[i].start - sc[at[k - 1]].start >= 8));
});
test('he and the graphic never overlap by much, in every shape', () => {
  for (const [W, H] of [[1080, 1920], [1080, 1350], [1920, 1080]]) for (const skin of ['ring', 'paper'] as const) { const s = stageOf(skin, W, H, 'both'); if (W > H) assert.ok(s.box.x + s.box.w <= s.win!.x + 1); else assert.ok(s.box.y + s.box.h <= s.win!.y + 0.02 * H); }
});
test('a still picture is marked, a moving one is not', () => {
  const g = { kind: 'idea', icon: 'star', text: 'One idea', at: 1 }, shot = (outE: number, said?: any) => ({ duration: outE, segs: [], words: [], caps: [], hookEnd: 0, shots: [{ key: 'a', outS: 0, outE, scene: { start: 0, on: 'page', graphic: said ?? g } }] }) as any;
  assert.equal(paceMarks(shot(9)).length, 1); assert.equal(paceMarks(shot(4)).length, 0);
  assert.equal(paceMarks(shot(9, { kind: 'text', words: [{ text: 'a', at: 1 }, { text: 'b', at: 7 }] })).length, 0);
});
test('the face most moments agree on wins over one wrong guess', () => assert.deepEqual(middleOf([{ x: 0.5, y: 0.26 }, { x: 0.63, y: 0.72 }, { x: 0.51, y: 0.25 }]), { x: 0.5, y: 0.26 }));
