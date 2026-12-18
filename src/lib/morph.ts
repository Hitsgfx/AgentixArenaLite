// The morphing selection pill: pure geometry and the spring as a CSS linear() easing.
import { springAt, settleTime, type SpringCfg } from './ease.ts';

/** Target rect t relative to container rect c. */
export function pillRect(c: DOMRectReadOnly, t: DOMRectReadOnly): { x: number; y: number; w: number; h: number } {
  return { x: t.left - c.left, y: t.top - c.top, w: t.width, h: t.height };
}

/** springAt sampled into a CSS linear() easing that runs for the spring's settle time. */
export function springLinear(cfg: SpringCfg, steps = 40): { easing: string; ms: number } {
  const T = settleTime(cfg);
  const pts = Array.from({ length: steps + 1 }, (_, i) => (i === 0 ? 0 : i === steps ? 1 : +springAt((i / steps) * T, cfg).toFixed(4)));
  return { easing: `linear(${pts.join(', ')})`, ms: Math.round(T * 1000) };
}
