// Smart AI edit's figures and messages: a chart that grows with each figure he says, a figure that went up or down, a notification, and a quoted
// line typed as a message. They show his own words only: a chart starts at zero, one figure has no scale, a card he did not describe stays blank.
// Pure functions of t in a box of w x h from 0, 0 (1080-wide units). The look brings its own card (plate) and lettering (say).
import type { Bar, TypeWord } from './director.ts';
import { box, dot, fit, line, rr, since, type Theme } from './smartdraw.ts';
import { drawIcon } from './icons.ts';
import { mix } from './basebg.ts';
import { clamp01, inOut, lerp, outExpo, popIn } from './ease.ts';
import { layWords, resetTracking, setText } from './text.ts';

type C = CanvasRenderingContext2D;
export type Plate = (x: number, y: number, w: number, h: number, hot?: boolean, seed?: number) => void;
export const figure = (v: number, pre = '', post = '') => `${pre}${v.toLocaleString('en-US', { maximumFractionDigits: Number.isInteger(v) ? 0 : 1 })}${post}`;

/** One column for each figure, tall as its value from zero. Those from before the cut stand already; the newest one grows. */
export function drawBars(g: C, T: Theme, s: { items: Bar[]; pre?: string; post?: string }, w: number, h: number, t: number) {
  const n = s.items.length, top = Math.max(...s.items.map((b) => b.value), 1e-9), grown = (b: Bar, i: number) => (i < n - 1 ? 1 : outExpo(since(t, b.at - 0.05, 0.8))), shows = (b: Bar, p: number) => figure(Number.isInteger(b.value) ? Math.round(b.value * p) : b.value * p, s.pre, s.post).replace(/ /g, '\u00a0');
  const live = Math.max(0, grown(s.items[n - 1], n - 1) > 0 ? n - 1 : n - 2); // the newest figure he has said; the next one shows its name only
  if (w > h * 1.25) { // low and wide, above or below him: lying bars, so the names have room
    const slots = Math.max(n, s.items[0]?.of ?? n), rh = Math.min(230, h / slots), y0 = (h - rh * slots) / 2, lw = w * (s.pre || s.post ? 0.25 : 0.36), nw = w * (s.pre || s.post ? 0.4 : 0.16), room = w - lw - nw - 40;
    s.items.forEach((b, i) => { const p = grown(b, i), hot = i === live, y = y0 + i * rh, bh = rh * 0.62, bw = Math.max(12, room * (b.value / top) * p), c = hot ? T.accent : mix(T.accent, T.bg, 0.5), gr = g.createLinearGradient(lw, 0, lw + bw, 0); gr.addColorStop(0, mix(c, '#000000', 0.3)); gr.addColorStop(1, hot ? mix(c, '#ffffff', 0.18) : c);
      fit(g, T, b.text, 0, y + rh / 2, lw - 24, rh * 0.86, 62, i >= live ? T.ink : T.soft, { left: true }); box(g, lw, y + (rh - bh) / 2, room, bh, 14, T.line); if (p <= 0) return;
      g.save(); if (hot) { g.shadowColor = c; g.shadowBlur = 30 + 8 * Math.sin(t * 2.4); } g.fillStyle = gr; rr(g, lw, y + (rh - bh) / 2, bw, bh, 14); g.fill(); g.restore(); fit(g, T, shows(b, p), w - nw, y + rh / 2, nw, rh * 0.8, 104, hot ? T.ink : T.soft, { left: true }); });
    return;
  }
  const slots = Math.max(n, s.items[0]?.of ?? n), gap = 34, bw = Math.min(300, (w - gap * (slots - 1)) / slots), x0 = (w - slots * bw - (slots - 1) * gap) / 2, lab = Math.min(150, h * 0.24), num = Math.min(120, h * 0.2), room = h - lab - num;
  line(g, [[x0 - 10, h - lab], [x0 + slots * bw + (slots - 1) * gap + 10, h - lab]], 4, T.line);
  s.items.forEach((b, i) => {
    const p = grown(b, i), x = x0 + i * (bw + gap); fit(g, T, b.text, x + bw / 2, h - lab * 0.48, bw + gap * 0.7, lab * 0.8, 58, i >= live ? T.ink : T.soft); if (p <= 0) return;
    const bh = Math.max(10, room * (b.value / top) * p), y = h - lab - bh, c = i === live ? T.accent : mix(T.accent, T.bg, 0.55), gr = g.createLinearGradient(0, y, 0, h - lab);
    gr.addColorStop(0, i === live ? mix(c, '#ffffff', 0.18) : c); gr.addColorStop(1, mix(c, '#000000', 0.3)); g.save(); if (i === live) { g.shadowColor = c; g.shadowBlur = 34 + 8 * Math.sin(t * 2.4); } g.fillStyle = gr; g.beginPath(); g.roundRect(x, y, bw, bh, [16, 16, 0, 0]); g.fill(); g.restore();
    fit(g, T, shows(b, p), x + bw / 2, y - num * 0.52, bw + gap * 0.8, num * 0.92, 108, i === live ? T.ink : T.soft);
  });
}

const DOWN: [number, number][] = [[0, 0.1], [0.16, 0.04], [0.33, 0.3], [0.5, 0.42], [0.67, 0.7], [0.84, 0.78], [1, 1]];
/** The way a figure went, as a line that draws itself. No axis and no numbers: only up or down is known. */
export function drawWay(g: C, up: boolean, color: string, x: number, y: number, w: number, h: number, p: number, t: number, hole: string) {
  if (p <= 0) return; const pts = DOWN.map(([a, b]): [number, number] => [x + a * w, y + (up ? 1 - b : b) * h]), f = inOut(clamp01(p)) * 6, n = Math.min(5, Math.floor(f)), tip: [number, number] = [lerp(pts[n][0], pts[n + 1][0], f - n), lerp(pts[n][1], pts[n + 1][1], f - n)], path = [...pts.slice(0, n + 1), tip];
  g.save(); g.globalAlpha *= 0.16; g.fillStyle = color; g.beginPath(); g.moveTo(x, y + h + 14); path.forEach((q) => g.lineTo(...q)); g.lineTo(tip[0], y + h + 14); g.fill(); g.restore();
  g.save(); g.shadowColor = color; g.shadowBlur = 24; line(g, path, 9, color); g.restore(); pts.slice(0, n + 1).forEach((q) => { dot(g, q[0], q[1], 12, color); dot(g, q[0], q[1], 5.5, hole); }); dot(g, tip[0], tip[1], 15 + 4 * Math.sin(t * 6), color);
}

/** A notification drops in with his words. many: more of them pile up behind, blank, because he did not say what is in them. */
export function drawNotify(g: C, T: Theme, page: Theme, s: { icon: string; text: string; at: number; many?: true }, w: number, h: number, t: number, start: number, plate: Plate) {
  const ch = Math.min(230, h * (s.many ? 0.44 : 0.6)), n = s.many ? Math.min(3, 1 + Math.floor((h - ch) / (ch * 0.42))) : 1, step = ch * 0.42, y0 = (h - ch - (n - 1) * step) / 2, at = Math.min(s.at, start + 0.1) - 0.12;
  for (let i = n - 1; i >= 0; i--) {
    const p = popIn(since(t, at + i * 0.42, 0.55)); if (p <= 0) continue; const k = 1 - i * 0.06, cy = y0 + ch / 2 + i * step + Math.sin(t * 1.3 + i) * 4;
    g.save(); g.translate(w / 2, cy - (1 - p) * (ch + 120)); g.scale(k, k); g.globalAlpha *= clamp01(p * 3) * (i ? 0.75 : 1); plate(-w / 2, -ch / 2, w, ch, i === 0, i + 3);
    const z = ch * 0.5, bx = -w / 2 + ch * 0.26; box(g, bx, -z / 2, z, z, z * 0.26, i ? mix(T.accent, T.card, 0.6) : T.accent); drawIcon(g, s.icon, bx + z * 0.2, -z * 0.3, z * 0.6, T.on, 1, 2.2);
    if (i) { box(g, bx + z + 34, -26, w * 0.36, 20, 10, T.faint); box(g, bx + z + 34, 12, w * 0.5, 16, 8, T.line); } else fit(g, { ...T, upper: page.upper }, s.text, bx + z + 34, 0, w - ch * 0.52 - z - 60, ch * 0.72, 84, T.ink, { left: true });
    g.restore();
  }
  if (!s.many) { const q = outExpo(since(t, at + 0.35, 0.5)); if (q > 0) { g.save(); g.globalAlpha *= 0.5 * (1 - since(t, at + 0.35, 0.9)); g.strokeStyle = page.accent; g.lineWidth = 7; const m = 34 * q; rr(g, -m, y0 - m, w + 2 * m, ch + 2 * m, 40); g.stroke(); g.restore(); } }
}

/** What somebody said, typed into a message as he says it; three dots before the first word. */
export function drawChat(g: C, T: Theme, page: Theme, s: { words: TypeWord[]; me?: true }, w: number, h: number, t: number, start: number) {
  const ws = s.words.map((x) => x.text), first = s.words[0].at, bw0 = w * 0.9, pad = 46, me = !!s.me; let S = Math.min(104, h * 0.24), lay = { words: ws, lines: [[0]], lineW: [0], widths: [0], space: 0 } as ReturnType<typeof layWords>;
  for (; S > 34; S *= 0.93) { setText(g, { font: T.body, weight: 700 }, S); lay = layWords(g, ws, bw0 - 2 * pad); if (Math.max(...lay.lineW) <= bw0 - 2 * pad && lay.lines.length * S * 1.22 <= h * 0.78 - pad) break; }
  const lh = S * 1.22, bw = Math.max(...lay.lineW) + 2 * pad, bh = lay.lines.length * lh + pad * 1.4, e = popIn(since(t, start - 0.15, 0.5)), typing = t < first - 0.1, open = typing ? 0 : outExpo(since(t, first - 0.1, 0.35)), W = lerp(210, bw, open), H = lerp(120, bh, open), x = me ? w - W : 0, y = (h - bh) / 2 + (bh - H);
  const fill = me ? page.accent : mix(T.card, T.ink, 0.14), ink = me ? page.on : T.ink; if (e <= 0) return;
  g.save(); g.translate(me ? w : 0, (h + bh) / 2); g.scale(e, e); g.translate(me ? -w : 0, -(h + bh) / 2); g.globalAlpha *= clamp01(e * 3); g.save(); g.shadowColor = 'rgba(0,0,0,0.4)'; g.shadowBlur = 40; g.shadowOffsetY = 16; g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, W, H, me ? [52, 52, 12, 52] : [52, 52, 52, 12]); g.fill(); g.restore();
  if (typing) for (let i = 0; i < 3; i++) dot(g, x + 60 + i * 45, y + H / 2 - 9 * Math.max(0, Math.sin(t * 7 - i * 0.8)), 13, ink);
  else { g.beginPath(); g.rect(x, y, W, H); g.clip(); setText(g, { font: T.body, weight: 700 }, S); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = ink; const y0 = y + pad * 0.7 + S * 0.86;
    lay.lines.forEach((l, i) => { let xx = x + pad; l.forEach((k) => { const p = outExpo(since(t, s.words[k].at - 0.08, 0.25)); if (p > 0) { g.save(); g.globalAlpha *= clamp01(p * 2); g.fillText(ws[k], xx, y0 + i * lh + (1 - p) * 14); g.restore(); } xx += lay.widths[k] + lay.space; }); }); resetTracking(g); }
  g.restore();
}
