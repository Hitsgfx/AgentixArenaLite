import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutMarks, faceMark, layoutMarks, markKey, namesIn, renameAll, sortMarks, titlesOf, wordMarks, type Box, type Moment } from '../src/lib/finalcheck.ts';
import type { Edit, Shot } from '../src/lib/style.ts';

const say = (s: string) => s.split(' ').map((w, i) => ({ w, s: i * 0.35, e: i * 0.35 + 0.3 }));
const shot = (o: Partial<Shot> = {}, i = 0): Shot => ({ key: `plan${i}`, outS: i * 4, outE: i * 4 + 4, layout: 'full', auto: 'full', zoom: 1, text: '', kw: '', ...o }) as Shot;
const edit = (shots: Shot[], words = say('hello there everyone')): Edit => ({ duration: shots.at(-1)!.outE, segs: [{ srcS: 0, srcE: 20, outS: 0, outE: 20 }], words, shots, caps: [], hookEnd: 0 });
const box = (s: string, x0: number, y0: number, x1: number, y1: number): Box => ({ s, x0, y0, x1, y1 });
const W = 1080, H = 1920;
const title = (...lines: string[]) => shot({ scene: { start: 0, on: 'face', title: { lines: lines.map((text) => ({ text, at: 0 })) } } });
const words = (s: string) => shot({ scene: { start: 0, on: 'page', graphic: { kind: 'text', words: s.split(' ').map((text) => ({ text, at: 0 })) } } });

test('text off the frame is marked once per shot, only when it stays there', () => {
  const e = edit([shot(), shot({}, 1)]);
  const off = box('HELLO', 900, 100, 1200, 200), at = (t: number, other: Box[]): Moment => ({ t, caps: [], other });
  assert.deepEqual(layoutMarks([at(1, [off]), at(1.25, [off]), at(1.5, [off])], e, W, H).map((m) => [m.kind, m.shot, m.t]), [['edge', 0, 1.25]]);
  assert.deepEqual(layoutMarks([at(1, [off]), at(1.25, [])], e, W, H), [], 'flying in');
  assert.deepEqual(layoutMarks([at(1, [box('ok', 2, 2, 1079, 1919)]), at(1.25, [box('ok', 2, 2, 1079, 1919)])], e, W, H), []);
  assert.deepEqual(layoutMarks([at(3.6, [off]), at(3.85, [off])], e, W, H), [], 'flying out');
  assert.equal(layoutMarks([at(3.9, [off]), at(4.1, [off])], e, W, H).length, 0, 'the last moment of one shot and the first of the next');
});

test('a caption on top of a title is marked; one under it is not', () => {
  const e = edit([shot()]), t = box('BIG TITLE', 200, 900, 880, 1000);
  const two = (c: Box): Moment[] => [1, 1.25].map((x) => ({ t: x, caps: [c], other: [t] }));
  const m = layoutMarks(two(box('and then', 300, 950, 700, 1010)), e, W, H);
  assert.equal(m[0].kind, 'over'); assert.match(m[0].text, /BIG TITLE/);
  assert.deepEqual(layoutMarks(two(box('and then', 300, 1000, 700, 1060)), e, W, H), []);
});

test('text on the face is marked; touching the chin is not', () => {
  const face = box('', 300, 400, 700, 900);
  assert.equal(faceMark(face, [box('WOW', 250, 600, 750, 720)], 2, 5)?.shot, 2);
  assert.equal(faceMark(face, [box('WOW', 250, 880, 750, 990)], 2, 5), null);
  assert.equal(faceMark(null, [box('WOW', 0, 0, 900, 900)], 2, 5), null);
});

test('a title that stops mid-phrase is marked', () => {
  const m = wordMarks(edit([title('ARE YOU CONCERNED', 'ABOUT HIRING A VIRTUAL', 'ASSISTANT BECAUSE OF')]));
  assert.deepEqual(m.map((x) => x.kind), ['title']); assert.match(m[0].text, /BECAUSE OF/);
});

test('good titles from real videos are left alone', () => {
  for (const s of ['Keeps pushing no matter what', "That's the skill nobody teaches you", 'Before they even get a chance to meet you', 'NOT JUST GOING TO WATCH ME DO IT', 'Biggest reliefs for a lot of our clients', 'THAT IT MEANS NEVER', 'Sign up']) {
    assert.deepEqual(wordMarks(edit([words(s)])), [], s);
  }
  assert.deepEqual(wordMarks(edit([words('This is what the money is for')], say('This is what the money is for. Next we go'))), [], 'he ends the sentence there');
});

const count = (value: number) => shot({ scene: { start: 0, on: 'page', graphic: { kind: 'count', value, label: 'views', at: 0.7, to: 1.2 } } });
test('a number that is not the one said is marked', () => {
  const m = wordMarks(edit([count(100)], say('videos hitting 100,000 views')));
  assert.deepEqual(m.map((x) => [x.kind, x.text]), [['number', 'Shows 100, but 100,000 is said']]);
  assert.equal(wordMarks(edit([count(100)], say('we have multiple videos hitting about 100,000 views'))).length, 1, 'the graphic comes up well before the word');
  assert.deepEqual(wordMarks(edit([count(10)], say('Ten of the 100 videos'))), [], 'another number that only starts the same');
  assert.equal(wordMarks(edit([count(1)], say('we made $1,250,000 there'))).length, 1);
  assert.deepEqual(wordMarks(edit([count(7)], say('seven of the 12 videos'))), [], 'another number in the same shot');
  assert.deepEqual(wordMarks(edit([count(10)], say('from 100 down to 10 views'))), [], 'both are said');
  assert.deepEqual(wordMarks(edit([count(100000)], say('videos hitting 100,000 views'))), []);
  assert.deepEqual(wordMarks(edit([count(5)], say('we now 5x views'))), []);
  assert.deepEqual(wordMarks(edit([count(2000000)], say('videos hitting 2 million views'))), []);
  assert.deepEqual(wordMarks(edit([count(7)], say('videos hitting seven views'))), [], 'a number said as a word');
});

test('titlesOf reads scenes and the older graphics', () => {
  assert.deepEqual(titlesOf(words('Keep moving forward')), ['Keep moving forward']);
  assert.deepEqual(titlesOf(shot({ mg: { kind: 'word', small: 'the', big: 'POINT', order: 'small-big' } })), ['the POINT']);
  assert.deepEqual(titlesOf(shot()), []);
});

test('a cut in the middle of speech is marked; a cut in a pause is not', () => {
  const sr = 8000, mono = new Float32Array(sr * 10); // speech 0-4 s and 5-10 s, silence between
  for (let i = 0; i < mono.length; i++) { const t = i / sr; mono[i] = (t < 4 || t > 5 ? 0.3 : 0.0005) * Math.sin(i * 0.4); }
  const segs = (a: number, b: number) => [{ srcS: 0, srcE: a, outS: 0, outE: a }, { srcS: b, srcE: 10, outS: a, outE: a + 10 - b }];
  const e = edit([shot(), shot({}, 1)]);
  assert.deepEqual(cutMarks(mono, sr, segs(4.1, 4.9), e), []);
  assert.equal(cutMarks(mono, sr, segs(3.5, 4.9), e).length, 1, 'cuts him off');
  assert.equal(cutMarks(mono, sr, segs(4.1, 5.5), e).length, 1, 'comes in mid-word');
  assert.deepEqual(cutMarks(mono, sr, segs(3, 3), e), [], 'a split takes nothing out');
  assert.deepEqual(cutMarks(new Float32Array(sr * 10), sr, segs(3.5, 4.9), e), [], 'no voice at all: nothing to cut into');
});

test('names: once each, in mid-sentence, with codes; ordinary words stay out', () => {
  const n = namesIn(say('Grab a copy of Winfewl today. Neil Patel himself says that Neil Patel likes SOC2 and ChatGPT. The end is on the 3rd day, I think I\'m done.'));
  assert.deepEqual(n.map((x) => x.name), ['Winfewl', 'Neil Patel', 'SOC2', 'ChatGPT']);
  assert.deepEqual([n[1].i, n[1].n], [6, 2]);
  assert.deepEqual(namesIn(say('So Google AI is here. When Claude talks, listen.')).map((x) => x.name), ['Google AI', 'Claude']);
});

test('a name is fixed everywhere, with its punctuation', () => {
  assert.equal(renameAll(say('Get Winfewl today, winfewl. Not Winfewls'), 'Winfewl', 'Windfuel').map((w) => w.w).join(' '), 'Get Windfuel today, Windfuel. Not Winfewls');
  assert.equal(renameAll(say('Ask Neel Patel, now'), 'Neel Patel', 'Neil Patel').map((w) => w.w).join(' '), 'Ask Neil Patel, now');
});

test('marks keep their order, and "Fine" is per text', () => {
  const e = edit([shot(), shot({}, 1)]);
  const a = { kind: 'cut' as const, shot: 0, t: 1, text: 'x' }, b = { kind: 'number' as const, shot: 1, t: 5, text: 'y' };
  assert.deepEqual(sortMarks([a, b]), [b, a]);
  assert.notEqual(markKey(b, e), markKey({ ...b, text: 'z' }, e));
  assert.equal(markKey(b, e), 'number:plan1:y');
});
