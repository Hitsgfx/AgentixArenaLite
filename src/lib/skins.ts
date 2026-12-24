// The drawing side of a recipe (recipes.ts): the set behind the speaker, where he and the graphic go, and Smart AI edit's graphics as the finished
// videos show them: spoken words landing one by one, glass cards, torn paper. Pure functions of t. Sizes are for a 1080-wide upright frame.
import type { Cue, Graphic, MockId, TypeWord } from './director.ts';
import type { Pack } from './packs';
import type { Skin } from './recipes.ts';
import { box, dot, drawGraphic, fit, line, mock, rr, since, themeOf, tick, type Theme } from './smartdraw.ts';
import { drawIcon, isObject } from './icons.ts';
import { slotsFor } from './drawn.ts';
import { mix } from './basebg.ts';
import { FILL, wordWeight } from './keyword.ts';
import { drawBars, drawChat, drawNotify, drawWay, type Plate } from './talk.ts';
import { clamp01, inOut, lerp, outExpo, popIn } from './ease.ts';
import { resetTracking, setText } from './text.ts';

type C = CanvasRenderingContext2D;
export type Rect = { x: number; y: number; w: number; h: number };
const RED = '#E0402F', SHEET = '#E6E4DB', SHEET_INK = '#151515';
const rgba = (hex: string, a: number) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

// ---------- where things go ----------
export interface Stage { /** Where he stands; none = the graphic has the page. */ win?: Rect; /** The graphic's room. */ box: Rect; capX: number; capY: number }
export function stageOf(skin: Skin, W: number, H: number, shows: 'both' | 'page' | 'face'): Stage {
  const wide = W > H, r = (x: number, y: number, w: number, h: number): Rect => ({ x: x * W, y: y * H, w: w * W, h: h * H });
  if (shows === 'page') return { box: wide ? r(0.12, 0.08, 0.76, 0.7) : r(0.06, 0.15, 0.88, 0.58), capX: 0.5, capY: wide ? 0.88 : 0.79 };
  if (wide) return { win: r(0.48, 0, 0.52, 1), box: r(0.05, 0.14, 0.43, 0.62), capX: 0.74, capY: 0.88 };
  if (skin === 'glass') return { win: r(0, 0, 1, 0.62), box: r(0.045, 0.475, 0.91, 0.28), capX: 0.5, capY: shows === 'face' ? 0.7 : 0.8 };
  if (skin === 'ring') return shows === 'face' ? { win: r(0, 0.12, 1, 0.88), box: r(0, 0, 1, 0), capX: 0.5, capY: 0.79 } : { win: r(0, 0.37, 1, 0.63), box: r(0.06, 0.05, 0.88, 0.32), capX: 0.5, capY: 0.8 };
  return shows === 'face' ? { win: r(0, 0, 1, 1), box: r(0, 0, 1, 0), capX: 0.5, capY: 0.79 } : { win: r(0, 0.4, 1, 0.6), box: r(0.06, 0.06, 0.88, 0.33), capX: 0.5, capY: 0.785 };
}
/** The selection frame he sits in; his head comes out over its top edge. */
export const frameOf = (W: number, H: number): Rect => (W > H ? { x: 0.54 * W, y: 0.2 * H, w: 0.41 * W, h: 0.83 * H } : { x: 0.075 * W, y: 0.54 * H, w: 0.85 * W, h: 0.5 * H });

// ---------- the set ----------
/** A beam of light: a long soft bar at an angle, swaying a little. */
function beam(g: C, x: number, y: number, len: number, w: number, rot: number, color: string, a: number) {
  g.save(); g.translate(x, y); g.rotate(rot); const gr = g.createLinearGradient(-w / 2, 0, w / 2, 0);
  gr.addColorStop(0, rgba(color, 0)); gr.addColorStop(0.42, rgba(color, a * 0.55)); gr.addColorStop(0.5, rgba(mix(color, '#ffffff', 0.25), a)); gr.addColorStop(0.58, rgba(color, a * 0.55)); gr.addColorStop(1, rgba(color, 0));
  g.fillStyle = gr; g.fillRect(-w / 2, -len / 2, w, len); g.restore();
}
const glow = (g: C, x: number, y: number, r: number, color: string, a: number, W: number, H: number) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgba(color, a)); gr.addColorStop(1, rgba(color, 0)); g.fillStyle = gr; g.fillRect(0, 0, W, H); };
/** The dark studio of the glass and ring recipes. */
export function skinBack(g: C, W: number, H: number, T: Theme, skin: Skin, t: number, turn = 0) {
  const side = turn % 4 < 2 ? 1 : -1; // the light changes side every other shot
  g.fillStyle = T.bg; g.fillRect(0, 0, W, H);
  const s = Math.sin(t * 0.35), m = Math.max(W, H);
  if (skin === 'glass') { glow(g, W * 0.1, H * 0.62, m * 0.42, T.accent, 0.2 + 0.03 * s, W, H); glow(g, W * 1.05, H * 0.95, m * 0.4, T.accent, 0.24, W, H); beam(g, W * (0.9 + 0.02 * s), H * 0.82, m * 0.62, m * 0.05, -0.42, T.accent, 0.55); beam(g, W * (0.06 - 0.02 * s), H * 0.2, m * 0.7, m * 0.03, 0.42, T.accent, 0.22); }
  else { beam(g, W * (0.5 + side * (0.12 + 0.04 * s)), H * 0.3, m * 1.4, m * 0.13, side * (0.46 + 0.03 * s), T.accent, 0.62); glow(g, W * 0.5, H * 0.98, m * 0.3, T.accent, 0.2, W, H); }
}
/** Behind him in the ring recipe: a disc, a panel, or only the light, in turn. */
export function ringShape(g: C, r: Rect, T: Theme, n: number, lt: number) {
  if (n % 3 === 2) return;
  const p = outExpo(clamp01(lt / 0.55)), k = r.w / 1080, cx = r.x + r.w / 2, w = Math.min(r.w, r.h * 0.95);
  if (n % 3 === 1) { const h = r.h * 0.93 * p, x = cx - w * 0.42, y = r.y + r.h - h; const gr = g.createLinearGradient(0, y, 0, r.y + r.h); gr.addColorStop(0, T.accent); gr.addColorStop(1, mix(T.accent, '#000000', 0.45)); g.save(); g.globalAlpha *= p; g.fillStyle = gr; rr(g, x, y, w * 0.84, h + 60 * k, 26 * k); g.fill(); g.strokeStyle = rgba('#ffffff', 0.18); g.lineWidth = 3 * k; g.stroke(); g.restore(); return; }
  const R = w * 0.37 * (0.75 + 0.25 * p), cy = r.y + r.h * 0.37, gr = g.createRadialGradient(cx, cy, 0, cx, cy, R); gr.addColorStop(0, mix(T.accent, '#000000', 0.6)); gr.addColorStop(1, mix(T.accent, '#000000', 0.18));
  g.save(); g.globalAlpha *= p; g.shadowColor = rgba(T.accent, 0.8); g.shadowBlur = 60 * k; g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill(); g.shadowColor = 'transparent';
  g.strokeStyle = mix(T.accent, '#ffffff', 0.12); g.lineWidth = 5 * k; g.beginPath(); g.arc(cx, cy, R, -1.57, -1.57 + 6.29 * outExpo(clamp01((lt - 0.05) / 0.9))); g.stroke(); g.restore();
}
/** A selection frame with its eight handles. */
export function selection(g: C, r: Rect, T: Theme, lt: number, k: number) {
  const p = outExpo(clamp01(lt / 0.45)), h = 15 * k; if (p <= 0) return;
  g.save(); g.globalAlpha *= p; g.strokeStyle = T.accent; g.lineWidth = 3 * k; g.strokeRect(r.x, r.y, r.w, r.h);
  for (const x of [0, 0.5, 1]) for (const y of [0, 0.5, 1]) if (x !== 0.5 || y !== 0.5) box(g, r.x + r.w * x - h / 2, r.y + r.h * y - h / 2, h, h, 2 * k, '#FFFFFF');
  g.restore();
}

// ---------- pieces ----------
/** Torn paper; the edge is the same every frame. */
function sheet(g: C, x: number, y: number, w: number, h: number, seed = 1) {
  const j = (i: number) => { const v = Math.sin((i + 1) * 12.9898 * seed) * 43758.5453; return (v - Math.floor(v) - 0.5) * 13; }, step = 26, nx = Math.max(2, Math.round(w / step)), ny = Math.max(2, Math.round(h / step));
  g.save(); g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 40; g.shadowOffsetY = 16; g.fillStyle = SHEET; g.beginPath(); g.moveTo(x, y);
  for (let i = 1; i <= nx; i++) g.lineTo(x + (w * i) / nx, y + (i < nx ? j(i) : 0)); for (let i = 1; i <= ny; i++) g.lineTo(x + w + (i < ny ? j(i + 50) : 0), y + (h * i) / ny);
  for (let i = nx - 1; i >= 0; i--) g.lineTo(x + (w * i) / nx, y + h + (i ? j(i + 100) : 0)); for (let i = ny - 1; i > 0; i--) g.lineTo(x + j(i + 150), y + (h * i) / ny);
  g.closePath(); g.fill(); g.restore();
  g.save(); g.globalAlpha *= 0.05; for (let i = 0; i < 26; i++) line(g, [[x + 14, y + 20 + ((h - 40) * i) / 26 + j(i)], [x + w - 14, y + 20 + ((h - 40) * i) / 26 + j(i + 9)]], 2, '#000000'); g.restore();
}
/** A dark glass card with a light edge and the accent glowing under it. */
function glass(g: C, T: Theme, x: number, y: number, w: number, h: number, hot = false) {
  const r = Math.min(30, h * 0.14);
  g.save(); g.shadowColor = rgba(T.accent, hot ? 0.75 : 0.42); g.shadowBlur = 54; g.shadowOffsetY = 20; const f = g.createLinearGradient(x, y, x + w * 0.5, y + h); f.addColorStop(0, '#2C2D33'); f.addColorStop(0.55, '#17181C'); f.addColorStop(1, '#0C0D0F'); g.fillStyle = f; rr(g, x, y, w, h, r); g.fill(); g.restore();
  g.save(); rr(g, x, y, w, h, r); g.clip(); g.fillStyle = 'rgba(255,255,255,0.05)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w * 0.62, y); g.lineTo(x + w * 0.3, y + h); g.lineTo(x, y + h); g.fill(); g.restore();
  const e = g.createLinearGradient(x, y, x, y + h); e.addColorStop(0, 'rgba(255,255,255,0.4)'); e.addColorStop(0.6, 'rgba(255,255,255,0.1)'); e.addColorStop(1, rgba(T.accent, 0.95)); g.strokeStyle = e; g.lineWidth = 3; rr(g, x, y, w, h, r); g.stroke();
}
const plate = (g: C, T: Theme, skin: Skin, x: number, y: number, w: number, h: number, hot = false, seed = 1) => (skin === 'paper' ? sheet(g, x, y, w, h, seed) : glass(g, T, x, y, w, h, hot));
/** A card swings in round its own middle, then keeps moving a little. */
function swing(g: C, t: number, at: number, cx: number, cy: number, f: () => void) {
  const p = since(t, at, 0.5); if (p <= 0) return; const q = popIn(p), s = Math.sin((t - at) * 1.3 + cx * 0.01);
  g.save(); g.translate(cx, cy + s * 4); g.transform(lerp(0.35, 1, q), (1 - outExpo(p)) * 0.16 + s * 0.006, 0, lerp(0.86, 1, q), 0, 0); g.globalAlpha *= clamp01(p * 4); f(); g.restore();
}
const icon = (g: C, T: Theme, name: string, cx: number, cy: number, z: number, p: number, ink = T.accent) => drawIcon(g, name, cx - z / 2, cy - z / 2, z, ink, p, 2, isObject(name) ? slotsFor(T.card, T.ink, T.accent) : undefined);
const serif = (g: C, size: number) => { setText(g, { font: 'Instrument Serif', weight: 400, italic: true }, size); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; };
const head = (g: C, T: Theme, size: number) => { setText(g, { font: T.display, weight: T.weight, tracking: -8 }, size); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; };

/** The heaviest word of a line, when none is marked. */
export const keyOf = (ws: TypeWord[]): number => { const k = ws.findIndex((w) => w.key); if (k >= 0) return k; let b = -1, top = 0; ws.forEach((w, i) => { const v = tiny(w.text) ? 0 : wordWeight(w.text); if (v >= top && v > 0) { top = v; b = i; } }); return b; };
const bare = (s: string) => s.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']/gu, '');
/** A little word: "the", "with", "they're". */
const tiny = (s: string) => FILL.has(bare(s)) || /^(i|you|we|they|he|she|it|that|there|here|what|who|let)'\w+$/.test(bare(s));
/**
 * The spoken words as type, each landing as it is said. Glass and ring: strong words in the look's headline type, little words small in an italic
 * serif, the key word in the accent colour. Paper: one size, the key word in the accent colour, a cursor after the last word.
 */
export function spoken(g: C, T: Theme, skin: Skin, all: TypeWord[], r: Rect, t: number, o: { left?: boolean; max?: number } = {}) {
  const from = all.reduce((a, w, i) => (w.cut && t >= w.at - 0.08 ? i : a), 0), next = all.findIndex((w, i) => i > from && w.cut), ws = all.slice(from, next < 0 ? undefined : next); // the group being said
  if (!ws.length) return;
  const key = keyOf(ws), mixed = skin !== 'paper', any = ws.some((w) => !tiny(w.text)), little = ws.map((w, i) => mixed && any && i !== key && tiny(w.text) && !/\d/.test(w.text));
  const txt = ws.map((w, i) => (little[i] ? w.text.toLowerCase().replace(/^i$|^i'/, (x) => x.toUpperCase()) : T.upper ? w.text.toUpperCase() : w.text)), put = (i: number, S: number) => (little[i] ? serif(g, S * 0.56) : head(g, T, S));
  let S = o.max ?? 210, lines: { i: number; x: number }[][] = [], ww: number[] = [], lw: number[] = [], hs: number[] = [];
  const flow = (max: number) => { const gap = S * 0.2; lines = [[]]; lw = [0]; txt.forEach((_, i) => { const l = lines.at(-1)!, x = l.length ? lw.at(-1)! + gap : 0; if (l.length && x + ww[i] > max) { lines.push([{ i, x: 0 }]); lw.push(ww[i]); } else { l.push({ i, x }); lw[lw.length - 1] = x + ww[i]; } }); };
  for (; S > 34; S *= 0.94) {
    ww = txt.map((x, i) => { put(i, S); return g.measureText(x).width; }); flow(r.w);
    hs = lines.map((l) => (l.every((q) => little[q.i]) ? S * 0.62 : S * 1.02));
    if (Math.max(...lw) <= r.w && hs.reduce((a, b) => a + b, 0) <= r.h && lines.length <= 4) break;
  }
  // even lines: as narrow as they go without one more, so no word is left alone at the end
  const n0 = lines.length; let fits = r.w; for (let m = r.w * 0.95; n0 > 1 && m > r.w * 0.45; m -= r.w * 0.05) { flow(m); if (lines.length > n0 || Math.max(...lw) > r.w) break; fits = m; } flow(fits); hs = lines.map((l) => (l.every((q) => little[q.i]) ? S * 0.62 : S * 1.02));
  let y = r.y + (r.h - hs.reduce((a, b) => a + b, 0)) / 2, cur: [number, number] | null = null;
  lines.forEach((l, n) => { y += hs[n]; const x0 = o.left ? r.x : r.x + (r.w - lw[n]) / 2, base = y - (hs[n] < S ? S * 0.12 : S * 0.14);
    for (const q of l) { const p = outExpo(since(t, ws[q.i].at - 0.08, 0.32)); if (p <= 0) continue; put(q.i, S); g.save(); g.globalAlpha *= clamp01(p * 2); g.fillStyle = q.i === key ? T.accent : T.ink; if (skin !== 'paper') { g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 16; } g.fillText(txt[q.i], x0 + q.x, base + (1 - p) * S * 0.28); g.restore(); cur = [x0 + q.x + ww[q.i] + S * 0.08, base]; } });
  resetTracking(g);
  if (skin === 'paper' && cur && (t < ws.at(-1)!.at + 0.3 || Math.floor(t * 2.4) % 2)) { g.fillStyle = T.accent; g.fillRect(cur[0], cur[1] - S * 0.78, Math.max(4, S * 0.05), S * 0.86); }
}
/** Words with no times of their own land one after the other. */
const paced = (text: string, at: number, gap = 0.11): TypeWord[] => text.split(/\s+/).filter(Boolean).map((x, i) => ({ text: x, at: at + i * gap }));

// ---------- the graphics ----------
/** One graphic in a box of w x h from 0, 0 (1080-wide units), wide and low above or below him, tall when it has the page. */
export function skinGraphic(g: C, pack: Pack, T0: Theme, skin: Skin, s: Graphic, w: number, h: number, t: number, start: number) {
  const wide = w > h * 1.25, paper = skin === 'paper', on = <X extends { at: number }>(c: X): X => (c.at <= start + 0.25 ? { ...c, at: start - 0.12 } : c); // what is due at the cut is there on its first frame
  const Tp: Theme = paper ? { ...themeOf({ ...pack, bg: SHEET, ink: SHEET_INK, accent: mix(pack.accent, '#000000', 0.28) }), card: '#F4F2EA' } : T0; // on paper
  const left = !wide ? false : skin !== 'glass';
  /** A card with a badge (icon, tick or number) and its words. */
  const chip = (c: Cue, i: number, x: number, y: number, cw: number, ch: number, o: { n?: string; done?: boolean; hot?: boolean } = {}) => swing(g, t, c.at - 0.05, x + cw / 2, y + ch / 2, () => {
    plate(g, T0, skin, -cw / 2, -ch / 2, cw, ch, o.hot, i + 2); const T = Tp, flat = cw > ch * 1.6, z = flat ? ch * 0.52 : Math.min(cw * 0.42, ch * 0.42), bx = flat ? -cw / 2 + ch * 0.5 : 0, by = flat ? 0 : -ch * 0.18, p = outExpo(since(t, c.at + 0.05, 0.5));
    if (o.n) fit(g, { ...T, upper: true }, o.n, bx, by, z * 1.2, z * 1.1, z, T.accent); else if (o.done) { dot(g, bx, by, z * 0.5, T.accent); tick(g, bx, by, z * 0.42, since(t, c.at + 0.1, 0.35), T.on, z * 0.09); }
    else if (c.icon && !c.icon.startsWith('mock:')) icon(g, T, c.icon, bx, by, z * (isObject(c.icon) ? 1.15 : 0.9), p); else fit(g, T, c.text.replace(/^(No|The|A) /, '').charAt(0), bx, by, z, z, z * 0.95, T.accent);
    if (flat) fit(g, T, c.text, -cw / 2 + ch * 0.95, 0, cw - ch * 1.1, ch * 0.78, 92, T.ink, { left: true }); else fit(g, T, c.text, 0, ch * 0.27, cw - 36, ch * 0.34, 64, T.ink);
  });
  const card: Plate = (x, y, cw, ch, hot, seed) => plate(g, T0, skin, x, y, cw, ch, hot, seed);
  switch (s.kind) {
    case 'bars': return drawBars(g, T0, s, w, wide ? h : h * 0.86, t);
    case 'notify': return drawNotify(g, Tp, T0, s, w, h, t, start, card);
    case 'chat': return drawChat(g, Tp, T0, { ...s, words: s.words.map(on) }, w, h, t, start);
    case 'text': {
      const ws = s.words.map(on);
      if (paper && !wide) { swing(g, t, start - 0.2, w / 2, h / 2, () => sheet(g, -w / 2 + 20, -h * 0.4, w - 40, h * 0.8)); return spoken(g, s.tone === 'bad' ? { ...Tp, accent: RED } : Tp, skin, ws, { x: 80, y: h * 0.16, w: w - 160, h: h * 0.68 }, t, { left: true, max: 170 }); }
      return spoken(g, s.tone === 'bad' && paper ? { ...T0, accent: '#FF5A45' } : T0, skin, ws, { x: 0, y: wide ? 0 : h * 0.1, w, h: wide ? h : h * 0.8 }, t, { left, max: wide ? 230 : 250 });
    }
    case 'idea': {
      const ws = paced(s.text, Math.min(s.at, start) - 0.05), z = Math.min(h * (wide ? 0.44 : 0.3), 250), cy = wide ? z * 0.52 : h * 0.26;
      swing(g, t, start - 0.12, w / 2, cy, () => { plate(g, T0, skin, -z * 0.75, -z / 2, z * 1.5, z, true); icon(g, Tp, s.icon, 0, 0, z * 0.66, 0.5 + 0.5 * since(t, start, 0.5)); });
      return spoken(g, T0, skin, ws, { x: 0, y: wide ? z * 1.1 : h * 0.45, w, h: wide ? h - z * 1.1 : h * 0.4 }, t, { max: wide ? 140 : 190 });
    }
    case 'tiles': case 'hub': case 'steps': case 'checks': {
      const all = s.items.map((c, i) => (i ? c : on(c))), n = all.length, hd = ('head' in s && s.head) || '', top = hd ? 92 : 0, live = all.reduce((a, c, i) => (t >= c.at - 0.05 ? i : a), 0);
      if (hd) { g.save(); g.globalAlpha *= outExpo(since(t, start - 0.1, 0.4)); if (paper) fit(g, T0, hd, w / 2, 38, w, 74, 66, T0.ink); else { let z = 72; serif(g, z); const m = g.measureText(hd).width; if (m > w) serif(g, (z *= w / m)); g.fillStyle = T0.ink; g.fillText(hd, (w - g.measureText(hd).width) / 2, 60); } g.restore(); }
      const cols = wide ? (n > 4 ? 3 : n === 4 ? 2 : n) : 1, rows = Math.ceil(n / cols), gap = 26, cw = (w - gap * (cols - 1)) / cols, ch = Math.min(wide ? 330 : 250, (h - top - gap * (rows - 1)) / rows), y0 = top + (h - top - rows * ch - gap * (rows - 1)) / 2;
      all.forEach((c, i) => { const row = Math.floor(i / cols), inRow = row === rows - 1 ? n - row * cols : cols, x0 = (w - inRow * cw - (inRow - 1) * gap) / 2; chip(c, i, x0 + (i % cols) * (cw + gap), y0 + row * (ch + gap), cw, ch, { hot: i === live, ...(s.kind === 'steps' && { n: String(i + 1) }), ...(s.kind === 'checks' && { done: true }) }); });
      return;
    }
    case 'count': {
      const on = s.at - start < 0.35 ? start : s.at - 0.1, p = outExpo(since(t, on + 0.05, Math.max(0.6, s.to - s.at))), dec = Number.isInteger(s.value) ? 0 : 1, num = `${s.pre ?? ''}${lerp(s.from ?? 0, s.value, p).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}${s.post ?? ''}`.replace(/ /g, '\u00a0'), nh = h * (wide ? 0.6 : 0.42), y = wide ? nh * 0.52 : h * 0.34;
      if (paper) { // a stamp on paper
        const q = since(t, on - 0.05, 0.28), ink = s.value === 0 ? RED : Tp.accent, sw = Math.min(w * 0.82, 820); swing(g, t, start - 0.3, w / 2, h / 2, () => sheet(g, -w / 2 + 30, -h / 2, w - 60, h));
        if (q > 0) { g.save(); g.translate(w / 2, y + (wide ? 8 : 0)); const k = lerp(1.5, 1, outExpo(q)); g.scale(k, k); g.rotate(-0.07); g.globalAlpha *= clamp01(q * 3) * 0.92; g.strokeStyle = ink; g.lineWidth = 9; rr(g, -sw / 2, -nh * 0.42, sw, nh * 0.84, 16); g.stroke(); g.lineWidth = 3; rr(g, -sw / 2 + 16, -nh * 0.42 + 16, sw - 32, nh * 0.84 - 32, 8); g.stroke(); fit(g, Tp, num, 0, 0, sw - 90, nh * 0.7, 300, ink); g.restore(); }
        return spoken(g, { ...Tp, accent: Tp.ink }, skin, paced(s.label, start + 0.2), { x: 80, y: wide ? h * 0.68 : h * 0.62, w: w - 160, h: h * (wide ? 0.24 : 0.24) }, t, { max: 96 });
      }
      if (s.way) { // which way it went, under the figure
        const c = T0.accent, nw = wide ? w * 0.5 : w, fh = wide ? h * 0.62 : h * 0.3; fit(g, T0, num, nw / 2, wide ? h * 0.36 : fh * 0.55, nw, fh, 320, c);
        spoken(g, { ...T0, accent: T0.ink }, skin, paced(s.label, start + 0.05), { x: 0, y: wide ? h * 0.66 : fh, w: nw, h: wide ? h * 0.3 : h * 0.16 }, t, { max: wide ? 96 : 130 });
        return drawWay(g, s.way === 'up', c, wide ? w * 0.55 : w * 0.06, wide ? h * 0.12 : h * 0.54, wide ? w * 0.41 : w * 0.88, wide ? h * 0.7 : h * 0.36, since(t, on, 1.2), t, T0.bg);
      }
      const k = popIn(since(t, on - 0.1, 0.5)); g.save(); g.globalAlpha *= clamp01(k * 3); g.translate(w / 2, y); g.scale(0.7 + 0.3 * k, 0.7 + 0.3 * k); g.shadowColor = rgba(T0.accent, 0.55); g.shadowBlur = 50 + 14 * Math.sin(t * 2.2); fit(g, T0, num, 0, 0, w, nh, 420, T0.accent); g.restore();
      const bar = outExpo(since(t, s.at, Math.max(0.8, s.to - s.at + 0.6))), bw = w * 0.5, by = y + nh * 0.56; box(g, (w - bw) / 2, by, bw, 8, 4, rgba('#ffffff', 0.14)); box(g, (w - bw) / 2, by, bw * bar, 8, 4, T0.accent); if (s.of) fit(g, T0, `out of ${s.of}`, w / 2, by + 44, w, 44, 40, T0.soft, { body: true });
      return spoken(g, { ...T0, accent: T0.ink }, skin, paced(s.label, Math.min(s.at, start) + 0.12), { x: 0, y: by + (s.of ? 76 : 30), w, h: wide ? h - by - 30 : h * 0.24 }, t, { max: wide ? 116 : 150 });
    }
    case 'flow': case 'versus': {
      const a = on(s.a), b = s.b, m = s.kind === 'flow' && b?.icon?.startsWith('mock:') ? (b.icon.slice(5) as MockId) : null;
      if (!b) { // one thing, turned down
        const ws = paced(a.text, start - 0.05), at = s.kind === 'versus' && s.strike != null ? s.strike : start + 0.8, q = inOut(since(t, at, 0.3)), r = { x: w * 0.04, y: h * (wide ? 0.08 : 0.25), w: w * 0.92, h: h * (wide ? 0.84 : 0.5) };
        if (paper) swing(g, t, start - 0.2, w / 2, h / 2, () => sheet(g, -w / 2 + 20, -r.h * 0.62, w - 40, r.h * 1.24)); spoken(g, paper ? { ...Tp, accent: Tp.ink } : { ...T0, accent: T0.ink }, skin, ws, r, t, { max: 230 });
        if (q > 0) { const y = r.y + r.h * 0.54; line(g, [[r.x, y + 22], [lerp(r.x, r.x + r.w, q), lerp(y + 22, y - 22, q)]], 24, paper ? RED : T0.accent); } return;
      }
      const side = wide, gap = 120, cw = side ? (w - gap) / 2 : w, ch = side ? Math.min(h, 380) : (h - gap) / 2, y0 = side ? (h - ch) / 2 : 0, p = outExpo(since(t, b.at - 0.3, 0.45));
      chip(a, 0, 0, y0, cw, ch, { hot: t < b.at }); const mx = side ? w / 2 : w / 2, my = side ? h / 2 : h / 2;
      if (s.kind === 'flow') { if (p > 0) { const L = 38 * p; line(g, side ? [[mx - L, my], [mx + L, my]] : [[mx, my - L], [mx, my + L]], 13, T0.accent); if (p > 0.5) line(g, side ? [[mx + 14, my - 26], [mx + 40, my], [mx + 14, my + 26]] : [[mx - 26, my + 14], [mx, my + 40], [mx + 26, my + 14]], 13, T0.accent); } }
      else swing(g, t, b.at - 0.1, mx, my, () => { dot(g, 0, 0, 48, T0.accent); fit(g, T0, 'VS', 0, 0, 66, 60, 44, T0.on); });
      const x = side ? cw + gap : 0, y = side ? y0 : ch + gap;
      if (m) swing(g, t, b.at - 0.05, x + cw / 2, y + ch / 2, () => { plate(g, T0, skin, -cw / 2, -ch / 2, cw, ch, true, 5); const z = Math.min((cw * 0.8) / 640, (ch * 0.62) / 520); g.save(); g.translate(0, -ch * 0.12); g.scale(z, z); mock(g, Tp, m, 640, 520, since(t, b.at, 1.3), t); g.restore(); fit(g, Tp, b.text, 0, ch * 0.36, cw - 40, ch * 0.2, 60, Tp.ink); }); else chip(b, 1, x, y, cw, ch, { hot: true });
      return;
    }
    case 'mock': {
      const mh = h * (wide ? 0.66 : 0.6), z = Math.min((w * 0.9) / 760, mh / 620); g.save(); g.translate(w / 2, mh * 0.5 + Math.sin(t * 1.2) * 5); const q = popIn(since(t, start - 0.12, 0.5)); g.scale(z * (0.75 + 0.25 * q), z * (0.75 + 0.25 * q)); mock(g, T0, s.what, 760, 620, 0.3 + 0.7 * since(t, start, 1.6), t); g.restore();
      return spoken(g, T0, skin, paced(s.text, Math.min(s.at, start) + 0.1), { x: 0, y: mh + (wide ? 14 : 40), w, h: h - mh - (wide ? 14 : 40) }, t, { max: wide ? 104 : 170 });
    }
    case 'trend': {
      const th = h * 0.36, ch = h - th - 20, p = inOut(since(t, Math.min(s.at, start + 0.2), 1.3)), c = s.up ? T0.accent : RED, pts = [0.9, 0.72, 0.78, 0.5, 0.56, 0.24, 0.06].map((v, i): [number, number] => [w * 0.06 + (w * 0.88 * i) / 6, th + 20 + (s.up ? v : 1 - v) * ch * 0.92]);
      spoken(g, T0, skin, paced(s.text, Math.min(s.at, start)), { x: 0, y: 0, w, h: th }, t, { left, max: 150 });
      const f = p * 6, n = Math.min(5, Math.floor(f)), tip: [number, number] = [lerp(pts[n][0], pts[n + 1][0], f - n), lerp(pts[n][1], pts[n + 1][1], f - n)]; g.save(); g.shadowColor = rgba(c, 0.8); g.shadowBlur = 26; line(g, [...pts.slice(0, n + 1), tip], 9, c); g.restore(); pts.slice(0, n + 1).forEach((q) => { dot(g, q[0], q[1], 13, c); dot(g, q[0], q[1], 6, T0.bg); }); dot(g, tip[0], tip[1], 15 + 4 * Math.sin(t * 6), c); return;
    }
    default: { const z = Math.min(w / 1000, h / 1200); g.save(); g.translate(w / 2, h / 2); g.scale(z, z); g.translate(-540, -838); drawGraphic(g, T0, s, t, start, !wide); g.restore(); }
  }
}
