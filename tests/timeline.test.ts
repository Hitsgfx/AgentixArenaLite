import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timelineBlocks, shotAt, movedPast, blockLabel } from '../src/lib/timeline.ts';
const S = [
  { key: 'a', outS: 0, outE: 5, layout: 'full', kw: 'hello' },
  { key: 'b', outS: 5, outE: 5.5, layout: 'punch', kw: 'quick' },
  { key: 'c', outS: 5.5, outE: 10, layout: 'behind', kw: 'money' },
];
test('positions sum to 100%', () => {
  const b = timelineBlocks(S, 10, 1000);
  assert.equal(b[0].leftPct, 0); assert.equal(b[1].leftPct, 50); assert.equal(b[2].widthPct, 45);
});
test('names come from LAYOUT_NAMES', () => assert.equal(timelineBlocks(S, 10, 1000)[1].name, 'Punch-in'));
test('narrow block hides its label', () => {
  const b = timelineBlocks(S, 10, 1000, 56); // b is 50px < 56
  assert.equal(b[0].showLabel, true); assert.equal(b[1].showLabel, false);
});
test('unknown layout falls back to its key', () => assert.equal(timelineBlocks([{ ...S[0], layout: 'zzz' }], 5, 500)[0].name, 'zzz'));
test('shotAt finds, clamps, handles empty', () => {
  assert.equal(shotAt(S, 5.2), 1); assert.equal(shotAt(S, -1), 0); assert.equal(shotAt(S, 99), 2); assert.equal(shotAt([], 1), -1);
});
test('a 4% shot on a 900px track shows its label (default min 36px)', () => {
  const b = timelineBlocks([{ key: 'x', outS: 0, outE: 2, layout: 'full', kw: 'a' }], 50, 900);
  assert.equal(b[0].showLabel, true);
});
test('movedPast: more than 4px is a drag', () => {
  assert.equal(movedPast(100, 104), false); assert.equal(movedPast(100, 105), true); assert.equal(movedPast(100, 95), true);
});
test('blockLabel joins name and kw, drops empty kw', () => {
  const b = { key: 'a', leftPct: 0, widthPct: 1, name: 'Split', kw: 'growth', color: '#000', showLabel: true };
  assert.equal(blockLabel(b), 'Split · growth'); assert.equal(blockLabel({ ...b, kw: '' }), 'Split');
});
test('a Smart AI edit page scene says Graphic, a clip scene says B-roll', () => {
  const b = timelineBlocks([{ key: 'p', outS: 0, outE: 2, layout: 'full', kw: '', scene: { on: 'page' } }, { key: 'c', outS: 2, outE: 4, layout: 'full', kw: '', scene: { on: 'clip' } }, { key: 'f', outS: 4, outE: 6, layout: 'full', kw: '', scene: { on: 'face' } }], 6, 600);
  assert.deepEqual(b.map((x) => x.name), ['Graphic', 'B-roll', 'Talking head']);
});
