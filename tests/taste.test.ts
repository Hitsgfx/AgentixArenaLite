import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoTemplate, templateOf, type Ratings } from '../src/lib/taste.ts';
import { applyTemplate, groupTemplates, presetTemplates, type Template } from '../src/lib/templates.ts';

const t = (id: string, packId: string | null, over: Partial<Template> = {}): Template =>
  ({ id, name: id, group: 'g', family: 'pinterest', aspects: ['9:16'], look: packId ? { packId } : null, previews: {}, ...over });
const GYM = 'gym workout muscle strength cardio', pick = (all: Template[], r: Ratings = {}, text = GYM, aspect: any = '9:16', seed = 0) => autoTemplate(text, all, r, aspect, seed)?.id ?? null;
const gym = presetTemplates().find((x) => x.look && autoTemplate(GYM, [x], {}, '9:16', 0))!.look!.packId; // the pack GYM is about
const other = gym === 'ledger' ? 'mint' : 'ledger';

test('Auto picks the look whose subject fits the script', () => assert.equal(pick([t('a', other), t('b', gym)]), 'b'));
test('Auto never picks a dropped, unavailable or wrong-shape look', () => {
  assert.equal(pick([t('a', gym), t('b', gym)], { a: 'drop' }), 'b');
  assert.equal(pick([t('a', gym)], { a: 'drop' }), null);
  assert.equal(pick([t('a', null), t('b', gym, { aspects: ['16:9'] })]), null);
});
test('a kept look wins among equals, whatever the seed; a maybe loses', () => {
  const all = [t('a', gym), t('b', gym), t('c', gym)];
  for (let s = 0; s < 6; s++) {
    assert.equal(pick(all, { b: 'keep' }, GYM, '9:16', s), 'b');
    assert.notEqual(pick(all, { b: 'maybe' }, GYM, '9:16', s), 'b');
  }
});
test('looks from the old Arena and Clone layouts join Auto only once kept', () => {
  const all = [t('a', gym, { family: 'arena' }), t('c', gym, { family: 'clone' })];
  assert.equal(pick(all), null);
  assert.equal(pick(all, { a: 'keep' }), 'a');
});
test('Auto takes the speaker off screen only with a kept look', () => {
  const all = [t('a', gym, { look: { packId: gym, layouts: { poster: 1 } } }), t('b', gym, { look: { packId: gym, layouts: { poster: 1, full: 2 } } })];
  for (let s = 0; s < 4; s++) assert.equal(pick(all, {}, GYM, '9:16', s), 'b');
  assert.equal(pick(all, { a: 'keep' }), 'a');
});
test('a kept look off the subject does not beat one that fits', () => assert.equal(pick([t('a', other), t('b', gym)], { a: 'keep' }), 'b'));
test('equal looks vary by video, and one video always gets the same', () => {
  const all = [t('a', gym), t('b', gym)];
  assert.notEqual(pick(all, {}, GYM, '9:16', 0), pick(all, {}, GYM, '9:16', 1));
  assert.equal(pick(all, {}, GYM, '9:16', 7), pick(all, {}, GYM, '9:16', 7));
});
test('a script about nothing known: a kept look, else null', () => {
  assert.equal(pick([t('a', gym), t('b', other)], {}, 'hmm okay then'), null);
  assert.equal(pick([t('a', gym), t('b', other)], { b: 'keep' }, 'hmm okay then'), 'b');
});
test('a saved look is found again by what its script was about', () => assert.equal(pick([t('a', other), t('b', other, { topic: gym })]), 'b'));

const words = GYM.split(' ').map((w, i) => ({ w, s: i, e: i + 0.5 }));
const proj = (over: object = {}) => ({ id: 'p', name: 'p', words, srcDur: 9, packId: 'auto', autoPackId: 'mint', capStyle: 'auto', aspect: '4:5', ...over }) as any;

test('templateOf keeps the look, not the words, photo or music file', () => {
  const x = templateOf(proj({ group: 'bold', hookStyle: 'auto', capStyle: 'pop', layoutMix: { split: 2 }, noZoom: true, motion: 'great', textProps: { caption: { size: 60 } }, sound: { music: 'upload', musicVol: 0.3 }, canvas: { base: 'photo', dim: 0.2 } }), 'Mine', 'mine-1');
  assert.deepEqual([x.look!.packId, x.look!.group, x.look!.hook, x.look!.canvas, x.topic, x.aspects], ['mint', 'bold', undefined, undefined, gym, ['4:5']]);
  assert.deepEqual(x.look!.sound, { music: 'auto', musicVol: 0.3 });
  assert.ok(!JSON.stringify(x).includes('workout'));
});
test('a saved template gives another video the same look', () => {
  const p = proj({ packId: 'mint', group: 'bold', motif: 'court', hookStyle: 'lower', capStyle: 'pop', layoutMix: { split: 2 }, noZoom: true, motion: 'great', textProps: { caption: { size: 60 } }, sound: { musicVol: 0.3 }, canvas: { base: 'color', color: '#111110' } });
  const q = applyTemplate(proj({ aspect: '9:16' }), templateOf(p, 'Mine', 'mine-1'));
  for (const k of ['packId', 'group', 'motif', 'hookStyle', 'capStyle', 'layoutMix', 'noZoom', 'motion', 'textProps', 'sound', 'canvas', 'aspect']) assert.deepEqual((q as any)[k], p[k], k);
  assert.equal(q.templateId, 'mine-1');
});
test('templates that work come first, inside a group and between groups', () => {
  const g = groupTemplates([t('x', null, { group: 'A' }), t('y', null, { group: 'B' }), t('z', gym, { group: 'B' })], 'all');
  assert.deepEqual(g.map((x) => [x.group, x.items.map((i) => i.id)]), [['B', ['z', 'y']], ['A', ['x']]]);
});
