import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutPauses, srcToOut } from '../src/lib/style.ts';
import { cutRetakes } from '../src/lib/retakes.ts';

const say = (text: string, at = (i: number) => i * 0.4) => text.split(' ').map((w, i) => ({ w, s: at(i), e: at(i) + 0.3, i }));

test('"so the thing is so the thing is we grew" cuts the first "so the thing is"', () => {
  const words = say('so the thing is so the thing is we grew');
  const segs = cutRetakes(words, cutPauses(words, 5));
  for (const w of words.slice(0, 4)) assert.equal(srcToOut(segs, (w.s + w.e) / 2), null, w.w);
  for (const w of words.slice(4)) assert.notEqual(srcToOut(segs, (w.s + w.e) / 2), null, w.w);
  assert.ok(segs.every((g, k) => k === 0 ? g.outS === 0 : Math.abs(g.outS - segs[k - 1].outE) < 1e-9), 'out times packed');
});

test('two repeats more than 4 s apart are both kept', () => {
  // the second "so the thing is" starts 6 s after the first ends (start-to-start 7.2 s): over 4 s either way
  const words = say('so the thing is we grew so the thing is', (i) => (i < 6 ? i * 0.4 : 8 + (i - 6) * 0.4));
  const pauses = cutPauses(words, 10);
  assert.deepEqual(cutRetakes(words, pauses), pauses);
});

test('a repeated 3-word opening with new words after it is not a retake', () => {
  for (const text of ['it is one of the best and one of the worst', 'I want to thank my mom and I want to thank my dad', 'no no no no no no', 'very very very good']) {
    const words = say(text);
    const pauses = cutPauses(words, 6);
    assert.deepEqual(cutRetakes(words, pauses), pauses, text);
  }
});

test('up to two fillers between the takes still count as a retake', () => {
  for (const text of ['so the thing is um so the thing is we grew', 'so the thing is you know so the thing is we grew']) {
    const words = say(text);
    const segs = cutRetakes(words, cutPauses(words, 6));
    const second = words.findIndex((w, k) => k > 0 && w.w === 'so');
    for (const w of words.slice(0, second)) assert.equal(srcToOut(segs, (w.s + w.e) / 2), null, `${text}: ${w.w}`);
    for (const w of words.slice(second)) assert.notEqual(srcToOut(segs, (w.s + w.e) / 2), null, `${text}: ${w.w}`);
  }
  const three = say('so the thing is um uh like so the thing is we grew');
  const pauses = cutPauses(three, 6);
  assert.deepEqual(cutRetakes(three, pauses), pauses, 'three fillers: kept');
});

test('two identical words are not a retake', () => {
  const words = say('we grew we grew fast');
  const pauses = cutPauses(words, 3);
  assert.deepEqual(cutRetakes(words, pauses), pauses);
});
