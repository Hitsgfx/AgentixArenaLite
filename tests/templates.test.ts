import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLONE_LAYOUT_TEMPLATES, presetTemplates, allTemplates, applyTemplate, groupTemplates, categoryOf, demoLayout, type Template } from '../src/lib/templates.ts';
import { PACKS, packById } from '../src/lib/packs.ts';
import { renderEdit } from '../src/lib/undo.ts';
import { defaultTimeline } from '../src/lib/tracks.ts';
import { buildEdit } from '../src/lib/style.ts';

const words = 'here is how to grow your channel fast and keep people watching to the very end of every video you post'
  .split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.3 }));
const proj = (over: object = {}) => ({
  id: 'p', name: 'p', created: 0, updated: 0, fileName: 'a.mp4', fileSize: 1, file: null, thumb: '', srcDur: 9, srcW: 1080, srcH: 1920,
  words, packId: 'auto', autoPackId: 'signal', capStyle: 'auto', aspect: '9:16', seed: 7, face: { x: 0.5, y: 0.3 }, captions: true,
  screen: { on: false, detected: false, key: {} }, bg: { type: 'pack' }, cutout: true, textProps: {}, shotEdits: {}, ...over,
}) as any;
const byName = (n: string) => CLONE_LAYOUT_TEMPLATES.find((t) => t.name === n)!;
const withFetch = async (f: typeof fetch, run: () => Promise<void>) => {
  const old = globalThis.fetch;
  globalThis.fetch = f;
  try { await run(); } finally { globalThis.fetch = old; }
};

test('15 Clone Studio layout templates, each on a real pack with one shape', () => {
  assert.equal(CLONE_LAYOUT_TEMPLATES.length, 15);
  for (const t of CLONE_LAYOUT_TEMPLATES) {
    assert.equal(t.family, 'clone');
    assert.ok(presetTemplates().some((p) => p.group === t.group), `${t.name} sits with the presets of its theme`);
    assert.equal(t.aspects.length, 1, t.name);
    assert.ok(PACKS.some((p) => p.id === t.look!.packId), t.name);
    assert.ok(t.look!.layouts && Object.keys(t.look!.layouts).length, t.name);
  }
  assert.deepEqual(byName('Floating Card').look!.layouts, { float: 1 });
  assert.deepEqual(byName('Fast Cuts').look!.layouts, { punch: 2, full: 1 });
});

test('one template per preset, grouped by theme', () => {
  const r = presetTemplates();
  assert.equal(r.length, PACKS.length);
  assert.ok(r.every((t) => t.family === 'preset' && t.aspects.length === 4));
  assert.equal(new Set(r.map((t) => t.group)).size, new Set(PACKS.map((p) => p.group)).size);
});

test('template ids are unique', () => {
  const ids = [...presetTemplates(), ...CLONE_LAYOUT_TEMPLATES].map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('allTemplates without the private files = presets + layouts', () => withFetch(async () => new Response('', { status: 404 }), async () => {
  const all = await allTemplates();
  assert.equal(all.length, PACKS.length + 15);
}));

test('allTemplates maps old styles into the Classic themes', () => withFetch(async () => Response.json([
  { id: 'r3-blueprint', family: 'r3', name: 'Blueprint', group: 'x', look: { packId: 'blueprint' }, previews: { '4:5': { still: '/a.jpg', motion: '/a.mp4' } }, note: 'close' },
  { id: 'TPL_CS003', family: 'tpl', name: 'Doc', group: 'x', look: null, previews: {}, note: 'bespoke' },
]), async () => {
  const all = await allTemplates();
  const bp = all.find((t) => t.id === 'r3-blueprint')!;
  assert.equal(bp.family, 'arena');
  assert.deepEqual([categoryOf(bp), bp.group], ['Classic', 'Brand themes']);
  assert.deepEqual(bp.aspects, ['4:5']);
  assert.equal(bp.note, 'close');
  const doc = all.find((t) => t.id === 'TPL_CS003')!;
  assert.equal(doc.look, null);
  assert.ok(doc.aspects.length > 0, 'no previews still shows in a shape tab');
}));

test('groupTemplates keeps only the chosen shape, in groups', () => {
  const all: Template[] = [...presetTemplates(), ...CLONE_LAYOUT_TEMPLATES];
  const g = groupTemplates(all, '4:5');
  const items = g.flatMap((x) => x.items);
  assert.ok(items.length > 0);
  assert.ok(items.every((t) => t.aspects.includes('4:5')));
  assert.ok(!items.includes(byName('Fast Cuts')));
  assert.ok(g.every((x) => x.items.every((t) => t.group === x.group)));
  assert.equal(groupTemplates(all, 'all').flatMap((x) => x.items).length, all.length);
});

test('applyTemplate restyles in place: look fields change, words and timeline are the same objects', () => {
  const tl = defaultTimeline(buildEdit(words, 9, packById('signal'), 7), proj());
  const p = proj({ timeline: tl, group: 'news', motif: 'rays', hookStyle: 'lower', capStyle: 'pop' });
  const q = applyTemplate(p, byName('Bold hook'));
  assert.equal(q.packId, byName('Bold hook').look!.packId);
  assert.strictEqual(q.words, p.words);
  assert.strictEqual(q.timeline, p.timeline);
  // unset look fields go back to the pack's own, so the old overrides don't leak in
  assert.equal(q.group, 'auto');
  assert.equal(q.motif, 'auto');
  assert.equal(q.hookStyle, 'auto');
  assert.equal(q.capStyle, 'pop', 'no capStyle in the look keeps the project caption (R34)');
  assert.equal(p.packId, 'auto', 'the input is not mutated');
});

test('applyTemplate uses the look capStyle when it has one (R34)', () => {
  const t: Template = { ...byName('Fast Cuts'), id: 'x', look: { packId: 'pulse', capStyle: 'karaoke' } };
  assert.equal(applyTemplate(proj({ capStyle: 'pop' }), t).capStyle, 'karaoke');
});

test('applyTemplate writes layoutMix from the look, and clears it when the look has none', () => {
  const p = applyTemplate(proj(), byName('Floating Card'));
  assert.deepEqual(p.layoutMix, { float: 1 });
  const q = applyTemplate(p, presetTemplates()[0]);
  assert.equal(q.layoutMix, undefined);
});

test('applyTemplate sets noZoom only when the look says so', () => {
  const zoomless: Template = { ...byName('Kinetic Type'), id: 'x', look: { packId: 'signal', noZoom: true } };
  const p = applyTemplate(proj(), zoomless);
  assert.equal(p.noZoom, true);
  assert.equal(applyTemplate(p, byName('Fast Cuts')).noZoom, undefined);
});

test('applyTemplate sets the aspect only for a one-shape template', () => {
  assert.equal(applyTemplate(proj(), byName('Kinetic Type')).aspect, '16:9');
  assert.equal(applyTemplate(proj({ aspect: '1:1' }), presetTemplates()[0]).aspect, '1:1');
});

test('applyTemplate refuses a look: null template (project unchanged)', () => {
  const p = proj();
  const t: Template = { id: 'TPL_X', name: 'X', group: 'Arena · Saved templates', family: 'arena', aspects: ['9:16'], look: null, previews: {}, note: 'bespoke' };
  assert.strictEqual(applyTemplate(p, t), p);
});

test('every Clone layout template builds an edit', () => {
  for (const t of CLONE_LAYOUT_TEMPLATES) {
    const p = applyTemplate(proj(), t);
    const e = renderEdit(p, packById(p.packId), {});
    assert.ok(e.shots.length > 0, t.name);
    const used = new Set(e.shots.map((s) => s.auto)); // auto: a B-roll beat waits for a clip on 'full'
    assert.ok(Object.keys(t.look!.layouts!).some((l) => used.has(l as never)), `${t.name}: ${[...used]}`);
  }
});

test('R32 demoLayout: the three card templates demo their own layout; the rest keep the pack demo', () => {
  const by = (n: string) => CLONE_LAYOUT_TEMPLATES.find((t) => t.name === n)!;
  assert.equal(demoLayout(by('Floating Card')), 'float');
  assert.equal(demoLayout(by('Gallery Cards')), 'gallery');
  assert.equal(demoLayout(by('Stacked Cards')), 'stacked');
  assert.equal(CLONE_LAYOUT_TEMPLATES.filter((t) => demoLayout(t)).length, 3);
  assert.equal(demoLayout(presetTemplates()[0]), undefined);
});

test('I4: applyTemplate on a project with a timeline keeps the timeline, sets templateId; undo brings the old template back', async () => {
  const { snapOf, applySnap } = await import('../src/lib/undo.ts');
  const tl = defaultTimeline(buildEdit(words, 9, packById('signal'), 7), proj());
  const p = applyTemplate(proj({ timeline: tl }), byName('Floating Card'));
  const q = applyTemplate(p, byName('Bold hook'));
  assert.strictEqual(q.timeline, tl);
  assert.equal(q.templateId, byName('Bold hook').id);
  assert.equal(applySnap(q, snapOf(p)).templateId, byName('Floating Card').id);
});

test('I4: layoutWords says the mix in words, heaviest first; none = the preset\'s own', async () => {
  const { layoutWords } = await import('../src/lib/templates.ts');
  assert.equal(layoutWords({ punch: 2, full: 1 }), 'Punch-in, Talking head');
  assert.equal(layoutWords(undefined), "The preset's own layouts");
  assert.equal(layoutWords({ split: 0 }), "The preset's own layouts");
});

test('categories: layouts and presets of one theme share a Social Media group; the same theme name in two categories stays apart', () => {
  const social = groupTemplates([...CLONE_LAYOUT_TEMPLATES, ...presetTemplates()], 'all');
  assert.equal(new Set(social.map((g) => g.category)).size, 1);
  assert.equal(social[0].category, 'Social Media');
  assert.deepEqual(new Set(social.find((g) => g.group === 'Tech')!.items.map((t) => t.family)), new Set(['clone', 'preset']));
  const pin = { ...CLONE_LAYOUT_TEMPLATES[0], id: 'p', family: 'pinterest' as const }; // same theme name, other category
  assert.deepEqual(groupTemplates([pin, CLONE_LAYOUT_TEMPLATES[0]], 'all').map((g) => g.category), ["Editor's Choice", 'Social Media']);
});
