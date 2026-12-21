import { test } from 'node:test';
import assert from 'node:assert/strict';
import { objectFor } from '../src/lib/objects.ts';
import { smartPlan } from '../src/lib/smart.ts';

test('a word names the real thing: our work words first, plurals too, ideas keep their line icons', () => {
  assert.deepEqual(['strawberries', 'mushrooms', 'lettuce', 'AI', 'video', 'notes', 'email', 'tomatoes'].map(objectFor), ['strawberry', 'mushroom', 'leafy-green', 'robot', 'movie-camera', 'spiral-notepad', 'e-mail', 'tomato']);
  assert.deepEqual(['farming', 'light', 'time', 'water', 'grid', 'people'].map(objectFor), [null, null, null, null, null, null]);
});
test('two different things in a list never share one picture, and a place name stays a place', () => {
  const say = (t: string) => t.split(' ').map((w, i) => ({ w, s: i * 0.3, e: i * 0.3 + 0.28 }));
  const w = say('Here is a small thing that nobody told you about yet. Next on the list, strawberries and mushrooms. The farm sits in Phoenix, and the greens sell fast.');
  const icons = smartPlan(w, w.at(-1)!.e + 0.4, {}).scenes.flatMap((s) => (s.graphic && 'items' in s.graphic ? s.graphic.items.map((c) => c.icon) : s.graphic && 'icon' in s.graphic ? [s.graphic.icon] : []));
  const objs = icons.filter((i) => i?.startsWith('obj:')).map((i) => i!.split(':')[1]);
  assert.equal(new Set(objs).size, objs.length, String(icons));
  assert.ok(!objs.includes('phoenix'), String(icons));
});
