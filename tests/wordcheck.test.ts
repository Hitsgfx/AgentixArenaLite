import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareScript, fixItems, moveEdits, replaceWords, spanOf, suspects } from '../src/lib/wordcheck.ts';

const say = (t: string) => t.split(' ').map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 })), text = (w: { w: string }[]) => w.map((x) => x.w.trim()).join(' ');

test('a sound-alike is flagged only where the subject makes it wrong', () => {
  const farm = say('The robots move each plant to the light. Seating happens automatically. The crops grow fast.');
  assert.deepEqual(suspects(farm).map((x) => [x.heard, x.guess]), [['Seating', 'Seeding']]);
  assert.deepEqual(suspects(say('The restaurant has seating for forty people and a long wait at the door.')), []);
  assert.deepEqual(suspects(say('Ask clod or ChatGPT the same prompt.')).map((x) => x.guess), ['Claude']);
});
test('a near miss of a word said more often, and a doubled word, are flagged; word forms are not', () => {
  assert.deepEqual(suspects(say('We saw Opollo build it. Then Opollo runs it. But then Opolo sold it.')).map((x) => [x.heard, x.guess]), [['Opolo', 'Opollo']]);
  assert.deepEqual(suspects(say('It is on sale at Whole Foods. A company whose machines help Whole Foods.')), []);
  assert.deepEqual(suspects(say('We saw the the farm.')).map((x) => x.heard), ['the']);
  assert.deepEqual(suspects(say('Robots work. Robots help. One robot rests. Planted plants grow, plants rest.')), []);
});
test('the real script finds every difference, skips numbers written another way, and refuses another video\'s script', () => {
  const w = say('Seating happens automatically. Greens are ready in fifteen days. Robots built by auto store help whole food stores.');
  assert.deepEqual(compareScript(w, 'Seeding happens automatically. Greens are ready in 15 days. Robots built by AutoStore help Whole Foods stores.')!.map((x) => [x.heard, x.guess]), [['Seating', 'Seeding'], ['auto store', 'AutoStore'], ['food', 'Foods']]);
  assert.equal(compareScript(w, 'Crack three eggs into a cold pan and keep the heat low for four minutes.'), null);
  assert.deepEqual(compareScript(w, text(w)), []);
});
test('a fix keeps the punctuation and the time; nothing typed takes the word out', () => {
  const w = say('Then auto store, wins now.');
  const a = replaceWords(w, 1, 2, 'AutoStore'); assert.equal(text(a), 'Then AutoStore, wins now.'); assert.deepEqual([a[1].s, +(a[1].e.toFixed(2))], [0.5, 1.39]);
  assert.equal(text(replaceWords(say('We saw the the farm.'), 3, 1, '')), 'We saw the farm.');
  assert.equal(text(replaceWords(say('Seating, yes.'), 0, 1, 'Seeding')), 'Seeding, yes.');
});
test('a caption word made of two heard words is replaced as a whole, and hand-made captions get the same fix', () => {
  const w = say('say slash MindMap, pesticide -free food'); assert.deepEqual([spanOf(w, 1, '/MindMap,'), spanOf(w, 3, 'pesticide-free'), spanOf(w, 5, 'food')], [2, 2, 1]);
  const b = say('Seating happens'), tl = { version: 1, shotEdits: {}, tracks: [{ id: 'c', kind: 'caption', name: '', items: [{ id: 'x', start: 0, end: 1, props: { hand: true, words: b } }], muted: false, hidden: false, locked: false }] } as any;
  assert.equal(text((fixItems(tl, b, replaceWords(b, 0, 1, 'Seeding')).tracks[0].items[0].props as any).words), 'Seeding happens');
});
test('joining two words keeps a hand-made shot change on its own shot', () => {
  const b = say('Robots built by auto store glide over the grid'), a = replaceWords(b, 3, 2, 'AutoStore'); // "glide" was w5, now w4
  assert.deepEqual(moveEdits({ w0: 1, w5: 2, x: 3 }, b, a), { w0: 1, w4: 2, x: 3 });
  assert.equal(a[4].w, 'glide');
});
