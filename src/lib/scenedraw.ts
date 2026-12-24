// Draws the Director's scenes (director.ts): a phone that types, paper notes, pictures taped to a desk with a camera and a red pen, highlighter
// titles, a taped tag, the speaker in a photo, and a comment box. Everything is a pure function of t, so preview and export match.
// Art is laid out on 1080 x 1920 and centred in other shapes.
import type { Scene, TitleLine, Typed, Box, PenMark } from './director.ts';
import { drawGraphic, type Theme } from './smartdraw.ts';
import { clamp01, inOut, lerp, outExpo } from './ease.ts';
import { layWords, lineText, resetTracking, setText } from './text.ts';

export interface Pic { img: CanvasImageSource; w: number; h: number }
export type Pics = Record<string, Pic>;
type C = CanvasRenderingContext2D;
interface R { x: number; y: number; w: number; h: number }

export const PAPER = '#F4F3EC';
const INK = '#141414', RED = '#E8432E', MARK = '#FFD84A', HAND = 'Caveat', HEAD = 'Archivo', UI = 'Geist';
const NOTE = { yellow: '#FFE066', pink: '#FF9FC2', blue: '#95D9FF' };
/** Captions sit on one line through the whole plan. */
export const PLAN_CAP_Y = 0.83;
/** Upright video: higher, so the app's own buttons and text (about the bottom fifth) never cover them. */
export const TALL_CAP_Y = 0.79;
/** 4:5 feed posts: no app buttons over the frame, so captions sit near the bottom. */
export const FEED_CAP_Y = 0.875;
export const isFeed = (W: number, H: number) => H / W > 1.1 && H / W <= 1.5;
/** 16:9 titles: the whole title on one wide line, coming in on its first word, with the highlighter where it was. */
export function oneLine(ls: TitleLine[]): TitleLine[] {
  if (ls.length <= 1) return ls;
  const m = ls.find((l) => l.mark != null);
  return [{ text: ls.map((l) => l.text).join(' '), at: ls[0].at, ...(m && { mark: m.mark }) }];
}
/** 4:5 titles: two lines at most, split between words where the two are most even. Each line comes in with the line its first word was on. */
export function twoLines(ls: TitleLine[]): TitleLine[] {
  if (ls.length <= 2) return ls;
  const ws = ls.flatMap((l, k) => l.text.split(' ').map((w) => ({ w, k })));
  const len = (a: typeof ws) => a.map((x) => x.w).join(' ').length;
  let cut = 1; for (let i = 2; i < ws.length; i++) if (Math.max(len(ws.slice(0, i)), len(ws.slice(i))) < Math.max(len(ws.slice(0, cut)), len(ws.slice(cut)))) cut = i;
  const marked = ls.findIndex((l) => l.mark != null), parts = [ws.slice(0, cut), ws.slice(cut)];
  const home = marked < 0 ? -1 : parts[1].filter((x) => x.k === marked).length > parts[0].filter((x) => x.k === marked).length ? 1 : 0; // the highlighter goes where most of its words went
  return parts.map((p, i) => { const { mark: _, ...l } = ls[p[0].k]; return { ...l, text: p.map((x) => x.w).join(' '), ...(i === home && { mark: ls[marked].mark }) }; });
}

const since = (t: number, at: number | undefined, d: number) => (at == null ? 0 : clamp01((t - at) / d));
const rr = (g: C, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
const font = (g: C, f: string, w: number, size: number, tracking = 0) => { setText(g, { font: f, weight: w, tracking }, size); g.textBaseline = 'alphabetic'; g.textAlign = 'left'; };
const at = (g: C, x: number, y: number, rot: number, s: number, f: () => void) => { g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s); f(); g.restore(); };
const shadow = (g: C, blur: number, dy: number, a: number) => { g.shadowColor = `rgba(40,30,15,${a})`; g.shadowBlur = blur; g.shadowOffsetY = dy; };
const clear = (g: C) => { g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0; };
/** Paper hitting the desk: from above and bigger, then flat, with the shadow closing in. p 0..1 */
const slap = (p: number) => ({ a: clamp01(p * 4), s: 1 + 0.42 * (1 - outExpo(p)), lift: 1 - outExpo(p) });
/** A crop of a picture over a rectangle, filling it. */
function cover(g: C, pic: Pic | undefined, r: R, crop: Box = [0, 0, 1, 1]) {
  if (!pic) { g.fillStyle = '#DDD8CB'; g.fillRect(r.x, r.y, r.w, r.h); return; }
  const cw = crop[2] * pic.w, ch = crop[3] * pic.h, k = Math.max(r.w / cw, r.h / ch), sw = r.w / k, sh = r.h / k;
  g.imageSmoothingQuality = 'high';
  g.drawImage(pic.img, crop[0] * pic.w + (cw - sw) / 2, crop[1] * pic.h + (ch - sh) / 2, sw, sh, r.x, r.y, r.w, r.h);
}
function tape(g: C, x: number, y: number, rot: number, w = 190, h = 52) {
  at(g, x, y, rot, 1, () => {
    g.fillStyle = 'rgba(255,221,112,0.82)'; g.fillRect(-w / 2, -h / 2, w, h);
    g.fillStyle = 'rgba(255,255,255,0.22)'; for (let i = 0; i < 5; i++) g.fillRect(-w / 2 + (i + 0.4) * (w / 5), -h / 2, 5, h);
  });
}

// ---------- red pen ----------
/** A stroke along points, drawn on up to p, slightly uneven like a hand. */
function pen(g: C, pts: [number, number][], p: number, width: number, colour = RED) {
  if (p <= 0 || pts.length < 2) return;
  let L = 0; const seg = pts.slice(1).map((q, i) => { const d = Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]); L += d; return d; });
  let left = L * p;
  g.save(); g.strokeStyle = colour; g.lineCap = g.lineJoin = 'round'; g.lineWidth = width;
  g.beginPath(); g.moveTo(...pts[0]);
  for (let i = 0; i < seg.length && left > 0; i++) { const f = Math.min(1, left / seg[i]); g.lineTo(lerp(pts[i][0], pts[i + 1][0], f), lerp(pts[i][1], pts[i + 1][1], f)); left -= seg[i]; }
  g.stroke(); g.restore();
}
const ringPts = (r: R): [number, number][] => Array.from({ length: 49 }, (_, i) => {
  const a = -2.1 + (i / 48) * Math.PI * 2.16, f = 1 + 0.035 * Math.sin(i * 0.9) + i * 0.0012; // a little past the start, and wider
  return [r.x + r.w / 2 + Math.cos(a) * (r.w / 2) * f, r.y + r.h / 2 + Math.sin(a) * (r.h / 2) * f];
});
const tickPts = (r: R): [number, number][] => [[r.x, r.y + r.h * 0.55], [r.x + r.w * 0.36, r.y + r.h], [r.x + r.w, r.y]];
const linePts = (x: number, y: number, w: number): [number, number][] => Array.from({ length: 9 }, (_, i) => [x + (w * i) / 8, y + Math.sin(i * 1.7) * 5 - i * 1.2]);
function mark(g: C, m: PenMark, r: R, t: number, width: number) {
  const p = since(t, m.at, m.kind === 'ring' ? 0.5 : 0.26);
  pen(g, m.kind === 'ring' ? ringPts(r) : m.kind === 'tick' ? tickPts(r) : linePts(r.x, r.y + r.h, r.w), inOut(p), m.kind === 'tick' ? width * 1.25 : width);
}

// ---------- titles ----------
/** The template's colours and fonts for this call, or null for the paper desk's own. Set on entry, so nothing carries over. */
let TH: Theme | null = null;
const headFont = (g: C, size: number) => (TH ? font(g, TH.display, TH.weight, size, -10) : font(g, HEAD, 900, size, -20));
function titleLine(g: C, l: TitleLine, x: number, y: number, size: number, t: number, o: { align: 'left' | 'center'; ink: string; hand?: boolean }) {
  const p = since(t, l.at, 0.4); if (p <= 0) return;
  const e = outExpo(p);
  if (o.hand) font(g, HAND, 700, size); else headFont(g, size);
  const w = g.measureText(l.text).width, x0 = o.align === 'center' ? x - w / 2 : x;
  if (l.mark != null) { // the highlighter, drawn under the words left to right
    const m = inOut(since(t, l.mark, 0.32));
    if (m > 0) at(g, x0 - size * 0.1, y - size * 0.4, -0.008, 1, () => { g.fillStyle = TH?.accent ?? MARK; rr(g, 0, o.ink === INK ? -size * 0.06 : -size * 0.46, (w + size * 0.2) * m, o.ink === INK ? size * 0.5 : size * 1.0, size * 0.06); g.fill(); });
  }
  g.save(); g.beginPath(); g.rect(x0 - size, y - size * 1.1, w + 2 * size, size * 1.42); g.clip(); // rises out of its own line
  g.globalAlpha *= clamp01(p * 3);
  const dy = (1 - e) * size * 0.95;
  g.fillStyle = o.ink; g.fillText(l.text, x0, y + dy);
  const swept = l.mark != null ? inOut(since(t, l.mark, 0.32)) : 0; // the ink changes only where the highlighter has already been
  if (swept > 0) { g.save(); g.beginPath(); g.rect(x0 - size * 0.1, y - size * 1.1, (w + size * 0.2) * swept, size * 1.42); g.clip(); g.fillStyle = TH?.on ?? INK; g.fillText(l.text, x0, y + dy); g.restore(); }
  const i = l.red ? l.text.indexOf(l.red) : -1;
  if (i >= 0) { g.fillStyle = o.ink === INK ? RED : '#FF5A43'; g.fillText(l.red!, x0 + g.measureText(l.text.slice(0, i)).width, y + dy); }
  g.restore();
  if (l.strike != null) pen(g, linePts(x0 - size * 0.12, y - size * 0.3, w + size * 0.24), inOut(since(t, l.strike, 0.28)), size * 0.11);
  resetTracking(g);
}
/** One size for the block, so its widest line fits. */
function fitSize(g: C, lines: TitleLine[], size: number, maxW: number, hand?: boolean) {
  if (hand) font(g, HAND, 700, size); else headFont(g, size);
  const w = Math.max(...lines.map((l) => g.measureText(l.text).width)); resetTracking(g);
  return w > maxW ? (size * maxW) / w : size;
}

// ---------- phone ----------
const PH = { w: 606, h: 1250, y: 150 };
const typed = (parts: Typed[] | undefined, t: number) => (parts ?? []).map((c) => c.text.slice(0, Math.round(c.text.length * since(t, c.at, Math.max(0.05, c.to - c.at))))).join('');
function bubble(g: C, text: string, right: number, y: number, maxW: number) {
  font(g, UI, 500, 37);
  const lay = layWords(g, text.split(' '), maxW - 52), w = Math.max(...lay.lineW) + 52, h = lay.lines.length * 48 + 38;
  g.fillStyle = '#1D4EA8'; rr(g, right - w, y, w, h, 30); g.fill();
  g.fillStyle = '#FFF'; lay.lines.forEach((ln, i) => g.fillText(lineText(lay, ln), right - w + 26, y + 54 + i * 48));
  return h;
}
function phone(g: C, s: NonNullable<Scene['phone']>, t: number, start: number, pics: Pics) {
  const X = { centre: 540, right: 700 }, to = X[s.place ?? 'centre'], e = outExpo(since(t, start, 0.6)), from = s.from ?? 'below';
  const cx = from === 'below' ? to : lerp(X[from], to, inOut(since(t, start, 0.45)));
  const dy = from === 'below' ? (1 - e) * 1700 : 0, drift = Math.sin((t - start) * 0.9) * 5;
  const sent = s.send != null && t >= s.send;
  g.save(); g.translate(cx - PH.w / 2, PH.y + dy + drift);
  const tilt = from === 'below' ? (1 - e) * 0.05 : 0; g.rotate(tilt);
  shadow(g, 90, 46, 0.34); g.fillStyle = '#0B0B0C'; rr(g, 0, 0, PH.w, PH.h, 92); g.fill(); clear(g);
  g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 3; rr(g, 2, 2, PH.w - 4, PH.h - 4, 90); g.stroke();
  rr(g, 17, 17, PH.w - 34, PH.h - 34, 76); g.clip();
  g.fillStyle = '#212121'; g.fillRect(0, 0, PH.w, PH.h);
  g.fillStyle = '#000'; rr(g, PH.w / 2 - 84, 40, 168, 46, 23); g.fill();
  // header: menu, name, new chat
  g.strokeStyle = '#ECECEC'; g.lineWidth = 5; g.lineCap = 'round';
  g.beginPath(); g.moveTo(54, 146); g.lineTo(90, 146); g.moveTo(54, 162); g.lineTo(78, 162); g.stroke();
  font(g, UI, 600, 38); g.fillStyle = '#ECECEC'; g.fillText(s.name, 112, 167);
  const nx = PH.w - 92, ny = 154;
  g.beginPath(); g.moveTo(nx + 4, ny - 18); g.lineTo(nx - 18, ny - 18); g.lineTo(nx - 18, ny + 18); g.lineTo(nx + 18, ny + 18); g.lineTo(nx + 18, ny - 2); g.moveTo(nx - 4, ny + 4); g.lineTo(nx + 20, ny - 21); g.stroke();
  if (s.tap != null && t >= s.tap - 0.12) { // a finger: presses, then a ring runs out
    const p = since(t, s.tap, 0.5), hold = since(t, s.tap - 0.12, 0.12);
    g.fillStyle = `rgba(255,255,255,${0.32 * hold * (1 - p)})`; g.beginPath(); g.arc(nx, ny, 42, 0, 7); g.fill();
    g.strokeStyle = `rgba(255,255,255,${0.9 * (1 - p)})`; g.lineWidth = 6; g.beginPath(); g.arc(nx, ny, 30 + 62 * outExpo(p), 0, 7); g.stroke();
  }
  let y = 226;
  if (s.asked) { y += bubble(g, s.asked.text, PH.w - 40, y, 480) + 28; if (s.asked.pic) { const r = { x: 40, y, w: PH.w - 80, h: 396 }; g.save(); rr(g, r.x, r.y, r.w, r.h, 26); g.clip(); cover(g, pics[s.asked.pic], r); g.restore(); y += r.h + 30; } }
  const text = typed(s.type, t);
  if (s.tap != null) { // the chat before: it slides away when a new one is started
    const q = inOut(since(t, s.tap + 0.08, 0.35));
    if (q < 1) { g.save(); g.globalAlpha *= 1 - q; g.translate(-160 * q, 0); ([[250, 226, 316, 92, 1], [40, 356, 420, 30, 0], [40, 404, 470, 30, 0], [40, 452, 360, 30, 0], [330, 530, 236, 92, 1], [40, 660, 450, 30, 0], [40, 708, 500, 30, 0], [40, 756, 300, 30, 0]] as const).forEach(([bx, yy, bw, bh2, mine]) => { g.fillStyle = mine ? '#2F3E57' : '#3A3A3A'; rr(g, bx, yy, bw, bh2, mine ? 28 : 12); g.fill(); }); g.restore(); }
  }
  if (s.hello && !text && !s.asked) { font(g, UI, 600, 46); g.globalAlpha = s.tap != null ? outExpo(since(t, s.tap + 0.1, 0.5)) : 1; g.fillStyle = '#ECECEC'; const w = g.measureText(s.hello).width; g.fillText(s.hello, (PH.w - w) / 2, 640); g.globalAlpha = 1; }
  if (sent) { // the prompt leaves the box and becomes a message, then three dots
    const p = outExpo(since(t, s.send, 0.35));
    g.save(); g.globalAlpha = clamp01(p * 2); g.translate(0, (1 - p) * 260); const h = bubble(g, (s.type ?? []).map((c) => c.text).join(''), PH.w - 40, y, 480); g.restore();
    for (let i = 0; i < 3; i++) { g.fillStyle = `rgba(236,236,236,${p * (0.35 + 0.65 * Math.max(0, Math.sin((t - s.send! - i * 0.14) * 9)))})`; g.beginPath(); g.arc(62 + i * 30, y + h + 60, 9, 0, 7); g.fill(); }
  }
  // the box you type in
  font(g, UI, 500, 42);
  const shown = sent ? '' : text, lay = layWords(g, (shown || 'Ask anything').split(' '), PH.w - 150), bh = 66 + lay.lines.length * 54 + (lay.lines.length > 1 ? 44 : 0), by = PH.h - 52 - bh;
  g.fillStyle = '#303030'; rr(g, 36, by, PH.w - 72, bh, 40); g.fill();
  g.fillStyle = shown ? '#F4F4F4' : '#9A9A9A';
  let lx = 0, ly = 0; lay.lines.forEach((ln, i) => { const l = lineText(lay, ln); ly = by + 66 + i * 54; g.fillText(l, 70, ly); lx = 70 + g.measureText(l).width; });
  if (shown && (Math.floor(t * 2.4) % 2 === 0 || (s.type ?? []).some((c) => t > c.at && t < c.to))) { g.fillStyle = '#FFF'; g.fillRect(lx + 7, ly - 36, 5, 46); }
  const press = s.send != null ? 1 - 0.18 * Math.sin(Math.PI * since(t, s.send - 0.1, 0.25)) : 1;
  at(g, PH.w - 78, PH.h - 52 - 50, 0, press, () => { g.fillStyle = shown ? '#FFF' : '#565656'; g.beginPath(); g.arc(0, 0, 27, 0, 7); g.fill(); g.strokeStyle = shown ? '#111' : '#212121'; g.lineWidth = 5; g.beginPath(); g.moveTo(0, 13); g.lineTo(0, -12); g.moveTo(-10, -2); g.lineTo(0, -12); g.lineTo(10, -2); g.stroke(); });
  g.restore();
}

// ---------- paper notes ----------
function notes(g: C, list: NonNullable<Scene['notes']>, t: number) {
  list.forEach((n, i) => {
    const p = since(t, n.at, 0.34); if (p <= 0) return;
    const k = slap(p), rot = [-0.07, 0.05, -0.045][i % 3];
    at(g, 214 + (i % 2) * 14, 480 + i * 330, rot * (1 + 2 * k.lift), k.s, () => {
      g.globalAlpha *= k.a; shadow(g, 26 + 60 * k.lift, 14 + 60 * k.lift, 0.3); g.fillStyle = NOTE[n.colour]; g.fillRect(-150, -126, 300, 252); clear(g);
      g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(-150, -126, 300, 40);
      let size = 78; font(g, HAND, 700, size);
      let lay = layWords(g, n.text.split(' '), 256); const widest = Math.max(...lay.widths); if (widest > 256) { size *= 256 / widest; font(g, HAND, 700, size); lay = layWords(g, n.text.split(' '), 256); }
      g.fillStyle = INK; lay.lines.forEach((ln, j) => g.fillText(lineText(lay, ln), -126, 22 - (lay.lines.length - 1) * size * 0.42 + j * size * 0.86));
    });
  });
}

// ---------- a picture on the desk ----------
const inBox = (b: Box, crop: Box, r: R): R => ({ x: r.x + ((b[0] - crop[0]) / crop[2]) * r.w, y: r.y + ((b[1] - crop[1]) / crop[3]) * r.h, w: (b[2] / crop[2]) * r.w, h: (b[3] / crop[3]) * r.h });
function print(g: C, pic: Pic | undefined, r: R, crop: Box, taped: number) {
  shadow(g, 60, 26, 0.3); g.fillStyle = '#FFF'; g.fillRect(r.x - 26, r.y - 26, r.w + 52, r.h + 52); clear(g);
  cover(g, pic, r, crop);
  if (taped > 0) { g.save(); g.globalAlpha *= clamp01(taped * 3); tape(g, r.x + r.w / 2, r.y - 30 - (1 - outExpo(taped)) * 50, -0.06); g.restore(); }
}
function picture(g: C, s: NonNullable<Scene['picture']>, t: number, pics: Pics, drawTitle: () => void) {
  const pic = pics[s.pic], crop: Box = s.crop ?? [0, 0, 1, 1], ratio = pic ? (crop[2] * pic.w) / (crop[3] * pic.h) : 4 / 3;
  const wide = ratio > 1.8, w = wide ? 990 : 900, r: R = { x: 540 - w / 2, y: 0, w, h: Math.min(820, w / ratio) }; r.y = (wide ? 930 : 1000) - r.h / 2;
  // camera: eased between its stops; at zoom 1 the whole desk shows
  const stops = [{ at: -1, zoom: 1, x: 0.5, y: 0.5 }, ...(s.camera ?? [])];
  let zoom = 1, px = 540, py = 960;
  for (let i = 1; i < stops.length; i++) {
    const c = stops[i], p = inOut(since(t, c.at, 1.1)); if (p <= 0) continue;
    const a = stops[i - 1], pt = (q: typeof c) => (q.zoom === 1 ? [540, 960] : [r.x + ((q.x - crop[0]) / crop[2]) * r.w, r.y + ((q.y - crop[1]) / crop[3]) * r.h]);
    const [ax, ay] = pt(a), [bx, by] = pt(c);
    zoom = a.zoom * (c.zoom / a.zoom) ** p; px = lerp(ax, bx, p); py = lerp(ay, by, p);
  }
  const k = s.here ? { a: 1, s: 1, lift: 0 } : slap(since(t, s.at, 0.4));
  const lifting = s.lift ? outExpo(since(t, Math.min(...s.lift.map((l) => l.at)) - 0.15, 0.5)) : 0;
  g.save();
  if (lifting > 0.02) g.filter = `blur(${(9 * lifting).toFixed(1)}px) brightness(${1 - 0.22 * lifting})`;
  g.translate(540, lerp(960, 860, zoom > 1 ? clamp01(zoom - 1) : 0)); g.scale(zoom, zoom); g.translate(-px, -py); // close up, the point of interest sits above the captions
  if (zoom < 1.6) { g.save(); g.globalAlpha *= clamp01(1 - (zoom - 1) * 9) * (1 - lifting); drawTitle(); g.restore(); }
  if (k.a > 0) at(g, 540, r.y + r.h / 2, -0.018 * clamp01(2 - zoom) + 0.08 * k.lift, k.s, () => {
    g.globalAlpha *= k.a; const q = { ...r, x: -r.w / 2, y: -r.h / 2 };
    print(g, pic, q, crop, s.here ? 1 : since(t, s.at + 0.22, 0.25));
    for (const m of s.pen ?? []) mark(g, m, inBox(m.box, crop, q), t, 13 / zoom ** 0.75);
  });
  g.restore();
  // pieces of the picture come off it toward us
  s.lift?.forEach((l, i) => {
    const p = since(t, l.at, 0.5); if (p <= 0) return;
    const e = outExpo(p), a = inBox(l.crop, crop, r), ar = pic ? (l.crop[2] * pic.w) / (l.crop[3] * pic.h) : 1.5, tw = 610, th = tw / ar, slot = { x: [470, 620, 470][i % 3], y: [390, 800, 1225][i % 3] };
    const cw = lerp(a.w, tw, e), ch = lerp(a.h, th, e);
    at(g, lerp(a.x + a.w / 2, slot.x, e), lerp(a.y + a.h / 2, slot.y, e), [-0.06, 0.045, -0.03][i % 3] * e, 1, () => { g.globalAlpha *= clamp01(p * 6); shadow(g, 70 * e, 34 * e, 0.45); g.fillStyle = '#FFF'; g.fillRect(-cw / 2, -ch / 2, cw, ch); clear(g); cover(g, pic, { x: -cw / 2, y: -ch / 2, w: cw, h: ch }, l.crop); });
  });
}

/** What the scene puts behind the captions. speaker draws him over a rectangle (the photo on the desk). */
export function drawSceneBase(g: C, W: number, H: number, s: Scene, t: number, start: number, pics: Pics, paper: () => void, speaker: (r: R) => void, theme: Theme | null = null) {
  TH = theme; paper();
  // in wide and square shapes a graphic fills the height above the captions; the paper desk keeps its whole layout
  const tall = H / W > 1.5 || !s.graphic, k = tall ? Math.min(W / 1080, H / 1920) : Math.min(W / 1080, (H * 0.8) / 1260);
  g.save(); g.translate((W - 1080 * k) / 2, tall ? (H - 1920 * k) / 2 : H * 0.4 - 820 * k); g.scale(k, k);
  const title = () => {
    if (!s.title) return;
    const lines = s.title.lines, size = fitSize(g, lines, s.title.hand ? 128 : 112, 960, s.title.hand), y0 = s.desk ? 890 : 262;
    lines.forEach((l, i) => titleLine(g, l, 540, y0 + i * size * (s.title!.hand ? 0.92 : 1.12), size, s.picture?.here && l.at <= start + 0.05 ? t + 9 : t, { align: 'center', ink: s.title!.hand ? RED : INK, hand: s.title!.hand })); // a title already on the desk doesn't come in again
  };
  if (s.picture) picture(g, s.picture, t, pics, title);
  if (s.desk) {
    const e = outExpo(since(t, start, 0.5));
    at(g, 540, lerp(-520, 400, e), -0.03, 1, () => {
      shadow(g, 60, 28, 0.3); g.fillStyle = '#FFF'; g.fillRect(-310, -310, 620, 690); clear(g);
      g.save(); g.beginPath(); g.rect(-272, -272, 544, 544); g.clip(); speaker({ x: -272, y: -272, w: 544, h: 544 }); g.restore(); tape(g, 0, -312, 0.05);
    });
    s.desk.pics.forEach((p, i) => {
      const q = outExpo(since(t, p.at, 0.55)); if (q <= 0) return;
      const pic = pics[p.pic], crop: Box = p.crop ?? [0, 0, 1, 1], side = i % 2 ? 1 : -1, w = 440, h = pic ? (w * crop[3] * pic.h) / (crop[2] * pic.w) : 300;
      at(g, 540 + side * lerp(1000, 246, q), 1290 + i * 26, side * 0.055, 1, () => print(g, pic, { x: -w / 2, y: -h / 2, w, h }, crop, 0));
    });
    title();
  }
  if (s.phone) phone(g, s.phone, t, start, pics);
  if (s.notes) notes(g, s.notes, t);
  if (s.graphic && theme) drawGraphic(g, theme, s.graphic, t, start, H / W > 1.5, isFeed(W, H));
  if (!s.picture && !s.desk) title();
  g.restore();
}

/** What goes over the speaker or a clip: the fade, titles, the tag and the comment box. chin: where his face ends (px); a title stays under it. */
export function drawSceneOver(g: C, W: number, H: number, s: Scene, t: number, start: number, theme: Theme | null = null, chin = 0) {
  TH = theme;
  if (s.on === 'page') return;
  if (s.dim) { g.fillStyle = `rgba(0,0,0,${s.dim * outExpo(since(t, start, 0.3))})`; g.fillRect(0, 0, W, H); }
  const first = s.title ? Math.min(...s.title.lines.map((l) => l.at)) : undefined;
  if (first != null) {
    const a = 0.8 * outExpo(since(t, first - 0.1, 0.4)), f = g.createLinearGradient(0, H * 0.4, 0, H);
    for (let i = 0; i <= 8; i++) { const p = i / 8; f.addColorStop(p, `rgba(0,0,0,${a * p * p * (3 - 2 * p)})`); }
    g.fillStyle = f; g.fillRect(0, H * 0.4, W, H * 0.6);
  }
  // wide video: titles and the comment box are drawn larger and sit on the line above the captions; the tag goes to the corner
  // 4:5: drawn at nearly the full width, the last title line just above the captions
  const wide = W > H, feed = isFeed(W, H), k = wide ? (H / 1080) * 0.74 : feed ? (W / 1080) * 0.92 : Math.min(W / 1080, H / 1920), ty = wide ? H * 0.735 - 1440 * k : feed ? H * 0.8 - 1440 * k : (H - 1920 * k) / 2;
  g.save(); g.translate((W - 1080 * k) / 2, ty); g.scale(k, k);
  if (s.title) {
    const mid = s.title.pos === 'middle', last = H / W > 1.5 ? 1404 : 1440;
    if (wide) { // 16:9: one centred line, the title's own lines side by side, so each keeps its moment and its highlighter
      const ls = s.title.lines, size = fitSize(g, oneLine(ls), mid ? 190 : 124, (W * 0.86) / k), space = size * 0.28;
      headFont(g, size); const ws = ls.map((l) => g.measureText(l.text).width); resetTracking(g);
      let x = 540 - (ws.reduce((a, b) => a + b, 0) + space * (ls.length - 1)) / 2;
      ls.forEach((l, i) => { titleLine(g, l, x, last, size, t, { align: 'left', ink: '#FFF' }); x += ws[i] + space; });
    } else {
      const lines = feed ? twoLines(s.title.lines) : s.title.lines, room = chin ? (last - ((chin - ty) / k + 24)) / (lines.length * (mid ? 1.1 : 1.16)) : Infinity, size = Math.min(fitSize(g, lines, mid ? 190 : 124, 940), Math.max(56, room)), gap = size * (mid ? 1.1 : 1.16);
      lines.forEach((l, i) => titleLine(g, l, mid ? 540 : 70, last - (lines.length - 1 - i) * gap, size, t, { align: mid ? 'center' : 'left', ink: '#FFF' }));
    }
  }
  if (s.tag) {
    const p = since(t, s.tag.at, 0.34);
    if (p > 0) { const q = slap(p); at(g, wide ? (W * 0.84 - (W - 1080 * k) / 2) / k : 856, wide || feed ? (H * 0.17 - ty) / k : 205, 0.09 + 0.1 * q.lift, q.s, () => {
      g.globalAlpha *= q.a; font(g, HAND, 700, 104); const w = g.measureText(s.tag!.text).width + 96;
      shadow(g, 40, 18, 0.4); g.fillStyle = '#FFF'; g.fillRect(-w / 2, -84, w, 168); clear(g); g.fillStyle = INK; g.fillText(s.tag!.text, -w / 2 + 48, 34); tape(g, 0, -86, -0.07, 170, 48);
    }); }
  }
  if (s.comment) {
    const c = s.comment, e = outExpo(since(t, start, 0.5)), done = t >= c.send, pop = since(t, c.send, 0.3);
    const text = c.text.text.slice(0, Math.round(c.text.text.length * since(t, c.text.at, Math.max(0.05, c.text.to - c.text.at))));
    g.save(); g.translate(0, (1 - e) * 500); g.globalAlpha *= e;
    if (c.sub) { const q = outExpo(since(t, c.sub.at, 0.5)); if (q > 0) { g.save(); g.globalAlpha *= q; font(g, HAND, 700, 82); let z = g.measureText(c.sub.text).width; z = z > 940 ? 940 / z : 1; font(g, HAND, 700, 82 * z); g.fillStyle = '#FFF'; shadow(g, 18, 2, 0.8); g.fillText(c.sub.text, 540 - g.measureText(c.sub.text).width / 2, 1146 + (1 - q) * 30); clear(g); g.restore(); } }
    at(g, 540, 1338, 0, 1 + 0.035 * Math.sin(Math.PI * pop), () => {
      shadow(g, 70, 30, 0.45); g.fillStyle = '#FFF'; rr(g, -460, -140, 920, 280, 56); g.fill(); clear(g);
      font(g, UI, 500, 38); g.fillStyle = '#8B8B8B'; g.fillText(c.hint, -404, -72);
      font(g, HEAD, 900, 118, -10); g.fillStyle = INK; g.fillText(text, -408, 72); const w = g.measureText(text).width; resetTracking(g);
      if (!done && Math.floor(t * 2.4) % 2 === 0) g.fillRect(-400 + w, -22, 6, 100);
      const bw = 210; at(g, 324, 34, 0, 1 - 0.08 * Math.sin(Math.PI * since(t, c.send - 0.1, 0.25)), () => { g.fillStyle = text ? RED : '#E4E1D8'; rr(g, -bw / 2, -48, bw, 96, 48); g.fill(); font(g, UI, 700, 42); g.fillStyle = text ? '#FFF' : '#A5A196'; const l = done ? 'Sent' : c.button; g.fillText(l, -g.measureText(l).width / 2, 15); });
    });
    g.restore();
  }
  g.restore();
}
