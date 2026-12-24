// Draws Smart AI edit's graphics (smart.ts): search bars, browsers, counters, lists, steps, ticks, A-into-B, crossings-out and simple drawings of
// the things a script names. All made from the words, in the template's own colours and fonts. Pure functions of t, laid out on 1080 x 1920;
// the graphic keeps to y 230..1440, above the captions.
import type { Cue, Graphic, MockId } from './director.ts';
import type { Pack } from './packs';
import { contrast, mix } from './basebg.ts';
import { clamp01, inOut, lerp, outExpo, popIn } from './ease.ts';
import { drawIcon, isObject } from './icons.ts';
import { slotsFor } from './drawn.ts';
import { drawBars, drawChat, drawNotify, drawWay } from './talk.ts';
import { layWords, lineText, resetTracking, setText } from './text.ts';

type C = CanvasRenderingContext2D;
export interface Theme { bg: string; ink: string; accent: string; on: string; card: string; line: string; soft: string; faint: string; display: string; weight: number; upper: boolean; body: string; obj?: import('./packs').ObjLook }
export function themeOf(p: Pack): Theme {
  const accent = contrast(p.accent, p.bg) >= 1.6 ? p.accent : p.ink, darkInk = contrast(p.ink, '#ffffff') > contrast(p.ink, '#000000');
  return { bg: p.bg, ink: p.ink, accent, on: contrast(accent, '#111111') > contrast(accent, '#ffffff') ? '#111111' : '#ffffff', // a card always moves away from the ink, so its words stay readable on a mid-tone colour too
    card: darkInk ? mix(p.bg, '#ffffff', 0.72) : contrast(p.bg, '#000000') > 2.2 ? mix(p.bg, '#000000', 0.32) : mix(p.bg, p.ink, 0.1),
    line: mix(p.bg, p.ink, 0.18), soft: mix(p.bg, p.ink, 0.66), faint: mix(p.bg, p.ink, 0.3), display: p.display, weight: p.displayWeight, upper: p.displayCase === 'upper', body: p.body, ...(p.objects && { obj: p.objects }) };
}

const CX = 540, CY = 800, RED = '#E8432E';
export const since = (t: number, at: number, d: number) => clamp01((t - at) / d);
export const rr = (g: C, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); };
export const box = (g: C, x: number, y: number, w: number, h: number, r: number, fill: string) => { g.fillStyle = fill; rr(g, x, y, Math.max(0, w), Math.max(0, h), r); g.fill(); };
export const dot = (g: C, x: number, y: number, r: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, Math.max(0, r), 0, 7); g.fill(); };
export const line = (g: C, pts: [number, number][], w: number, c: string) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke(); };
/** Lands with a small overshoot around its own centre. */
function pop(g: C, t: number, at: number, x: number, y: number, f: () => void) {
  const p = since(t, at, 0.5); if (p <= 0) return;
  const s = 0.72 + 0.28 * popIn(p); g.save(); g.translate(x, y); g.scale(s, s); g.globalAlpha *= clamp01(p * 5); f(); g.restore();
}
export function card(g: C, T: Theme, x: number, y: number, w: number, h: number, r = 34, fill = T.card, edge = T.line) {
  g.save(); g.shadowColor = 'rgba(0,0,0,0.22)'; g.shadowBlur = 46; g.shadowOffsetY = 18; box(g, x, y, w, h, r, fill); g.restore();
  g.strokeStyle = edge; g.lineWidth = 3; rr(g, x, y, w, h, r); g.stroke();
}
const big = (g: C, T: Theme, size: number) => { setText(g, { font: T.display, weight: T.weight, tracking: -10 }, size); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; };
const small = (g: C, T: Theme, size: number, weight = 600) => { setText(g, { font: T.body, weight }, size); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; };
/** Words wrapped and shrunk to fit a box, centred on (x, y) or left-aligned from x. Returns the middle of each line, for crossing out. */
export function fit(g: C, T: Theme, text: string, x: number, y: number, w: number, h: number, max: number, color: string, o: { left?: boolean; body?: boolean } = {}) {
  const words = (T.upper && !o.body ? text.toUpperCase() : text).split(/\s+/).filter(Boolean); if (!words.length) return [];
  let size = max, lay = { words, lines: [[0]], lineW: [0] } as ReturnType<typeof layWords>;
  for (; size > 22; size *= 0.92) { if (o.body) small(g, T, size); else big(g, T, size); lay = layWords(g, words, w); if (Math.max(...lay.lineW) <= w && lay.lines.length * size * 1.08 <= h && lay.lines.length <= 3) break; }
  g.fillStyle = color; const lh = size * 1.06, y0 = y - ((lay.lines.length - 1) * lh) / 2 + size * 0.35;
  lay.lines.forEach((ln, i) => g.fillText(lineText(lay, ln), o.left ? x : x - lay.lineW[i] / 2, y0 + i * lh));
  resetTracking(g);
  return lay.lineW.map((lw, i) => ({ x: o.left ? x : x - lw / 2, y: y0 + i * lh - size * 0.32, w: lw }));
}
export const tick = (g: C, x: number, y: number, r: number, p: number, c: string, w: number) => { const a: [number, number] = [x - r * 0.45, y + r * 0.02], b: [number, number] = [x - r * 0.1, y + r * 0.36], d: [number, number] = [x + r * 0.48, y - r * 0.34], q = clamp01(p * 2.4), z = clamp01(p * 1.7 - 0.7); if (p > 0) line(g, [a, [lerp(a[0], b[0], q), lerp(a[1], b[1], q)], ...(z > 0 ? [[lerp(b[0], d[0], z), lerp(b[1], d[1], z)] as [number, number]] : [])], w, c); };
/** One line weight for every icon in these graphics. */
const ICON_W = 2;
/** Our drawn objects in this look's colours, as they sit on a card. */
const tintOf = (T: Theme) => slotsFor(T.card, T.ink, T.accent);
/** One icon or object with its line: big object and small words, object on top or below big words, a huge faded object behind them, or the object in the line. Auto varies it by the line, the same each time. */
function idea(g: C, T: Theme, s: { icon: string; text: string; at: number }, t: number, start: number) {
  // Auto never puts a drawn object behind the words: big and faded, a solid drawing reads as a blob
  const obj = isObject(s.icon), auto = (obj ? ['big', 'top', 'bottom', 'inline'] : ['big', 'top', 'bottom', 'behind', 'inline']) as ('big' | 'top' | 'bottom' | 'behind' | 'inline')[];
  const pick = T.obj?.style && T.obj.style !== 'auto' ? T.obj.style : auto[[...s.text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % auto.length];
  const prog = 0.6 + 0.4 * since(t, start, 0.35), at = Math.min(s.at, start), tint = tintOf(T);
  const medal = (x: number, y: number, r: number) => pop(g, t, start + 0.05, x, y, () => {
    [1, 0.5].forEach((o, i) => { g.save(); g.globalAlpha *= 0.16 * o; dot(g, 0, 0, r * (1.3 + i * 0.3) + 12 * Math.sin(t * 2 - i), T.accent); g.restore(); });
    dot(g, 0, 0, r, obj ? T.card : T.accent); if (obj) { g.strokeStyle = T.accent; g.lineWidth = r * 0.06; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
    const z = r * (obj ? 1.48 : 1.08); drawIcon(g, s.icon, -z / 2, -z / 2, z, T.on, prog, ICON_W, tint);
  });
  const words = (x: number, y: number, w: number, h: number, size: number, left = false) => { const p = since(t, at, 0.45); if (p <= 0) return; g.save(); g.globalAlpha *= clamp01(p * 3); g.translate(0, 50 * (1 - outExpo(p))); fit(g, T, s.text, x, y, w, h, size, T.ink, left ? { left: true } : undefined); g.restore(); };
  if (pick === 'top') { medal(CX, 540, 160); words(CX, 940, 920, 420, 150); }
  else if (pick === 'bottom') { words(CX, 560, 920, 420, 150); medal(CX, 1040, 160); }
  else if (pick === 'behind') { g.save(); g.globalAlpha *= 0.2 * outExpo(since(t, start, 0.5)); const z = 980; drawIcon(g, s.icon, CX - z / 2, CY - z / 2, z, T.faint, 1, ICON_W, tint); g.restore(); words(CX, CY + 20, 920, 560, 170); }
  else if (pick === 'inline') { medal(CX - 300, CY, 120); words(CX - 150, CY, 600, 360, 120, true); }
  else { medal(CX, 660, 230); words(CX, 1180, 920, 250, 112); }
}
/** An icon, or the first letter for a name that has none. */
function badge(g: C, T: Theme, c: Cue, x: number, y: number, r: number, t: number, on = true) {
  if (isObject(c.icon)) { dot(g, x, y, r * 1.08, on ? T.accent : T.line); dot(g, x, y, r * 0.96, T.card); drawIcon(g, c.icon!, x - r * 0.62, y - r * 0.62, r * 1.24, T.ink, outExpo(since(t, c.at - 0.1, 0.35)), ICON_W, tintOf(T)); return; }
  dot(g, x, y, r, on ? T.accent : T.line);
  if (c.icon && !c.icon.startsWith('mock:')) drawIcon(g, c.icon, x - r * 0.56, y - r * 0.56, r * 1.12, on ? T.on : T.ink, outExpo(since(t, c.at + 0.08, 0.6)), ICON_W);
  else fit(g, T, c.text.replace(/^(No|The|A) /, '').charAt(0).toUpperCase(), x, y, r * 1.5, r * 1.5, r * 1.15, on ? T.on : T.ink);
}
/** The words under a drawing: rise out of their line. */
function caption(g: C, T: Theme, text: string, at: number, t: number, y = 1290) {
  const p = since(t, at, 0.45); if (p <= 0 || !text) return;
  g.save(); g.globalAlpha *= clamp01(p * 3); g.translate(0, 50 * (1 - outExpo(p))); fit(g, T, text, CX, y, 920, 250, 112, T.ink); g.restore();
}

// ---------- things, drawn ----------
/** A simple drawing of a thing in a w x h box centred on 0, 0. q: 0..1 how far it has built up; t keeps it alive. */
export function mock(g: C, T: Theme, what: MockId, w: number, h: number, q: number, t: number) {
  const x = -w / 2, y = -h / 2, u = w / 760, step = (i: number, n: number) => outExpo(clamp01(q * (n + 2) / 2.2 - i / 2.2)), sk = (xx: number, yy: number, ww: number, hh = 20 * u, c = T.line) => box(g, xx, yy, ww, hh, hh / 2, c);
  const win = (f: () => void) => { card(g, T, x, y, w, h, 34 * u); g.save(); rr(g, x, y, w, h, 34 * u); g.clip(); f(); g.restore(); };
  const bar = () => { box(g, x, y, w, 70 * u, 0, T.line); [0, 1, 2].forEach((i) => dot(g, x + (40 + i * 34) * u, y + 35 * u, 10 * u, T.soft)); };
  switch (what) {
    case 'mindmap': {
      const pts = [[-0.36, -0.36], [0.36, -0.36], [-0.4, 0.02], [0.4, 0.02], [-0.34, 0.38], [0.34, 0.38]];
      pts.forEach(([a, b], i) => { const p = step(i + 1, 7); if (p <= 0) return; const bx = a * w, by = b * h; g.strokeStyle = i % 2 ? T.accent : T.soft; g.lineWidth = 9 * u; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(bx * 0.4 * p, by * p, bx * p, by * p); g.stroke(); g.save(); g.translate(bx, by); g.scale(p, p); card(g, T, -100 * u, -46 * u, 200 * u, 92 * u, 24 * u); sk(-64 * u, -20 * u, 128 * u, 14 * u, i % 2 ? T.accent : T.soft); sk(-64 * u, 8 * u, 84 * u, 12 * u); g.restore(); });
      const s = step(0, 7); g.save(); g.scale(s, s); dot(g, 0, 0, 104 * u, T.accent); drawIcon(g, 'brain', -56 * u, -56 * u, 112 * u, T.on, q * 2, 2); g.restore(); break;
    }
    case 'notes': ['#FFE066', '#FF9FC2', '#95D9FF', '#B8F0A0', '#FFC58A', '#D9B8FF'].forEach((c, i) => { const p = step(i, 6); if (p <= 0) return; g.save(); g.translate(((i % 3) - 1) * w * 0.33, (i < 3 ? -0.24 : 0.24) * h); g.rotate([-0.06, 0.04, 0.07, 0.05, -0.05, 0.03][i]); const s = 1 + 0.4 * (1 - p); g.scale(s, s); g.globalAlpha *= clamp01(p * 3); g.shadowColor = 'rgba(0,0,0,0.28)'; g.shadowBlur = 26; g.shadowOffsetY = 12; g.fillStyle = c; g.fillRect(-106 * u, -106 * u, 212 * u, 212 * u); g.shadowColor = 'transparent'; [0, 1, 2].forEach((k) => sk(-72 * u, (-46 + k * 42) * u, (k === 2 ? 84 : 144) * u, 14 * u, 'rgba(30,30,30,0.55)')); g.restore(); }); break;
    case 'sheet': win(() => {
      bar(); const cw = w / 4, rh = (h - 70 * u) / 6;
      for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) { const xx = x + c * cw, yy = y + 70 * u + r * rh; if (r === 0) box(g, xx, yy, cw, rh, 0, mix(T.card, T.accent, 0.85)); const p = step(r + c * 0.4, 8); if (p > 0) sk(xx + 24 * u, yy + rh / 2 - 9 * u, (cw - 48 * u) * [0.9, 0.6, 0.75, 0.5][(r + c) % 4] * p, 18 * u, r === 0 ? T.on : c === 3 ? T.accent : T.faint); }
      g.strokeStyle = T.line; g.lineWidth = 3; for (let c = 1; c < 4; c++) { g.beginPath(); g.moveTo(x + c * cw, y + 70 * u); g.lineTo(x + c * cw, y + h); g.stroke(); } for (let r = 1; r < 6; r++) { g.beginPath(); g.moveTo(x, y + 70 * u + r * rh); g.lineTo(x + w, y + 70 * u + r * rh); g.stroke(); }
    }); break;
    case 'doc': { const dw = w * 0.66, dx = -dw / 2; card(g, T, dx, y, dw, h, 22 * u); box(g, dx + 48 * u, y + 54 * u, 96 * u, 96 * u, 48 * u, T.accent); sk(dx + 172 * u, y + 72 * u, 230 * u * step(0, 8), 26 * u, T.ink); sk(dx + 172 * u, y + 118 * u, 150 * u * step(0.5, 8), 18 * u, T.faint); for (let i = 0; i < 8; i++) sk(dx + 48 * u, y + (206 + i * 48) * u, (dw - 96 * u) * [1, 0.92, 0.7, 1, 0.84, 0.96, 0.6, 0.8][i] * step(i, 8), 18 * u, i % 4 === 0 ? T.accent : T.line); break; }
    case 'dash': win(() => {
      bar(); const b = [0.4, 0.62, 0.5, 0.78, 0.68, 0.95]; b.forEach((v, i) => { const bh = v * 230 * u * step(i, 6); box(g, x + (48 + i * 62) * u, y + h - 50 * u - bh, 42 * u, bh, 10 * u, i === 5 ? T.accent : T.faint); });
      const px = x + w - 170 * u, py = y + h - 180 * u; g.lineWidth = 44 * u; g.lineCap = 'butt'; g.strokeStyle = T.line; g.beginPath(); g.arc(px, py, 88 * u, 0, 7); g.stroke(); g.strokeStyle = T.accent; g.beginPath(); g.arc(px, py, 88 * u, -1.57, -1.57 + 4.4 * step(1, 6)); g.stroke();
      [0, 1, 2].forEach((i) => { box(g, x + (48 + i * 226) * u, y + 108 * u, 206 * u, 118 * u, 20 * u, T.line); sk(x + (72 + i * 226) * u, y + 136 * u, 90 * u, 14 * u, T.soft); sk(x + (72 + i * 226) * u, y + 170 * u, 140 * u * step(i, 4), 28 * u, i === 1 ? T.accent : T.ink); });
    }); break;
    case 'calendar': win(() => { box(g, x, y, w, 110 * u, 0, T.accent); sk(x + 48 * u, y + 42 * u, 250 * u, 28 * u, T.on); for (let i = 0; i < 28; i++) { const c = i % 7, r = (i / 7) | 0, xx = x + (54 + c * 96) * u, yy = y + (150 + r * 112) * u, on = [2, 8, 11, 17, 20, 25].indexOf(i); box(g, xx, yy, 78 * u, 88 * u, 16 * u, on >= 0 && step(on, 6) > 0.3 ? mix(T.card, T.accent, 0.75) : T.line); if (on >= 0) tick(g, xx + 39 * u, yy + 44 * u, 26 * u, step(on, 6), T.on, 8 * u); } }); break;
    case 'image': win(() => { const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, mix(T.accent, '#ffffff', 0.55)); gr.addColorStop(1, mix(T.accent, '#ffffff', 0.15)); g.fillStyle = gr; g.fillRect(x, y, w, h); dot(g, x + w * 0.74, y + h * (0.6 - 0.32 * outExpo(q)), 62 * u, '#fff'); const hill = (a: number, pk: number, c: string, d: number) => { g.fillStyle = c; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + h * 0.8); g.lineTo(x + w * a, y + h * (pk + 0.35 * (1 - step(d, 3)))); g.lineTo(x + w, y + h * 0.86); g.lineTo(x + w, y + h); g.fill(); }; hill(0.62, 0.42, mix(T.accent, '#101820', 0.35), 0); hill(0.28, 0.5, mix(T.accent, '#101820', 0.62), 0.6); g.fillStyle = `rgba(255,255,255,${0.75 * (1 - clamp01(q * 1.4))})`; g.fillRect(x, y, w, h); }); break;
    case 'video': win(() => { const gr = g.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, mix(T.accent, '#0c0c10', 0.5)); gr.addColorStop(1, '#0c0c10'); g.fillStyle = gr; g.fillRect(x, y, w, h); const s = 1 + 0.05 * Math.sin(t * 4); dot(g, 0, -20 * u, 96 * u * s, T.accent); g.fillStyle = T.on; g.beginPath(); g.moveTo(-28 * u, -70 * u); g.lineTo(58 * u, -20 * u); g.lineTo(-28 * u, 30 * u); g.fill(); sk(x + 50 * u, y + h - 76 * u, w - 100 * u, 14 * u, 'rgba(255,255,255,0.25)'); sk(x + 50 * u, y + h - 76 * u, (w - 100 * u) * clamp01(0.08 + q * 0.7), 14 * u, T.accent); dot(g, x + 50 * u + (w - 100 * u) * clamp01(0.08 + q * 0.7), y + h - 69 * u, 18 * u, '#fff'); }); break;
    case 'audio': win(() => { for (let i = 0; i < 25; i++) { const v = (0.25 + 0.75 * Math.abs(Math.sin(i * 0.9) * Math.cos(i * 0.37 + 1))) * (0.72 + 0.28 * Math.sin(t * 7 + i * 1.3)), bh = h * 0.56 * v * step(i / 5, 6); box(g, x + (52 + i * 26.6) * u, -bh / 2 - 30 * u, 15 * u, bh, 8 * u, i < 25 * q ? T.accent : T.faint); } sk(x + 52 * u, y + h - 80 * u, 220 * u, 18 * u, T.ink); sk(x + w - 152 * u, y + h - 80 * u, 100 * u, 18 * u, T.faint); }); break;
    case 'code': win(() => { box(g, x, y, w, h, 0, '#12141A'); box(g, x, y, w, 70 * u, 0, '#1E212A'); ['#FF5F57', '#FEBC2E', '#28C840'].forEach((c, i) => dot(g, x + (40 + i * 34) * u, y + 35 * u, 10 * u, c)); const rows = [[0, 120, 200], [1, 90, 260, 110], [1, 220, 90], [2, 150, 180], [2, 90, 120, 140], [1, 60], [0, 180, 90], [1, 240, 120]]; rows.forEach((r, i) => { let xx = x + (44 + r[0] * 46) * u; const p = step(i, 8); r.slice(1).forEach((v, k) => { sk(xx, y + (112 + i * 58) * u, v * u * p, 22 * u, [T.accent, '#E6E8EE', '#7DD3A8', '#8AB4FF'][(i + k) % 4]); xx += (v + 20) * u; }); }); if (Math.floor(t * 2.5) % 2) g.fillStyle = '#fff', g.fillRect(x + 460 * u, y + (112 + 7 * 58 - 6) * u, 6 * u, 36 * u); }); break;
    case 'chat': win(() => { bar(); [[0, 360, 84], [1, 420, 84], [0, 480, 130], [1, 260, 84]].forEach(([me, bw, bh], i) => { const p = step(i, 4), yy = y + [104, 212, 320, 474][i] * u; if (p <= 0) return; g.save(); g.globalAlpha *= p; g.translate(0, 40 * (1 - p)); const xx = me ? x + w - (bw + 44) * u : x + 44 * u; box(g, xx, yy, bw * u, bh * u, 34 * u, me ? T.accent : T.line); for (let k = 0; k * 46 + 34 < bh; k++) sk(xx + 32 * u, yy + (34 + k * 44) * u, (bw - 64) * (k ? 0.6 : 1) * u, 16 * u, me ? T.on : T.soft); g.restore(); }); }); break;
    case 'mail': { card(g, T, x + 40 * u, y + 70 * u, w - 80 * u, h - 140 * u, 30 * u); const l = x + 40 * u, r = -l, tp = y + 70 * u, p = outExpo(q); line(g, [[l + 20 * u, tp + 20 * u], [0, tp + (60 + 190 * p) * u], [r - 20 * u, tp + 20 * u]], 12 * u, T.accent); sk(l + 60 * u, -tp - 110 * u, 260 * u * step(1, 3), 20 * u, T.faint); sk(l + 60 * u, -tp - 66 * u, 170 * u * step(2, 3), 20 * u, T.line); const s = step(2, 4); g.save(); g.translate(r, tp); g.scale(s, s); dot(g, 0, 0, 54 * u, RED); fit(g, T, '1', 0, 0, 60 * u, 60 * u, 60 * u, '#fff'); g.restore(); break; }
    case 'web': win(() => { bar(); box(g, x + 190 * u, y + 16 * u, w - 240 * u, 38 * u, 19 * u, T.card); box(g, x + 44 * u, y + 110 * u, w - 88 * u, 220 * u, 24 * u, mix(T.card, T.accent, 0.28)); sk(x + 84 * u, y + 158 * u, 320 * u * step(0, 5), 34 * u, T.ink); sk(x + 84 * u, y + 212 * u, 220 * u * step(0.6, 5), 20 * u, T.soft); box(g, x + 84 * u, y + 256 * u, 170 * u * step(1, 5), 48 * u, 24 * u, T.accent); [0, 1, 2].forEach((i) => { const p = step(i + 1.5, 5); g.save(); g.globalAlpha *= p; box(g, x + (44 + i * 228) * u, y + (366 + 40 * (1 - p)) * u, 208 * u, 190 * u, 22 * u, T.line); sk(x + (68 + i * 228) * u, y + (500 + 40 * (1 - p)) * u, 120 * u, 16 * u, T.soft); g.restore(); }); }); break;
    case 'room': { const p = outExpo(q), W2 = w * 0.44, H2 = h * 0.22, up = h * 0.46 * p, o = h * 0.14; const poly = (pts: [number, number][], c: string) => { g.fillStyle = c; g.beginPath(); pts.forEach((v, i) => (i ? g.lineTo(...v) : g.moveTo(...v))); g.closePath(); g.fill(); };
      poly([[-W2, o], [0, o - H2], [W2, o], [0, o + H2]], T.line); poly([[-W2, o], [0, o - H2], [0, o - H2 - up], [-W2, o - up]], mix(T.card, T.accent, 0.55)); poly([[0, o - H2], [W2, o], [W2, o - up], [0, o - H2 - up]], mix(T.card, T.accent, 0.3));
      const s = step(1, 4); if (s > 0) { poly([[W2 * 0.35, o - H2 * 0.65 - up * 0.35], [W2 * 0.7, o - H2 * 0.3 - up * 0.35], [W2 * 0.7, o - H2 * 0.3 - up * 0.75 * s], [W2 * 0.35, o - H2 * 0.65 - up * 0.75 * s]], mix(T.card, '#ffffff', 0.7)); } const z = step(2, 4) * 70 * u; const sx = -W2 * 0.3, sy = o + H2 * 0.05; poly([[sx - 150 * u, sy], [sx, sy - 75 * u], [sx + 130 * u, sy - 10 * u], [sx - 20 * u, sy + 65 * u]], T.accent); poly([[sx - 150 * u, sy - z], [sx, sy - 75 * u - z], [sx + 130 * u, sy - 10 * u - z], [sx - 20 * u, sy + 65 * u - z]], mix(T.accent, '#ffffff', 0.35)); poly([[sx - 150 * u, sy - z], [sx - 20 * u, sy + 65 * u - z], [sx - 20 * u, sy + 65 * u], [sx - 150 * u, sy]], mix(T.accent, '#000000', 0.2)); break; }
    case 'qr': { const n = 13, c = (Math.min(w, h) * 0.86) / n, s = n * c; card(g, T, -s / 2 - 40 * u, -s / 2 - 40 * u, s + 80 * u, s + 80 * u, 34 * u, '#FFFFFF'); for (let i = 0; i < n * n; i++) { const a = i % n, b = (i / n) | 0, eye = (a < 4 && b < 4) || (a > 8 && b < 4) || (a < 4 && b > 8); if (eye || (Math.sin(i * 12.9898) * 43758.5) % 1 < 0.1 || step(b / 2, 7) < 0.5) continue; g.fillStyle = '#111'; g.fillRect(-s / 2 + a * c + 1, -s / 2 + b * c + 1, c - 2, c - 2); } [[0, 0], [9, 0], [0, 9]].forEach(([a, b]) => { const xx = -s / 2 + a * c, yy = -s / 2 + b * c; box(g, xx, yy, c * 4, c * 4, 12 * u, '#111'); box(g, xx + c * 0.7, yy + c * 0.7, c * 2.6, c * 2.6, 8 * u, '#fff'); box(g, xx + c * 1.3, yy + c * 1.3, c * 1.4, c * 1.4, 5 * u, T.accent); }); break; }
    case 'palette': [T.accent, mix(T.accent, '#ffffff', 0.45), mix(T.accent, '#000000', 0.4), '#F2B84B', '#4BA3C7'].forEach((c, i) => { const p = step(i, 5), cw = w / 5; box(g, x + i * cw + 8 * u, y + h * (1 - p) * 0.5, cw - 16 * u, h * p, 28 * u, c); if (p > 0.9) sk(x + i * cw + 34 * u, y + h - 60 * u, cw - 68 * u, 16 * u, 'rgba(255,255,255,0.8)'); }); break;
    case 'progress': win(() => { [0.92, 0.66, 0.8, 0.45].forEach((v, i) => { const yy = y + (70 + i * 134) * u, p = step(i, 4); dot(g, x + 86 * u, yy + 34 * u, 36 * u, v * p > 0.75 ? T.accent : T.line); tick(g, x + 86 * u, yy + 34 * u, 32 * u, v > 0.75 ? p : 0, T.on, 8 * u); sk(x + 156 * u, yy, 220 * u, 20 * u, T.soft); sk(x + 156 * u, yy + 40 * u, w - 210 * u, 30 * u, T.line); sk(x + 156 * u, yy + 40 * u, (w - 210 * u) * v * p, 30 * u, T.accent); }); }); break;
    case 'files': { [-1, 0, 1].forEach((k, i) => { const p = step(i, 4), dw = 210 * u, dh = 270 * u; g.save(); g.translate(k * 190 * u, lerp(-h * 0.6, -70 * u + Math.abs(k) * 24 * u, p)); g.rotate(k * 0.12); g.globalAlpha *= clamp01(p * 3); card(g, T, -dw / 2, -dh / 2, dw, dh, 20 * u); box(g, -dw / 2 + 26 * u, -dh / 2 + 28 * u, 70 * u, 40 * u, 10 * u, [T.accent, T.ink, T.soft][i]); [0, 1, 2].forEach((j) => sk(-dw / 2 + 26 * u, (-30 + j * 40) * u, (dw - 52 * u) * [1, 0.8, 0.5][j], 14 * u)); g.restore(); }); const fy = h * 0.12; box(g, -250 * u, fy - 40 * u, 190 * u, 70 * u, 18 * u, mix(T.accent, '#000000', 0.2)); g.save(); g.shadowColor = 'rgba(0,0,0,0.25)'; g.shadowBlur = 40; box(g, -250 * u, fy, 500 * u, h * 0.38, 26 * u, T.accent); g.restore(); drawIcon(g, 'check', -50 * u, fy + h * 0.19 - 50 * u, 100 * u, T.on, step(3, 4), 2.4); break; }
    case 'game': win(() => { sk(x + 50 * u, y + 56 * u, 170 * u, 26 * u, T.ink); sk(x + 50 * u, y + 108 * u, w - 100 * u, 44 * u, T.line); sk(x + 50 * u, y + 108 * u, (w - 100 * u) * clamp01(0.12 + 0.8 * outExpo(q)), 44 * u, T.accent); ['trophy', 'star', 'zap'].forEach((ic, i) => { const p = step(i + 1, 5), xx = x + w * (0.2 + i * 0.3), yy = y + h * 0.6; g.save(); g.translate(xx, yy); g.scale(p, p); g.fillStyle = i === 1 ? T.accent : T.line; g.beginPath(); for (let k = 0; k < 6; k++) { const a = k * 1.0472 + 0.5236; g.lineTo(Math.cos(a) * 108 * u, Math.sin(a) * 108 * u); } g.fill(); drawIcon(g, ic, -50 * u, -50 * u, 100 * u, i === 1 ? T.on : T.accent, p, 2); g.restore(); }); }); break;
    case 'post': { const pw = w * 0.62, px = -pw / 2; card(g, T, px, y, pw, h, 34 * u); dot(g, px + 56 * u, y + 56 * u, 28 * u, T.accent); sk(px + 100 * u, y + 46 * u, 150 * u, 20 * u, T.soft); const ih = h - 220 * u; g.save(); g.beginPath(); g.rect(px, y + 104 * u, pw, ih); g.clip(); const sl = inOut(clamp01(q * 1.6 - 0.6)); [0, 1].forEach((i) => { box(g, px + (i - sl) * pw + 6 * u, y + 104 * u, pw - 12 * u, ih, 0, i ? mix(T.accent, '#ffffff', 0.35) : T.accent); drawIcon(g, i ? 'sparkles' : 'image', px + (i - sl) * pw + pw / 2 - 70 * u, y + 104 * u + ih / 2 - 70 * u, 140 * u, T.on, 1, 1.8); }); g.restore(); [0, 1, 2].forEach((i) => dot(g, (i - 1) * 30 * u, y + h - 86 * u, 8 * u, (sl > 0.5 ? 1 : 0) === i ? T.accent : T.line)); drawIcon(g, 'heart', px + 30 * u, y + h - 100 * u, 56 * u, q > 0.6 ? RED : T.soft, 1, 2.2); break; }
    case 'cube': { // a stack of bins seen from above a corner: built up row by row, then one is lifted out and put back
      const n = 3, a = Math.min(w / (n * 2 * 0.9), h / (n * 2.1)), dx = a * 0.866, dy = a * 0.5, oy = -h * 0.02; const face = (px: number, py: number, f: 0 | 1 | 2, c: string) => { const q: [number, number][] = f === 0 ? [[0, -dy], [dx, 0], [0, dy], [-dx, 0]] : f === 1 ? [[-dx, 0], [0, dy], [0, dy + a], [-dx, a]] : [[dx, 0], [0, dy], [0, dy + a], [dx, a]]; g.fillStyle = c; g.strokeStyle = T.bg; g.lineWidth = 5 * u; g.lineJoin = 'round'; g.beginPath(); q.forEach(([s, v], i) => (i ? g.lineTo(px + s, py + v) : g.moveTo(px + s, py + v))); g.closePath(); g.fill(); g.stroke(); };
      const cyc = (t * 0.55) % 1, up = q >= 1 ? Math.sin(Math.PI * clamp01(cyc * 1.6)) : 0, pick = Math.floor(t * 0.55) % 3;
      for (let z = 0; z < n; z++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const p = step(z * 2 + (i + j) * 0.5, 7); if (p <= 0) continue; const lift = z === n - 1 && i === [1, 2, 0][pick] && j === [1, 0, 2][pick] ? up * a * 0.95 : 0, px = (i - j) * dx, py = oy + (i + j - (n - 1)) * dy - (z - 1) * a - a * 0.5 - lift - (1 - p) * 160 * u; g.save(); g.globalAlpha *= clamp01(p * 3); const hot = lift > 0 || (i * 5 + j * 3 + z * 7) % 6 === 0; face(px, py, 1, hot ? mix(T.accent, '#000000', 0.28) : mix(T.card, T.ink, 0.22)); face(px, py, 2, hot ? mix(T.accent, '#000000', 0.12) : mix(T.card, T.ink, 0.12)); face(px, py, 0, hot ? T.accent : mix(T.card, T.ink, 0.04)); g.restore(); }
      break;
    }
    case 'plant': { // three seedlings growing in their bins
      [0, 1, 2].forEach((k) => { const cx = (k - 1) * w * 0.32, base = h * 0.3, p = step(k * 0.8, 4), H2 = h * [0.5, 0.66, 0.44][k] * p, sway = Math.sin(t * 1.6 + k) * 9 * u * p, leaf = '#3FA35B', dark = '#2C7C43'; card(g, T, cx - 98 * u, base, 196 * u, 150 * u, 22 * u); box(g, cx - 98 * u, base, 196 * u, 34 * u, 14 * u, mix(T.card, T.accent, 0.55));
        g.strokeStyle = dark; g.lineWidth = 11 * u; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, base + 6 * u); g.quadraticCurveTo(cx, base - H2 * 0.5, cx + sway, base - H2); g.stroke();
        [0.35, 0.6, 0.85].forEach((f, i) => { const lp = outExpo(clamp01(p * 2.4 - f * 1.3)); if (lp <= 0) return; [-1, 1].forEach((sd) => { g.save(); g.translate(cx + sway * f, base - H2 * f); g.rotate(sd * (0.95 - f * 0.35)); g.fillStyle = sd < 0 ? leaf : dark; const L = (92 - i * 14) * u * lp; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-L * 0.42, -L * 0.55, 0, -L); g.quadraticCurveTo(L * 0.42, -L * 0.55, 0, 0); g.fill(); g.restore(); }); }); g.save(); g.translate(cx + sway, base - H2); const b = 58 * u * p; g.fillStyle = leaf; g.beginPath(); g.moveTo(0, 14 * u); g.quadraticCurveTo(-b * 0.6, -b * 0.5, 0, -b); g.quadraticCurveTo(b * 0.6, -b * 0.5, 0, 14 * u); g.fill(); g.restore(); }); break;
    }
    case 'robot': { // carries a bin along its track, looking where it goes
      const p = step(0, 3), run = Math.sin(t * 1.3) * w * 0.14, bob = Math.sin(t * 5) * 3 * u; box(g, x + 20 * u, h * 0.4, w - 40 * u, 18 * u, 9 * u, T.line); for (let i = 0; i < 9; i++) dot(g, x + (70 + i * 78) * u, h * 0.4 + 9 * u, 5 * u, T.faint);
      g.save(); g.translate(run, (1 - p) * -260 * u + bob); g.globalAlpha *= clamp01(p * 3); [-92, 92].forEach((d) => { dot(g, d * u, h * 0.36, 34 * u, T.ink); dot(g, d * u, h * 0.36, 14 * u, T.card); }); card(g, T, -170 * u, h * 0.02, 340 * u, h * 0.3, 40 * u, T.accent, T.accent); box(g, -110 * u, h * 0.09, 220 * u, 26 * u, 13 * u, T.on); box(g, -110 * u, h * 0.16, 130 * u, 18 * u, 9 * u, mix(T.accent, T.on, 0.5));
      box(g, -12 * u, -h * 0.06, 24 * u, h * 0.1, 8 * u, T.soft); card(g, T, -125 * u, -h * 0.34, 250 * u, h * 0.29, 54 * u); box(g, -95 * u, -h * 0.28, 190 * u, h * 0.15, 34 * u, '#14161C'); const look = Math.cos(t * 1.3) * 16 * u, blink = (t % 3.1) < 0.12 ? 0.15 : 1; [-44, 44].forEach((d) => { g.save(); g.translate(d * u + look, -h * 0.205); g.scale(1, blink); dot(g, 0, 0, 20 * u, T.accent === '#14161C' ? '#FFFFFF' : mix(T.accent, '#FFFFFF', 0.35)); g.restore(); }); line(g, [[0, -h * 0.34], [0, -h * 0.41]], 9 * u, T.soft); dot(g, 0, -h * 0.42, 15 * u, T.accent);
      [-1, 1].forEach((sd) => { line(g, [[sd * 170 * u, h * 0.1], [sd * 232 * u, h * 0.04], [sd * 214 * u, -h * 0.06]], 20 * u, T.soft); }); g.restore(); break;
    }
    case 'slides': card(g, T, x, y, w, h * 0.76, 24 * u); sk(x + 60 * u, y + 70 * u, 360 * u * step(0, 4), 44 * u, T.ink); [0, 1, 2].forEach((i) => { dot(g, x + 74 * u, y + (192 + i * 68) * u, 12 * u, T.accent); sk(x + 106 * u, y + (182 + i * 68) * u, 250 * u * step(i + 1, 5), 20 * u, T.faint); }); box(g, x + w - 290 * u, y + 160 * u, 230 * u, 220 * u * step(1, 4), 22 * u, mix(T.card, T.accent, 0.6)); [0, 1, 2, 3].forEach((i) => { const p = step(i + 1, 6); g.save(); g.globalAlpha *= p; box(g, x + i * (w / 4 + 4 * u), y + h * 0.82, w / 4 - 14 * u, h * 0.18, 14 * u, i === 0 ? T.accent : T.line); g.restore(); });
  }
}

// ---------- the graphics ----------
const typed = (s: { text: string; at: number; to: number }, t: number) => s.text.slice(0, Math.round(s.text.length * since(t, s.at, Math.max(0.05, s.to - s.at))));
const lens = (g: C, x: number, y: number, r: number, c: string) => { g.strokeStyle = c; g.lineWidth = r * 0.34; g.lineCap = 'round'; g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke(); line(g, [[x + r * 0.75, y + r * 0.75], [x + r * 1.6, y + r * 1.6]], r * 0.38, c); };
/** A mouse pointer that comes in and presses at a moment. */
function pointer(g: C, x: number, y: number, t: number, at: number) {
  const p = inOut(since(t, at - 0.55, 0.5)); if (p <= 0) return;
  const k = since(t, at, 0.45), s = 1 - 0.16 * Math.sin(Math.PI * since(t, at - 0.06, 0.2));
  if (k > 0 && k < 1) { g.strokeStyle = `rgba(232,67,46,${1 - k})`; g.lineWidth = 8; g.beginPath(); g.arc(x, y, 20 + 70 * outExpo(k), 0, 7); g.stroke(); }
  g.save(); g.translate(x + 260 * (1 - p), y + 320 * (1 - p)); g.scale(2.5 * s, 2.5 * s); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 12; g.fillStyle = '#fff'; g.strokeStyle = '#111'; g.lineWidth = 2.4; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(0, 0); g.lineTo(0, 27); g.lineTo(7, 21); g.lineTo(12, 32); g.lineTo(17, 30); g.lineTo(12, 19); g.lineTo(21, 19); g.closePath(); g.fill(); g.shadowColor = 'transparent'; g.stroke(); g.restore();
}

/** How many lines of a long list have rolled off the top: four show at a time, and the next one pushes the first out. */
const SHOW = 4;
const rolled = (items: Cue[], t: number, show = SHOW) => items.slice(show).reduce((n, c) => n + inOut(since(t, c.at - 0.12, 0.4)), 0);
/** Upright video: a list is one column, up to four lines, big enough to read on a phone. */
function stack(g: C, T: Theme, s: { items: Cue[]; head: string }, t: number, start: number, show = SHOW) {
  const n = Math.min(show, s.items.length), gap = 28, top = s.head ? 110 : 0, h = Math.min(270, (1170 - top - gap * (n - 1)) / n), y0 = CY + 20 - (n * h + (n - 1) * gap - top) / 2, up = rolled(s.items, t, show), live = s.items.reduce((a, c, i) => (t >= c.at ? i : a), -1), e = outExpo(since(t, start, 0.55));
  g.save(); g.translate(0, Math.sin((t - start) * 1.1) * 6);
  if (s.head) { g.save(); g.globalAlpha *= e; fit(g, T, s.head, CX, y0 - 78, 900, 100, 84, T.soft); g.restore(); }
  s.items.forEach((c, i) => {
    const at = i - up, y = y0 + at * (h + gap) + h / 2, a = clamp01(1 + at) * clamp01(show - at); if (a <= 0) return; // rolled out, or not its turn
    g.save(); g.globalAlpha *= a;
    if (i < show) { g.save(); g.globalAlpha *= 0.35 * e; g.strokeStyle = T.line; g.lineWidth = 4; g.setLineDash([16, 16]); rr(g, CX - 450, y - h / 2, 900, h, 36); g.stroke(); g.restore(); }
    pop(g, t, c.at - 0.05, CX, y, () => { card(g, T, -450, -h / 2, 900, h, 36, T.card, i === live ? T.accent : T.line); badge(g, T, c, -320, 0, Math.min(76, h * 0.33), t); fit(g, T, c.text, -205, 0, 620, h - 44, 108, T.ink, { left: true }); });
    g.restore();
  });
  g.restore();
}

/** What every graphic does first: the scene's own start, its words and times already on the edit's clock. */
/** feed: 4:5, where a list shows three lines at a time and two answers are smaller cards. */
export function drawGraphic(g: C, T: Theme, s: Graphic, t: number, start: number, tall = false, feed = false) {
  // what is due at the cut is already in place on its first frame: a cut never lands on an empty page (later items still come in on their words)
  const landed = <X extends { at: number }>(c: X) => (c.at <= start + 0.2 ? { ...c, at: c.at - 0.6 } : c);
  if (s.kind === 'text' || s.kind === 'chat') s = { ...s, words: s.words.map(landed) }; else if (s.kind === 'bars') { /* old columns stand already, see drawBars */ } else if ('items' in s && s.items.length) s = { ...s, items: [landed(s.items[0]), ...s.items.slice(1)] };
  const show = tall ? SHOW : feed ? 3 : Infinity;
  if (tall && (s.kind === 'tiles' || s.kind === 'hub')) return stack(g, T, s, t, start - 0.14);
  if (feed && s.kind === 'tiles' && s.items.length > 3) return stack(g, T, s, t, start - 0.14, 3);
  start -= 0.14; // already landing on the first frame: a cut never shows an empty page
  const e = outExpo(since(t, start, 0.55)), float = Math.sin((t - start) * 1.1) * 7;
  g.save(); g.translate(0, float);
  const inBox = (f: () => void) => { g.save(); g.translate(80, 300); f(); g.restore(); };
  switch (s.kind) {
    case 'bars': inBox(() => drawBars(g, T, s, 920, 1040, t)); break;
    case 'notify': inBox(() => drawNotify(g, T, T, s, 920, 1000, t, start, (x, y, w, h, hot) => card(g, T, x, y, w, h, 40, T.card, hot ? T.accent : T.line))); break;
    case 'chat': inBox(() => drawChat(g, T, T, s, 920, 1000, t, start)); break;
    case 'search': {
      const y = lerp(760, 560, inOut(since(t, s.send, 0.5))), q = typed(s.type, t);
      g.save(); g.globalAlpha *= clamp01(e * 2); g.translate(0, 80 * (1 - e)); card(g, T, 70, y - 84, 940, 168, 84); lens(g, 160, y - 8, 28, T.accent); small(g, T, 62);
      let z = 62; const full = g.measureText(s.type.text).width; if (full > 660) { z = (62 * 660) / full; small(g, T, z); }
      g.fillStyle = T.ink; g.fillText(q, 236, y + z * 0.35); const w = g.measureText(q).width; if (Math.floor(t * 2.6) % 2 === 0 || t < s.type.to) { g.fillStyle = T.accent; g.fillRect(240 + w, y - 36, 6, 72); }
      const pr = 1 - 0.14 * Math.sin(Math.PI * since(t, s.send - 0.05, 0.25)); g.translate(930, y); g.scale(pr, pr); dot(g, 0, 0, 56, T.accent); line(g, [[-18, 0], [18, 0]], 10, T.on); line(g, [[4, -16], [20, 0], [4, 16]], 10, T.on); g.restore();
      for (let i = 0; i < 3; i++) { const p = outExpo(since(t, s.send + 0.12 + i * 0.1, 0.5)); if (p <= 0) continue; g.save(); g.globalAlpha *= p; g.translate(0, 120 * (1 - p)); const yy = 700 + i * 220; card(g, T, 70, yy, 940, 190, 34, T.card, i ? T.line : T.accent); if (!i) fit(g, T, s.type.text, 250, yy + 66, 700, 70, 58, T.ink, { left: true, body: true }); else box(g, 250, yy + 46, 420 - i * 70, 34, 17, T.faint); box(g, 250, yy + 120, 620 - i * 90, 20, 10, T.line); box(g, 116, yy + 48, 94, 94, 26, i ? T.line : T.accent); if (!i) drawIcon(g, 'globe', 135, yy + 67, 56, T.on, 1, 2); g.restore(); }
      break;
    }
    case 'site': {
      g.save(); g.globalAlpha *= clamp01(e * 2); g.translate(0, 220 * (1 - e)); const x = 70, y = 330, w = 940, h = 1000; card(g, T, x, y, w, h, 40); g.save(); rr(g, x, y, w, h, 40); g.clip(); box(g, x, y, w, 130, 0, T.line); ['#FF5F57', '#FEBC2E', '#28C840'].forEach((c, i) => dot(g, x + 52 + i * 42, y + 65, 13, c)); box(g, x + 190, y + 28, w - 230, 74, 37, T.card);
      small(g, T, 40); g.fillStyle = T.ink; const u = typed(s.url, t); if (s.url.text) { g.fillText(u, x + 232, y + 79); if (t < s.url.to) { g.fillStyle = T.accent; g.fillRect(x + 238 + g.measureText(u).width, y + 42, 5, 46); } } else [150, 60, 210].forEach((v, i) => box(g, x + 232 + [0, 170, 250][i], y + 52, v * since(t, s.url.at, 0.5), 26, 13, T.faint)); // its address stays a secret until they comment
      const p = outExpo(since(t, Math.min(s.url.to, start + 1), 0.6)); if (p > 0) { g.globalAlpha *= p; g.translate(0, 70 * (1 - p)); box(g, x + 50, y + 180, w - 100, 360, 30, mix(T.card, T.accent, 0.3)); if (s.head) fit(g, T, s.head, CX, y + 300, w - 200, 170, 104, T.ink); else { box(g, x + 200, y + 250, w - 400, 52, 26, T.ink); box(g, x + 280, y + 330, w - 560, 30, 15, T.soft); } box(g, CX - 150, y + 420, 300, 80, 40, T.accent); box(g, CX - 80, y + 451, 160, 18, 9, T.on); [0, 1, 2].forEach((i) => { box(g, x + 50 + i * 287, y + 580, 266, 330, 28, T.line); drawIcon(g, ['zap', 'layers', 'star'][i], x + 138 + i * 287, y + 630, 90, T.accent, since(t, s.url.to + 0.1 + i * 0.12, 0.6), 2); box(g, x + 90 + i * 287, y + 780, 186, 22, 11, T.soft); box(g, x + 90 + i * 287, y + 826, 120, 18, 9, T.faint); }); }
      g.restore(); g.restore(); pointer(g, CX + 40, 800, t, Math.max(start + 0.9, s.url.to + 0.25)); break;
    }
    case 'count': {
      if (s.way) drawWay(g, s.way === 'up', s.way === 'up' ? T.accent : RED, 150, 1180, 780, 230, since(t, Math.min(s.at, start + 0.15), 1.2), t, T.bg);
      const p = outExpo(since(t, s.at, Math.max(0.5, s.to - s.at))), v = lerp(s.from ?? 0, s.value, p), dec = Number.isInteger(s.value) ? 0 : 1, num = `${s.pre ?? ''}${v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}${s.post ?? ''}`, ring = s.of || s.timer;
      if (ring) { g.lineCap = 'round'; g.lineWidth = 44; g.strokeStyle = T.line; g.beginPath(); g.arc(CX, 740, 330 * e, 0, 7); g.stroke(); const f = s.of ? (s.value / s.of) * p : since(t, s.at, Math.max(0.6, s.to - s.at + 0.25)); if (f > 0) { g.strokeStyle = T.accent; g.beginPath(); g.arc(CX, 740, 330 * e, -1.5708, -1.5708 + 6.2832 * Math.min(0.9999, f)); g.stroke(); } }
      else { const k = since(t, s.to, 0.6); if (k > 0 && k < 1) for (let i = 0; i < 12; i++) { const a = i * 0.5236, r0 = 300 + 130 * outExpo(k); line(g, [[CX + Math.cos(a) * r0 * 1.3, 740 + Math.sin(a) * r0], [CX + Math.cos(a) * (r0 * 1.3 + 60 * (1 - k)), 740 + Math.sin(a) * (r0 + 50 * (1 - k))]], 12, T.accent); } }
      pop(g, t, Math.min(s.at, start + 0.15), CX, 740, () => { fit(g, T, num.replace(/ /g, '\u00a0'), 0, 0, ring ? 480 : 940, 420, ring ? 230 : 360, ring ? T.ink : T.accent); }); if (s.of) fit(g, T, `out of ${s.of}`, CX, 905, 400, 60, 50, T.soft, { body: true });
      caption(g, T, s.label, Math.min(s.at + 0.15, start + 0.6), t, ring ? 1240 : 1060); break;
    }
    case 'tiles': {
      const n = s.items.length, cols = n <= 3 ? 1 : 2, rows = Math.ceil(n / cols), gap = 30, w = cols === 1 ? 900 : 455, h = Math.min(cols === 1 ? 290 : 350, (1130 - gap * (rows - 1)) / rows), y0 = CY + 30 - (rows * h + (rows - 1) * gap) / 2, live = s.items.reduce((a, c, i) => (t >= c.at ? i : a), -1);
      if (s.head) fit(g, T, s.head, CX, y0 - 70, 900, 90, 76, T.soft);
      s.items.forEach((c, i) => { const odd = cols === 2 && n % 2 === 1 && i === n - 1, x = odd ? CX : cols === 1 ? CX : CX + (i % 2 ? 1 : -1) * (w / 2 + gap / 2), y = y0 + Math.floor(i / cols) * (h + gap) + h / 2;
        g.save(); g.globalAlpha *= 0.35 * e; g.strokeStyle = T.line; g.lineWidth = 4; g.setLineDash([16, 16]); rr(g, x - w / 2, y - h / 2, w, h, 36); g.stroke(); g.restore(); // where the next ones will land
        pop(g, t, c.at - 0.05, x, y, () => { card(g, T, -w / 2, -h / 2, w, h, 36, T.card, i === live ? T.accent : T.line); if (cols === 1) { badge(g, T, c, -w / 2 + 130, 0, Math.min(78, h * 0.32), t); fit(g, T, c.text, -w / 2 + 245, 0, w - 290, h - 50, 112, T.ink, { left: true }); } else { badge(g, T, c, 0, -h * 0.17, h * 0.22, t); fit(g, T, c.text, 0, h * 0.27, w - 50, h * 0.36, 58, T.ink); } }); });
      break;
    }
    case 'hub': {
      const n = s.items.length, at = (i: number): [number, number] => { const a = -Math.PI / 2 + ((i + (n === 4 ? 0.5 : n === 3 ? 0 : 0)) * 2 * Math.PI) / n; return [CX + Math.cos(a) * (n === 4 ? 400 : 340), CY + 20 + Math.sin(a) * (n === 4 ? 560 : 430)]; };
      s.items.forEach((c, i) => { const p = outExpo(since(t, c.at - 0.1, 0.45)); if (p > 0) { const [x, y] = at(i); line(g, [[CX, CY + 20], [lerp(CX, x, p), lerp(CY + 20, y, p)]], 10, i === s.items.reduce((a, d, k) => (t >= d.at ? k : a), -1) ? T.accent : T.faint); } });
      g.save(); g.translate(CX, CY + 20); g.scale(e, e); dot(g, 0, 0, 178, T.accent); fit(g, T, s.head, 0, 0, 290, 200, 80, T.on); g.restore();
      s.items.forEach((c, i) => { const [x, y] = at(i); pop(g, t, c.at, x, y, () => { card(g, T, -165, -115, 330, 230, 36); badge(g, T, c, 0, -38, 50, t); fit(g, T, c.text, 0, 62, 290, 76, 50, T.ink); }); });
      break;
    }
    case 'steps': {
      const all = s.items.length, n = Math.min(show, all), up = n < all ? rolled(s.items, t, show) : 0, h = Math.min(280, 1120 / n), y0 = CY + 20 - ((n - 1) * h) / 2 - up * h, live = s.items.reduce((a, c, i) => (t >= c.at - 0.05 ? i : a), -1);
      const yt = y0 + up * h; if (n > 1) { line(g, [[170, yt], [170, yt + (n - 1) * h * e]], 12, T.line); if (live > 0) { const p = inOut(since(t, s.items[live].at - 0.2, 0.35)); line(g, [[170, yt], [170, Math.max(yt, y0 + (live - 1 + p) * h)]], 12, T.accent); } }
      s.items.forEach((c, i) => { const y = y0 + i * h, on = i <= live, seen = clamp01(1 + i - up) * clamp01(n - i + up); if (seen <= 0) return; g.save(); g.globalAlpha *= seen; g.save(); g.globalAlpha *= e; dot(g, 170, y, 66, on ? T.accent : T.card); g.strokeStyle = on ? T.accent : T.line; g.lineWidth = 6; g.beginPath(); g.arc(170, y, 66, 0, 7); g.stroke(); if (i < live) tick(g, 170, y, 56, since(t, s.items[i + 1].at, 0.35), T.on, 13); else fit(g, T, String(i + 1), 170, y, 90, 90, 72, on ? T.on : T.soft); g.restore();
        const p = outExpo(since(t, c.at - 0.05, 0.45)); if (p > 0) { g.save(); g.globalAlpha *= clamp01(p * 3) * (i === live ? 1 : 0.62); g.translate(90 * (1 - p), 0); fit(g, T, c.text, 280, y, 730, h - 30, 96, T.ink, { left: true }); g.restore(); } g.restore(); });
      break;
    }
    case 'checks': {
      const n = s.items.length; if (s.head) fit(g, T, s.head, CX, 290, 900, 90, 76, T.soft);
      if (n === 1) { const c = { ...s.items[0], at: Math.min(s.items[0].at, start + 0.2) }; pop(g, t, c.at, CX, 640, () => { dot(g, 0, 0, 230, T.accent); tick(g, 0, 0, 190, since(t, c.at + 0.12, 0.4), T.on, 46); }); const k = since(t, c.at + 0.1, 0.6); if (k > 0 && k < 1) { g.strokeStyle = T.accent; g.globalAlpha *= 1 - k; g.lineWidth = 10; g.beginPath(); g.arc(CX, 640, 230 + 130 * outExpo(k), 0, 7); g.stroke(); g.globalAlpha /= 1 - k; } caption(g, T, c.text, c.at + 0.05, t, 1090); break; }
      const h = Math.min(290, (s.head ? 900 : 1080) / n), y0 = CY + (s.head ? 50 : 0) - ((n - 1) * h) / 2;
      s.items.forEach((c, i) => pop(g, t, c.at - 0.05, CX, y0 + i * h, () => { card(g, T, -450, -h / 2 + 16, 900, h - 32, 40); dot(g, -340, 0, h * 0.26, T.accent); tick(g, -340, 0, h * 0.22, since(t, c.at + 0.08, 0.35), T.on, 16); fit(g, T, c.text, -225, 0, 630, h - 70, 96, T.ink, { left: true }); }));
      break;
    }
    case 'flow': {
      const m = s.b.icon?.startsWith('mock:') ? (s.b.icon.slice(5) as MockId) : null, ya = m ? 340 : 420, p = outExpo(since(t, s.a.at + 0.25, 0.6));
      pop(g, t, Math.min(s.a.at, start + 0.15), CX, ya, () => { card(g, T, -380, -105, 760, 210, 40); badge(g, T, s.a, -270, 0, 62, t, false); fit(g, T, s.a.text, -175, 0, 520, 160, 82, T.ink, { left: true }); });
      const y0 = ya + 130, y1 = m ? 600 : 780; if (p > 0) { line(g, [[CX, y0], [CX, lerp(y0, y1, p)]], 16, T.accent); if (p > 0.6) line(g, [[CX - 36, y1 - 36], [CX, y1], [CX + 36, y1 - 36]], 16, T.accent); for (let i = 0; i < 3; i++) { const q = ((t - start) * 1.3 + i / 3) % 1; if (p > 0.9) dot(g, CX, lerp(y0, y1 - 20, q), 13 * Math.sin(Math.PI * q), T.ink); } }
      if (m) { pop(g, t, s.b.at - 0.1, CX, 900, () => mock(g, T, m, 640, 520, since(t, s.b.at, 1.5), t)); caption(g, T, s.b.text, s.b.at + 0.1, t, 1290); }
      else pop(g, t, s.b.at - 0.05, CX, 1000, () => { card(g, T, -450, -180, 900, 360, 48, T.accent, T.accent); fit(g, T, s.b.text, 0, 0, 800, 300, 130, T.on); });
      break;
    }
    case 'text': {
      // the line as type: one size that fits, every word rising on its own moment, the key word on a block of the accent colour
      const tone = s.tone === 'bad' ? RED : T.accent, on = s.tone === 'bad' ? '#ffffff' : T.on, ws = s.words.map((x) => (T.upper ? x.text.toUpperCase() : x.text)), top = s.tone ? 520 : 400;
      let size = 190, lay = layWords(g, ws, 900); for (; size > 60; size *= 0.94) { big(g, T, size); lay = layWords(g, ws, 900); if (Math.max(...lay.lineW) <= 900 && lay.lines.length * size * 1.16 <= (s.tone ? 800 : 920)) break; }
      if (s.tone) pop(g, t, start, CX, 330, () => { dot(g, 0, 0, 118, tone); if (s.tone === 'bad') { line(g, [[-42, -42], [42, 42]], 24, on); line(g, [[42, -42], [-42, 42]], 24, on); } else tick(g, 0, 0, 98, since(t, start + 0.1, 0.4), on, 24); });
      const lh = size * 1.16, y0 = top + ((s.tone ? 800 : 920) - lay.lines.length * lh) / 2 + size * 0.86;
      lay.lines.forEach((ln, i) => { let x = CX - lay.lineW[i] / 2; const y = y0 + i * lh; ln.forEach((k) => {
        const w = lay.widths[k], q = s.words[k], p = outExpo(since(t, q.at, 0.4)), x0 = x; x += w + lay.space; if (p <= 0) return;
        if (q.key) { const m = inOut(since(t, q.at + 0.05, 0.3)); box(g, x0 - size * 0.1, y - size * 0.86, (w + size * 0.2) * m, size * 1.1, size * 0.12, tone); }
        g.save(); g.beginPath(); g.rect(x0 - size * 0.3, y - size * 1.02, w + size * 0.6, size * 1.36); g.clip(); g.globalAlpha *= clamp01(p * 3); big(g, T, size); g.fillStyle = q.key ? on : T.ink; g.fillText(ws[k], x0, y + (1 - p) * size * 0.9); g.restore();
      }); });
      resetTracking(g); break;
    }
    case 'versus': {
      if (s.b && s.a.text.length > 2) { // two named things: what it was, and what it becomes
        [s.a, s.b].forEach((c, i) => pop(g, t, i ? c.at - 0.05 : Math.min(c.at, start + 0.2), CX, i ? 1060 : 510, () => { card(g, T, -450, -215, 900, 430, 48, i ? T.accent : T.card, i ? T.accent : T.line); fit(g, T, c.text, 0, 0, 800, 340, 130, i ? T.on : T.ink); })); pop(g, t, s.b.at, CX, 785, () => { dot(g, 0, 0, 84, T.bg); dot(g, 0, 0, 70, T.ink); fit(g, T, 'VS', 0, 0, 100, 70, 58, T.bg); }); break; }
      if (s.b && tall) { // two answers, one above the other
        [s.a, s.b].forEach((c, i) => pop(g, t, c.at - 0.05, CX, i ? 1075 : 525, () => { card(g, T, -450, -235, 900, 470, 44, T.card, i ? T.accent : T.line); dot(g, -320, -120, 72, i ? T.accent : T.ink); fit(g, T, c.text, -320, -120, 120, 100, 78, i ? T.on : T.bg); for (let k = 0; k < 4; k++) box(g, k ? -390 : -205, k ? -20 + (k - 1) * 66 : -132, (k ? 780 : 560) * [1, 1, 0.86, 0.55][k] * since(t, c.at + 0.1 + k * 0.14, 0.35), 24, 12, i ? T.soft : T.faint); })); pop(g, t, s.b.at + 0.15, CX, 800, () => { dot(g, 0, 0, 88, T.bg); dot(g, 0, 0, 74, T.accent); fit(g, T, 'VS', 0, 0, 104, 76, 62, T.on); }); break; }
      if (s.b) { const ch = feed ? 290 : 400; [s.a, s.b].forEach((c, i) => pop(g, t, c.at - 0.05, i ? 785 : 295, 780, () => { card(g, T, -225, -ch, 450, 2 * ch, 44, T.card, i ? T.accent : T.line); dot(g, 0, 130 - ch, 78, i ? T.accent : T.ink); fit(g, T, c.text, 0, 130 - ch, 130, 110, 84, i ? T.on : T.bg); for (let k = 0; k < (feed ? 4 : 7); k++) box(g, -165, 270 - ch + k * 66, 330 * [1, 0.85, 0.95, 0.6, 1, 0.8, 0.45][(k + i * 2) % 7] * since(t, c.at + 0.1 + k * 0.12, 0.35), 24, 12, i ? T.soft : T.faint); })); pop(g, t, s.b.at + 0.15, CX, 780, () => { dot(g, 0, 0, 92, T.bg); dot(g, 0, 0, 78, T.accent); fit(g, T, 'VS', 0, 0, 110, 80, 66, T.on); }); break; }
      const k = s.strike != null ? inOut(since(t, s.strike, 0.35)) : 0;
      pop(g, t, Math.min(s.a.at, start + 0.2), CX, 760, () => { g.rotate(-0.03 * k); card(g, T, -450, -290, 900, 580, 52); g.globalAlpha *= 1 - 0.45 * k; fit(g, T, s.a.text, 0, 0, 780, 460, 260, T.ink); }); if (k > 0) { const W = 520; line(g, [[CX - W, 930], [lerp(CX - W, CX + W, Math.min(1, k * 2)), lerp(930, 590, Math.min(1, k * 2))]], 34, RED); if (k > 0.5) line(g, [[CX - W, 590], [lerp(CX - W, CX + W, k * 2 - 1), lerp(590, 930, k * 2 - 1)]], 34, RED); } break;
    }
    case 'trend': {
      const p = inOut(since(t, s.at, 1)), pts: [number, number][] = [[0, 0.86], [0.16, 0.7], [0.32, 0.76], [0.5, 0.48], [0.66, 0.54], [0.84, 0.2], [1, 0.06]].map(([a, b]) => [170 + a * 740, 420 + (s.up ? b : 1 - b) * 560]), c = s.up ? T.accent : RED;
      g.save(); g.globalAlpha *= e; card(g, T, 90, 340, 900, 740, 44); for (let i = 1; i < 5; i++) line(g, [[140, 340 + i * 148], [940, 340 + i * 148]], 3, T.line); const f = p * (pts.length - 1), n = Math.floor(f), tip: [number, number] = n >= pts.length - 1 ? pts[pts.length - 1] : [lerp(pts[n][0], pts[n + 1][0], f - n), lerp(pts[n][1], pts[n + 1][1], f - n)]; const path = [...pts.slice(0, n + 1), tip];
      g.fillStyle = c; g.save(); g.globalAlpha *= 0.16; g.beginPath(); g.moveTo(pts[0][0], 1040); path.forEach((q) => g.lineTo(...q)); g.lineTo(tip[0], 1040); g.fill(); g.restore(); line(g, path, 20, c); dot(g, tip[0], tip[1], 30 + 6 * Math.sin(t * 6), c); dot(g, tip[0], tip[1], 14, T.card); g.restore(); caption(g, T, s.text, s.at + 0.1, t, 1230); break;
    }
    case 'many': {
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) { const d = Math.hypot(c - 2, r - 3), p = popIn(since(t, start + 0.05 + d * 0.09, 0.45)); if (p <= 0) continue; g.save(); g.translate(CX + (c - 2) * 196, 800 + (r - 3) * 180); g.scale(p, p); box(g, -80, -74, 160, 148, 32, (c * 3 + r) % 5 === 0 ? mix(T.bg, T.accent, 0.5) : T.card); drawIcon(g, ['layers', 'image', 'code', 'film', 'mic', 'letter', 'chart', 'palette'][(c * 5 + r * 3) % 8], -38, -38, 76, T.soft, 1, 1.8); g.restore(); }
      pop(g, t, Math.min(s.at, start + 0.4), CX, 800, () => { card(g, T, -440, -190, 880, 380, 48, T.accent, T.accent); fit(g, T, s.text, 0, 0, 780, 300, 120, T.on); }); break;
    }
    case 'mock': pop(g, t, start + 0.05, CX, 740, () => mock(g, T, s.what, 840, 700, 0.35 + 0.65 * since(t, start, 1.4), t)); caption(g, T, s.text, Math.min(s.at, start), t, 1270); break;
    case 'idea': idea(g, T, s, t, start); break;
  }
  g.restore();
}
