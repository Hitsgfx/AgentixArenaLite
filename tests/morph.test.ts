import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pillRect, springLinear } from '../src/lib/morph.ts';

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, width: w, height: h, left: x, top: y, right: x + w, bottom: y + h }) as DOMRectReadOnly;

test('pillRect is the target relative to its container, same size', () => {
  assert.deepEqual(pillRect(rect(100, 50, 400, 40), rect(120, 54, 80, 32)), { x: 20, y: 4, w: 80, h: 32 });
});

test('springLinear: a CSS linear() from 0 to 1 that lasts the spring settle time', () => {
  const s = springLinear({ stiffness: 380, damping: 32 });
  assert.match(s.easing, /^linear\(0, .+, 1\)$/);
  assert.ok(s.ms > 200 && s.ms < 800, `ms ${s.ms}`);
  const pts = s.easing.slice(7, -1).split(', ').map(Number);
  assert.ok(Math.max(...pts) > 1 && Math.max(...pts) < 1.1, 'a small overshoot, no wild bounce');
});
