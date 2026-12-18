import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubs, cuesToWords, buildVtt, buildTxt } from '../src/lib/subs.ts';
import type { Edit } from '../src/lib/style.ts';

const edit = {
  caps: [
    { outS: 0, outE: 1.5, words: [{ w: 'Hello', s: 0, e: 1 }, { w: ' there ', s: 1, e: 1.5 }] },
    { outS: 3661.25, outE: 3662, words: [{ w: 'Bye', s: 0, e: 1 }] },
  ],
} as unknown as Edit;

test('messy SRT: BOM, CRLF, no numbers, overlap, empty cue, ms separators', () => {
  const src = '\uFEFF1\r\n00:00:01,500 --> 00:00:04,000\r\nHello\r\nworld\r\n\r\n00:00:03.000 --> 00:00:05.000\r\nSecond\r\n\r\n3\r\n00:00:06,000 --> 00:00:07,000\r\n\r\n';
  const c = parseSubs(src);
  assert.deepEqual(c, [
    { start: 1.5, end: 3, text: 'Hello\nworld' },
    { start: 3, end: 5, text: 'Second' },
  ]);
});

test('VTT: header, note, cue ids, settings, short timestamps, tags, sorted', () => {
  const src = 'WEBVTT\n\nNOTE hi\n\nb\n00:02.000 --> 00:03.000 align:start position:10%\n<i>Two</i>\n\n00:00:00.500 --> 00:00:01.000\nOne\n';
  assert.deepEqual(parseSubs(src), [
    { start: 0.5, end: 1, text: 'One' },
    { start: 2, end: 3, text: 'Two' },
  ]);
});

test('cuesToWords spreads evenly', () => {
  const w = cuesToWords([{ start: 0, end: 2, text: 'a b c d' }]);
  assert.deepEqual(w.map((x) => x.s), [0, 0.5, 1, 1.5]);
  assert.equal(w[3].e, 2);
});

test('buildVtt / buildTxt', () => {
  const v = buildVtt(edit);
  assert.ok(v.startsWith('WEBVTT\n\n'));
  assert.ok(v.includes('00:00:00.000 --> 00:00:01.500\nHello there'));
  assert.ok(v.includes('01:01:01.250 --> 01:01:02.000'));
  assert.equal(buildTxt(edit), 'Hello there\nBye\n');
});

test('2.1: a whitespace-only line still separates cues; SRT {\\an8} override tags are stripped', () => {
  const srt = '1\n00:00:01,000 --> 00:00:02,000\n{\\an8}Top line\n \t\n2\n00:00:03,000 --> 00:00:04,000\nSecond {\\i1}cue{\\i0}\n';
  const cues = parseSubs(srt);
  assert.deepEqual(cues.map((c) => c.text), ['Top line', 'Second cue']);
  assert.deepEqual(cues.map((c) => c.start), [1, 3]);
});
