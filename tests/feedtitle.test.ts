import { test } from 'node:test';
import assert from 'node:assert/strict';
import { twoLines, oneLine, isFeed } from '../src/lib/scenedraw.ts';

test('4:5 titles fold into two even lines, keep every word, the highlighter and each line\'s start', () => {
  const ls = [{ text: 'WHEN PEOPLE LIST', at: 1 }, { text: 'THE JOB SAFEST', at: 1.6, mark: 2 }, { text: 'FROM AI', at: 2.2 }];
  const two = twoLines(ls);
  assert.equal(two.length, 2);
  assert.equal(two.map((l) => l.text).join(' '), 'WHEN PEOPLE LIST THE JOB SAFEST FROM AI');
  assert.deepEqual(two.map((l) => l.text), ['WHEN PEOPLE LIST THE', 'JOB SAFEST FROM AI']); // even lines, so the type stays big
  assert.deepEqual(two.map((l) => l.at), [1, 1.6]);
  assert.deepEqual(two.map((l) => l.mark), [undefined, 2])
  const short = ls.slice(0, 2); assert.equal(twoLines(short), short); // two lines already: untouched
  assert.deepEqual([isFeed(1080, 1350), isFeed(1080, 1920), isFeed(1080, 1080), isFeed(1920, 1080)], [true, false, false, false]);
});

test('16:9 titles are one wide line with every word and the highlighter', () => {
  const one = oneLine([{ text: 'WORK THAT', at: 3 }, { text: 'CHANGED', at: 3.5, mark: 3.7 }]);
  assert.deepEqual(one, [{ text: 'WORK THAT CHANGED', at: 3, mark: 3.7 }]);
});
