// The mistakes seen in the real AS #088 exports, pinned.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit, keywordOf, numberIn } from '../src/lib/style.ts';
import { packById, scriptSubject } from '../src/lib/packs.ts';
import { FILLER } from '../src/lib/mixed.ts';
import { loudness } from '../src/lib/loudness.ts';
import { mixDown } from '../src/lib/sound.ts';
import { smartPlan } from '../src/lib/smart.ts';
import { joinSlash } from '../src/lib/keyword.ts';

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

test('a version number belongs to its name: never a big number, in any mode', () => {
  const smart = (s: string) => { const w = say('Here is a small thing nobody told you about yet. ' + s + ' Then we looked at the rest of it for a while.'); return smartPlan(w, w.at(-1)!.e + 0.4).scenes.flatMap((x) => (x.graphic?.kind === 'count' ? [(x.graphic as { value: number }).value] : [])); };
  // as the caption AI hears it: "5" and ".6" are two words
  assert.equal(joinSlash(say('Opus 5 .6 and GPT 6 .3 Astra')).map((w) => w.w).join(' '), 'Opus 5.6 and GPT 6.3 Astra');
  assert.equal(joinSlash(say('It has 5. .6 is next')).map((w) => w.w).join(' '), 'It has 5. .6 is next');
  // the spoken line the mistake was found in, with its real times: it showed 5 "6 scored", 6 "3 Astra scored" and 4 "Neon scored"
  const heard = "Four, 0.60 0.78|it 1.20 1.32|scores 1.32 1.72|higher. 1.72 2.26|On 2.76 2.90|artificial 2.90 3.38|analysis, 3.38 4.04|an 4.22 4.36|independent 4.36 4.82|ranking, 4.82 5.30|Opus 5.72 6.00|5 6.00 6.34|.6 6.34 6.96|scored 6.96 7.40|65. 7.40 8.24|OpenAI's 8.84 9.58|GPT 9.58 9.96|6 9.96 10.30|.3 10.30 10.82|Astra 10.82 11.30|scored 11.30 11.68|61. 11.68 12.40|Google's 13.00 13.40|Gemini 13.40 13.68|4 13.68 14.06|Neon 14.06 14.42|scored 14.42 14.94|59. 14.94 15.68|Five, 16.24 16.48|if 16.82 17.06|you 17.06 17.24|use 17.24 17.52|Claude 17.52 17.78|for 17.78 18.14|free, 18.14 18.46|you 18.46 18.78|now 18.78 19.04|get 19.04 19.28|the 19.28 19.42|new 19.42 19.66|Sonnet 19.66 20.16|automatically. 20.16 20.92".split('|').map((x) => { const [w, s, e] = x.split(' '); return { w, s: +s, e: +e }; });
  const chart = smartPlan(heard, heard.at(-1)!.e + 0.4).scenes.flatMap((x) => (x.graphic?.kind === 'bars' ? [x.graphic] : [])).at(-1)!, counts = chart.items.map((b) => [b.value, b.text]); // three scores: one chart
  assert.deepEqual(counts, [[65, 'Opus 5.6'], [61, "OpenAI's GPT 6.3 Astra"], [59, "Google's Gemini 4 Neon"]]);
  for (const s of ['Gemini 4 is out now for everyone.', 'We tested it with GPT 5 for a week.', 'Five, if you use Claude for free, you get it too.']) assert.deepEqual(smart(s), [], s);
  // real figures stay
  for (const [s, v] of [['You can download over 1,000 Excel templates right now.', 1000], ['We tested 5 tools for a week.', 5], ['It is rated 4.8 stars by users.', 4.8], ['In America 40 people tried it.', 40], ['Five tools do the same job.', 5]] as [string, number][]) assert.ok(smart(s).includes(v), `${s} -> ${smart(s)}`);
  const tail = ' and then we keep talking about the rest of this for a while longer.';
  for (const s of ['We tested it with Opus 5 .6 for a whole week', 'Then came version 2.5 of the app']) assert.deepEqual(stats('Here is the first line of the video. ' + s + tail), [], s);
  assert.ok(stats('Here is the first line of the video. The average is 4.8 stars from buyers' + tail).includes('4.8'));
  assert.equal(numberIn(say('We tested Gemini 4 Neon today')), null);
  assert.equal(numberIn(say('We tested 4 tools today')), '4');
});

test('"100" ",000" is one number: captions, graphics and hand edits all say 100,000', async () => {
  const w = say('We hit big numbers here. Multiple videos hitting 100 ,000 plus views every single month now. That is a lot of people watching what we make for them today.');
  assert.deepEqual(joinSlash(w).map((x) => x.w).filter((x) => /\d/.test(x)), ['100,000']);
  assert.deepEqual(joinSlash(say('about 1 ,250 ,000 people')).map((x) => x.w), ['about', '1,250,000', 'people']);
  assert.deepEqual(joinSlash(say('take 3 , then 4')).map((x) => x.w), ['take', '3', ',', 'then', '4']);
  const n = smartPlan(w, w.at(-1)!.e + 0.3).scenes.flatMap((s) => (s.graphic?.kind === 'count' ? [[s.graphic.value, s.graphic.label]] : []));
  assert.equal(n.length, 1); assert.equal(n[0][0], 100000); assert.doesNotMatch(String(n[0][1]), /000/);
  const { spanOf } = await import('../src/lib/wordcheck.ts');
  const i = w.findIndex((x) => x.w === '100');
  assert.equal(spanOf(w, i, '100,000'), 2, 'changing the caption takes both heard words');
  assert.equal(spanOf(say('GPT 5 .6 is out'), 1, '5.6'), 2);
  assert.equal(spanOf(say('about 1 ,250 ,000 people'), 1, '1,250,000'), 3);
});
