import { test } from 'node:test';
import assert from 'node:assert/strict';
import { smartPlan } from '../src/lib/smart.ts';
import { readPlan, texts, type Graphic } from '../src/lib/director.ts';
import { renderEdit } from '../src/lib/undo.ts';
import { packById } from '../src/lib/packs.ts';
import { lostWords } from '../src/lib/finalcheck.ts';
import { figure } from '../src/lib/talk.ts';

const OPEN = 'Here is a small thing that nobody told you about yet. ', END = ' And that is how the whole thing works for us today.';
const say = (text: string) => text.split(' ').map((w, i) => ({ w, s: i * 0.32, e: i * 0.32 + 0.3 }));
const plan = (x: string) => { const w = say(OPEN + x + END); return smartPlan(w, w.at(-1)!.e + 0.4); };
const all = <K extends Graphic['kind']>(x: string, kind: K) => plan(x).scenes.flatMap((s) => (s.graphic?.kind === kind ? [s.graphic as Extract<Graphic, { kind: K }>] : []));

test('figures of one kind with their own names are one chart that grows, and it says each figure', () => {
  const b = all('Tesla was worth about $1.6 trillion, and SpaceX was worth about $1.8 trillion.', 'bars');
  assert.deepEqual(b.map((g) => g.items.map((x) => [x.text, x.value])), [[['Tesla', 1.6]], [['Tesla', 1.6], ['SpaceX', 1.8]]]);
  assert.equal(b[0].items[0].of, 2); assert.equal(figure(1.6, '$', ' trillion'), '$1.6 trillion');
  assert.ok(texts({ start: 0, on: 'page', graphic: b[1] }).some((x) => x.text.includes('$1.8 trillion SpaceX')));
});
test('no chart for the same name twice, for different units, or for a fall beside a rise', () => {
  for (const x of ['The first ad got 1,200 clicks, and the second ad got 3,400 clicks.', 'Rent was $900, and food was 40% of it.', "Tesla's stock fell about 10% that day, while SpaceX's stock went up almost 12%."]) assert.equal(all(x, 'bars').length, 0, x);
});
test('a figure shows which way it went only when he says so', () => {
  const way = (x: string) => all(x, 'count').map((g) => g.way);
  assert.deepEqual(way('Traffic dropped by 25% after the update.'), ['down']); assert.deepEqual(way('Our sales went up 40 percent in a month.'), ['up']); assert.deepEqual(way('Revenue is down 12% this year.'), ['down']);
  for (const x of ['We make a 20% down payment today.', 'It did not go up 30% at all.', 'We keep 30% of it.']) assert.ok(way(x).every((w) => !w), x);
});
test('a message that arrives is a notification, in his words; one to send, or one that never came, is not', () => {
  const [a] = all('Then my phone rang and I got a message from a new client.', 'notify'); assert.match(a.text, /^I got a message from a new client$/); assert.ok(!a.many);
  assert.equal(all('The leads started coming in the next morning.', 'notify')[0].many, true);
  for (const x of ['You need to send an email first.', 'I never got a call back.', 'Read the email again.', 'The text on the page is small.']) assert.equal(all(x, 'notify').length, 0, x);
});
test('what somebody said becomes a message, word by word', () => {
  assert.equal(all('She said, I want to start on Monday.', 'chat')[0].words.map((w) => w.text).join(' '), 'I want to start on Monday'); assert.equal(all('I said, are you serious?', 'chat')[0].me, true);
  assert.equal(all('He said that it was fine.', 'chat').length, 0);
});
test('every word he says is on screen, in the graphic or in the caption, little words too', () => {
  for (const x of ['3 engineers gave 26 AI workers 72 hours to build a company, live on stream.', 'Tesla was worth about $1.6 trillion, and SpaceX was worth about $1.8 trillion.', 'She said, I want to start on Monday.', 'The leads started coming in the next morning.', 'Our sales went up 40 percent in a month.', 'It works with PDFs, website links, spreadsheets, and Notion pages.'])
    for (const recipe of [undefined, 'glass', 'ring', 'paper']) {
      const words = say(OPEN + x + END), srcDur = words.at(-1)!.e + 0.4, e = renderEdit({ words, srcDur, seed: 3, shotEdits: {}, cutout: true, recipe, plan: smartPlan(words, srcDur) } as any, packById('ignite'));
      assert.deepEqual(lostWords(e).map((l) => l.w.w), [], `${recipe}: ${x}`);
    }
});
test('plans with the new graphics can be saved and read', () => { for (const x of ['Tesla was worth about $1.6 trillion, and SpaceX was worth about $1.8 trillion.', 'She said, I want to start on Monday.', 'You get an email every single day.']) readPlan(JSON.stringify(plan(x))); });
