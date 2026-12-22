// Draws our own objects straight onto the canvas: each SVG (only rect, circle, ellipse, path and g, with fill, stroke, opacity and
// rotate / translate) is read once into shapes and drawn with the look's colours. Nothing to load, so it is there on the first frame and in export.
import { DRAWN } from './drawn.data.ts';
import { mix } from './basebg.ts';
import { lum } from './text.ts';

/** The five colour slots every drawing uses. */
export interface Slots { accent: string; shade: string; ink: string; surface: string; surface2: string }
/** The five slots in one look's colours: the accent and its shade, then two page tones and a dark for small details (light and dark looks differ). */
export function slotsFor(bg: string, ink: string, accent: string): Slots {
  const light = lum(bg) > lum(ink);
  return { accent, shade: mix(accent, '#000000', 0.26), ink: light ? ink : mix(bg, '#000000', 0.45), surface: light ? mix(bg, '#ffffff', 0.85) : mix(bg, ink, 0.72), surface2: light ? mix(bg, ink, 0.16) : mix(bg, ink, 0.42) };
}
const SLOT: Record<string, keyof Slots> = { '#FF0A01': 'accent', '#B30A01': 'shade', '#0A0A01': 'ink', '#FAFAF1': 'surface', '#8A8A81': 'surface2' };
type Shape = { tag: string; a: Record<string, string>; kids: Shape[] };

function parse(svg: string): Shape[] {
  const root: Shape = { tag: 'root', a: {}, kids: [] }, stack = [root];
  for (const m of svg.matchAll(/<(\/?)([a-z]+)([^>]*?)(\/?)>/g)) {
    const [, close, tag, attrs, self] = m;
    if (tag === 'svg') continue;
    if (close) { stack.pop(); continue; }
    const a: Record<string, string> = {}; for (const x of attrs.matchAll(/([a-z-]+)="([^"]*)"/g)) a[x[1]] = x[2];
    const s: Shape = { tag, a, kids: [] }; stack.at(-1)!.kids.push(s); if (!self && tag === 'g') stack.push(s);
  }
  return root.kids;
}
const cache = new Map<string, Shape[]>();
export const hasDrawn = (name: string) => name in DRAWN;
export const DRAWN_NAMES = Object.keys(DRAWN);

function transform(ctx: CanvasRenderingContext2D, t?: string) {
  if (!t) return;
  for (const m of t.matchAll(/(rotate|translate)\(([^)]*)\)/g)) {
    const n = m[2].split(/[ ,]+/).map(Number);
    if (m[1] === 'translate') ctx.translate(n[0], n[1] ?? 0);
    else if (n.length >= 3) { ctx.translate(n[1], n[2]); ctx.rotate((n[0] * Math.PI) / 180); ctx.translate(-n[1], -n[2]); } else ctx.rotate((n[0] * Math.PI) / 180);
  }
}
function paint(ctx: CanvasRenderingContext2D, s: Shape, slots: Slots, inherit: Record<string, string>) {
  const a = { ...inherit, ...s.a }, col = (c?: string) => (c && c !== 'none' ? (SLOT[c.toUpperCase()] ? slots[SLOT[c.toUpperCase()]] : c) : null);
  ctx.save(); transform(ctx, s.a.transform); if (s.a.opacity) ctx.globalAlpha *= +s.a.opacity;
  if (s.tag === 'g') { for (const k of s.kids) paint(ctx, k, slots, { ...inherit, ...Object.fromEntries(Object.entries(s.a).filter(([k2]) => k2 !== 'transform' && k2 !== 'opacity')) }); ctx.restore(); return; }
  const p = new Path2D(), n = (k: string) => +(a[k] ?? 0);
  if (s.tag === 'rect') p.roundRect(n('x'), n('y'), n('width'), n('height'), Math.min(n('rx'), n('width') / 2, n('height') / 2));
  else if (s.tag === 'circle') p.ellipse(n('cx'), n('cy'), n('r'), n('r'), 0, 0, Math.PI * 2);
  else if (s.tag === 'ellipse') p.ellipse(n('cx'), n('cy'), n('rx'), n('ry'), 0, 0, Math.PI * 2);
  else if (s.tag === 'path') p.addPath(new Path2D(a.d));
  const f = col(a.fill ?? '#000000'), st = col(a.stroke);
  if (f) { ctx.fillStyle = f; ctx.fill(p); }
  if (st) { ctx.strokeStyle = st; ctx.lineWidth = n('stroke-width') || 1; ctx.lineCap = (a['stroke-linecap'] as CanvasLineCap) ?? 'butt'; ctx.lineJoin = (a['stroke-linejoin'] as CanvasLineJoin) ?? 'miter'; ctx.stroke(p); }
  ctx.restore();
}
/** Draws one of our objects in the box (x, y, size), in the look's colours. */
export function drawDrawn(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, slots: Slots) {
  let shapes = cache.get(name); if (!shapes) { shapes = parse(DRAWN[name] ?? ''); cache.set(name, shapes); }
  ctx.save(); ctx.translate(x, y); ctx.scale(size / 256, size / 256);
  for (const s of shapes) paint(ctx, s, slots, {});
  ctx.restore();
}
export const parsedForTest = (name: string) => parse(DRAWN[name] ?? '');
