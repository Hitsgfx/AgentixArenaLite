import { test } from 'node:test';
import assert from 'node:assert/strict';
import { joinSlash } from '../src/lib/keyword.ts';
import { planEdit, type Plan } from '../src/lib/director.ts';
import { buildEdit } from '../src/lib/style.ts';
import { packById } from '../src/lib/packs.ts';

const say = (t: string) => t.split(' ').map((w, i) => ({ w, s: i * 0.4, e: i * 0.4 + 0.36 })), join = (t: string) => joinSlash(say(t)).map((w) => w.w).join(' ');

test('a spoken slash is a command after say / type / tell, and stays a verb everywhere else', () => {
  assert.equal(join('Then, tell ChatGPT, slash MindMap, your topic, image.'), 'Then, tell ChatGPT, /MindMap, your topic, image.');
  assert.equal(join('If you prefer notes, say, slash sticky notes, your topic.'), 'If you prefer notes, say, /sticky notes, your topic.');
  assert.equal(join('Type slash imagine and wait.'), 'Type /imagine and wait.');
  for (const x of ['You can slash your costs without feeling poor.', 'We tell you how to slash prices fast.', 'Use it to slash bills.', 'Slash spending this month.', 'I said it. Slash costs now.', 'Type a slash.']) assert.equal(join(x), x);
  const [, , , w] = joinSlash(say('Then, tell ChatGPT, slash MindMap, now')); assert.deepEqual([+w.s.toFixed(2), +w.e.toFixed(2)], [1.2, 1.96]);
});
test('a caption that only repeats the graphic is hidden; one missing word keeps it; subtitle files keep both', () => {
  const words = say('Never bought lottery tickets. People wait on luck all day long.'), e = buildEdit(words, 5, packById('career'), 1, { cutout: false });
  const plan: Plan = { name: 'x', end: 5, scenes: [{ start: 0, on: 'page', graphic: { kind: 'text', words: words.slice(0, 4).map((w) => ({ text: w.w, at: w.s })) } }, { start: 1.6, on: 'face', title: { lines: [{ text: 'WAIT ON LUCK', at: 1.6 }] } }] };
  const q = planEdit(e, plan), hid = q.caps.filter((c) => c.shown).flatMap((c) => c.words.map((w) => w.w)), kept = q.caps.filter((c) => !c.shown).flatMap((c) => c.words.map((w) => w.w));
  assert.deepEqual(hid.slice(0, 4), ['Never', 'bought', 'lottery', 'tickets.']);
  assert.ok(kept.includes('People') && kept.includes('day'));
  assert.equal(q.caps.flatMap((c) => c.words).length, words.length);
});

test('a short word that ends a sentence never stands alone: the word before it comes down with it', () => {
  const caps = buildEdit(say('Then comment below, and I will send it! Now go.'), 6, packById('career')!, 1).caps.map((c) => c.words.map((w) => w.w).join(' '));
  assert.deepEqual(caps, ['Then comment below,', 'and I will', 'send it!', 'Now go.']); // still four words at most
});

test('a caption is hidden when its real words are already in the title, even if it adds a little word like "the"', () => {
  const ws = say('The work that changed is the'), e = buildEdit(ws, 3, packById('career')!, 1);
  const plan = { name: 't', by: 'smart', end: 3, scenes: [{ start: 0, on: 'face', title: { pos: 'bottom', lines: [{ text: 'WORK THAT CHANGED', at: 0 }] } }] } as unknown as Plan;
  const caps = planEdit(e, plan).caps.map((c) => [c.words.map((w) => w.w).join(' '), !!c.shown]);
  assert.deepEqual(caps, [['The work that changed', true], ['is the', false]]);
});
