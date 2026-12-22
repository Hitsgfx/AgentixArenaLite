// The mistakes seen in the real AS #088 exports, pinned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit, keywordOf } from '../src/lib/style.ts';
import { packById, scriptSubject } from '../src/lib/packs.ts';
import { FILLER } from '../src/lib/mixed.ts';
import { loudness } from '../src/lib/loudness.ts';
import { mixDown } from '../src/lib/sound.ts';

const say = (s: string) => s.split(' ').map((w, i) => ({ w, s: i * 0.35, e: i * 0.35 + 0.3 }));
const key = (s: string) => keywordOf(say(s)).toLowerCase();
const stats = (s: string) => { const w = say(s); return [1, 2, 3].flatMap((seed) => buildEdit(w, w.at(-1)!.e + 0.3, packById('circuit'), seed, { cutout: true }).shots.flatMap((x) => (x.mg?.kind === 'stat' ? [x.mg.value] : []))); };

test('labels, versions and years are not statistics; real figures still are', () => {
  const tail = ' and then we keep talking about the rest of this for a while longer.';
  for (const s of ['Things you can do with ChatGPT today friends. Part 1. Go to ChatGPT and start a new chat', 'Open the app and go to step 2 of the setup', 'We tested it with GPT 5 for a whole week', 'That was the plan back in 2024 for everyone']) assert.deepEqual(stats('Here is the first line of the video. ' + s + tail), [], s);
  for (const [s, v] of [['We made $500 in one day', '$500'], ['Our reach grew 45 percent in a month', '45%'], ['They use 3 tools every day', '3'], ['It took 12,000 hours to build', '12,000']]) assert.ok(stats('Here is the first line of the video. ' + s + tail).includes(v), s);
});

test('key words are the point of the line, not its longest word', () => {
  assert.equal(key('If you prefer notes, say,'), 'notes');
  assert.equal(key('It turns the topic into a board of colorful sticky notes'), 'notes');
  assert.equal(key('It will give you a clean MindMap picture'), 'mindmap');
  assert.equal(key('you can turn any topic into a picture you understand at a glance.'), 'glance');
  assert.equal(key('Go to ChatGPT and start a new chat.'), 'chatgpt');
  assert.notEqual(key('Part 1. Go to ChatGPT'), '1');
});

test('a phrase cut in half by the next shot does not become the title', () => {
  assert.equal(keywordOf(say('It turns the topic into a board of colorful sticky'), true), 'board');
  const w = say('Here is the opening line for everyone watching. Then you look at it for a while. Comment prompt, and I will send you exactly what to type.');
  assert.equal(buildEdit(w, w.at(-1)!.e + 0.3, packById('launch'), 1, { cutout: true }).shots.flatMap((x) => (x.mg?.kind === 'cta' ? [x.mg.text] : []))[0], 'Comment prompt');
});

test('a card never quotes across "Part 1." into the next sentence', () => {
  const w = say('Things you did not know you can do with ChatGPT friends. Part 1. Go to ChatGPT and start a new chat right now. Then we will look at the whole board together.');
  for (const seed of [1, 2, 3, 4]) for (const s of buildEdit(w, w.at(-1)!.e + 0.3, packById('launch'), seed, { cutout: true, layouts: { card: 1 } }).shots) if (s.mg && s.mg.kind !== 'hook' && 'text' in s.mg) assert.doesNotMatch(s.mg.text, /\b1\b/);
});

test('the key word comes from the sentence the card quotes', () => {
  const w = say('Here is the opening line for everyone watching. Type your topic, image. It turns that into a board of sticky notes for you. So instead of reading the same pages again you just look.');
  for (const seed of [1, 2, 3, 4, 5]) for (const s of buildEdit(w, w.at(-1)!.e + 0.3, packById('launch'), seed, { cutout: true, layouts: { page: 1, full: 1 } }).shots) if (s.mg?.kind === 'keyword' && (s.mg.sub ?? '').split(' ').length < 7) assert.ok(s.mg.sub!.includes(s.mg.text), `${s.mg.text} / ${s.mg.sub}`);
});

test('the label names the script\'s subject, or nothing', () => {
  assert.equal(scriptSubject('ChatGPT prompts for every workflow'), 'AI tools');
  assert.equal(scriptSubject('hello there my friend'), '');
});

class Buf { // the little of AudioBuffer that mixDown needs
  d: Float32Array[]; length: number; numberOfChannels: number; sampleRate: number;
  constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) { this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate; this.d = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length)); }
  getChannelData(c: number) { return this.d[c]; }
}
test('loudness: a 997 Hz tone at -23 dBFS in both channels reads -23 LUFS, and the mix lands on -14 without clipping', () => {
  const sr = 48000, n = sr * 5, tone = Float32Array.from({ length: n }, (_, i) => 10 ** (-23 / 20) * Math.sin((2 * Math.PI * 997 * i) / sr));
  assert.ok(Math.abs(loudness(tone, tone, sr) + 23) < 0.1);
  const g = globalThis as unknown as { AudioBuffer?: unknown }, old = g.AudioBuffer;
  g.AudioBuffer = Buf;
  try {
    const v = new Buf({ length: n, numberOfChannels: 1, sampleRate: sr }); v.d[0].set(tone);
    const out = mixDown(v as unknown as AudioBuffer, null, sr, n);
    assert.ok(Math.abs(loudness(out.getChannelData(0), out.getChannelData(1), sr) + 14) < 1.1);
    assert.ok(out.getChannelData(0).every((x) => Math.abs(x) <= 0.8901));
  } finally { g.AudioBuffer = old; }
});

test('fillers are never the coloured word', () => {
  for (const w of ['of', 'any', 'with', 'Ill', 'the', 'your']) assert.ok(FILLER.test(w), w);
  for (const w of ['notes', 'ChatGPT', 'image', 'glance']) assert.ok(!FILLER.test(w), w);
});
