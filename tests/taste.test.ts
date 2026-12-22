import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoTemplate } from '../src/lib/taste.ts';
import { groupTemplates, presetTemplates, type Template } from '../src/lib/templates.ts';

const t = (id: string, packId: string | null, over: Partial<Template> = {}): Template =>
  ({ id, name: id, group: 'g', family: 'pinterest', aspects: ['9:16'], look: packId ? { packId } : null, previews: {}, ...over });
const GYM = 'gym workout muscle strength cardio', pick = (all: Template[], text = GYM, aspect: any = '9:16', seed = 0) => autoTemplate(text, all, aspect, seed)?.id ?? null;
const gym = presetTemplates().find((x) => x.look && autoTemplate(GYM, [x], '9:16', 0))!.look!.packId; // the pack GYM is about
const other = gym === 'ledger' ? 'mint' : 'ledger';

test('Auto picks the look whose subject fits the script', () => assert.equal(pick([t('a', other), t('b', gym)]), 'b'));
test('Auto never picks an unavailable or wrong-shape look', () => assert.equal(pick([t('a', null), t('b', gym, { aspects: ['16:9'] })]), null));
test('looks from the old Arena and Clone layouts are only picked by hand', () =>
  assert.equal(pick([t('a', gym, { family: 'arena' }), t('c', gym, { family: 'clone' })]), null));
test('Auto never takes the speaker off screen', () => {
  const all = [t('a', gym, { look: { packId: gym, layouts: { poster: 1 } } }), t('b', gym, { look: { packId: gym, layouts: { poster: 1, full: 2 } } })];
  for (let s = 0; s < 4; s++) assert.equal(pick(all, GYM, '9:16', s), 'b');
});
test('equal looks vary by video, and one video always gets the same', () => {
  const all = [t('a', gym), t('b', gym)];
  assert.notEqual(pick(all, GYM, '9:16', 0), pick(all, GYM, '9:16', 1));
  assert.equal(pick(all, GYM, '9:16', 7), pick(all, GYM, '9:16', 7));
});
test('a script about nothing known gives no pick', () => assert.equal(pick([t('a', gym), t('b', other)], 'hmm okay then'), null));
test('templates that work come first, inside a group and between groups', () => {
  const g = groupTemplates([t('x', null, { group: 'A' }), t('y', null, { group: 'B' }), t('z', gym, { group: 'B' })], 'all');
  assert.deepEqual(g.map((x) => [x.group, x.items.map((i) => i.id)]), [['B', ['z', 'y']], ['A', ['x']]]);
});
