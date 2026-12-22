import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseClipName } from '../src/lib/brollname.ts';

test('parseClipName: industry_sub_action_nn', () => {
  const f = parseClipName('coaching_books-and-publishing_pulling-book-from-shelf_01.mp4', 'B-Rolls  [1912]/B-ROLL NOV 30 [1660]');
  assert.equal(f.industry, 'coaching');
  assert.equal(f.sub, 'books and publishing');
  assert.equal(f.action, 'pulling book from shelf');
  assert.equal(f.shot, '');
});

test('parseClipName: no underscores keeps every word', () => {
  const f = parseClipName('Woman Typing On Laptop.mov', 'B-Rolls');
  assert.equal(f.industry, '');
  assert.deepEqual(f.words, ['woman', 'typing', 'on', 'laptop']);
});

test('parseClipName: shot words land in shot', () => {
  assert.equal(parseClipName('fitness_gym_close-up-of-hands_02.mp4', '').shot, 'close-up');
  for (const s of ['wide', 'medium', 'aerial', 'overhead', 'pov'])
    assert.equal(parseClipName(`real-estate_homes_${s}-view-of-house_01.mp4`, '').shot, s);
});
