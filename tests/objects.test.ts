import { test } from 'node:test';
import assert from 'node:assert/strict';
import { objectFor, WORK } from '../src/lib/objects.ts';
import { DRAWN } from '../src/lib/drawn.data.ts';
import { DRAWN_NAMES, parsedForTest, slotsFor } from '../src/lib/drawn.ts';
import { smartPlan } from '../src/lib/smart.ts';

test('a work word names our drawn object, plurals too; other words keep their line icons', () => {
  assert.deepEqual(['AI', 'videos', 'notes', 'emails', 'deadlines', 'companies'].map(objectFor), ['robot', 'video', 'notes', 'email', 'hourglass', 'office']);
  assert.deepEqual(['farming', 'light', 'time', 'water', 'strawberries', 'people'].map(objectFor), [null, null, null, null, null, null]);
});
test('every work word points at a drawing we have, and every drawing parses into shapes with only our five colours', () => {
  for (const [w, o] of Object.entries(WORK)) assert.ok(DRAWN_NAMES.includes(o), w + ' -> ' + o);
  for (const n of DRAWN_NAMES) {
    const svg = DRAWN[n]; assert.ok(parsedForTest(n).length > 0, n);
    const cols = new Set((svg.match(/#[0-9A-Fa-f]{6}/g) ?? []).map((c) => c.toUpperCase()));
    for (const c of cols) assert.ok(['#FF0A01', '#B30A01', '#0A0A01', '#FAFAF1', '#8A8A81'].includes(c), n + ' ' + c);
    assert.ok(!/<(script|image|text|use)\b/.test(svg), n);
  }
});
test('a look turns the slots into its colours: dark details stay visible on dark looks', () => {
  const d = slotsFor('#111214', '#F2F2F2', '#FF6A1A'), l = slotsFor('#F4F3EC', '#141414', '#E8432E');
  assert.equal(d.accent, '#FF6A1A'); assert.equal(l.ink, '#141414');
  assert.ok(d.surface !== d.ink && l.surface !== l.ink);
});
test('two different things in a list never share one picture, and a place name stays a place', () => {
  const say = (t: string) => t.split(' ').map((w, i) => ({ w, s: i * 0.3, e: i * 0.3 + 0.28 }));
  const w = say('Here is a small thing that nobody told you about yet. Next on the list, strawberries and mushrooms. The farm sits in Phoenix, and the greens sell fast.');
  const icons = smartPlan(w, w.at(-1)!.e + 0.4, {}).scenes.flatMap((s) => (s.graphic && 'items' in s.graphic ? s.graphic.items.map((c) => c.icon) : s.graphic && 'icon' in s.graphic ? [s.graphic.icon] : []));
  const objs = icons.filter((i) => i?.startsWith('obj:')).map((i) => i!.split(':')[1]);
  assert.equal(new Set(objs).size, objs.length, String(icons));
  assert.ok(!objs.includes('phoenix'), String(icons));
});
test('the same drawn object never comes back in the next few scenes: the next thing named takes its place', () => {
  const say = (t: string) => t.split(' ').map((w, i) => ({ w, s: i * 0.3, e: i * 0.3 + 0.28 }));
  const w = say('This is the story of a farm. A farm with robot workers actually runs. Nobody waters by hand any more. Cameras and AI inspect the plants as they grow. The harvest is huge.');
  const objs = smartPlan(w, w.at(-1)!.e + 0.4, {}).scenes.map((s) => (s.graphic && 'icon' in s.graphic ? s.graphic.icon : '')).filter((i) => i?.startsWith('obj:')).map((i) => i.split(':')[1]);
  for (let i = 1; i < objs.length; i++) assert.notEqual(objs[i], objs[i - 1], String(objs));
});
test('a line icon we have drawn shows as the drawing: "a time machine" keeps the robot, "learn" the book', () => {
  const say = (t: string) => t.split(' ').map((w, i) => ({ w, s: i * 0.3, e: i * 0.3 + 0.28 }));
  const w = say('Here is the strange part. They built a time machine and only AI is allowed inside. Nobody else gets in.');
  const icons = smartPlan(w, w.at(-1)!.e + 0.4, {}).scenes.map((s) => (s.graphic && 'icon' in s.graphic ? s.graphic.icon : '')).filter(Boolean);
  assert.ok(icons.every((i) => !/^(bot|book|bulb|mail|globe)$/.test(i!)), String(icons));
});
