// Style effects (from the Pinterest study): page textures, frames over the footage, pops and tags.
// Pure functions of time, so the preview and the export match. Still textures are drawn once and kept.
import type { Pack } from './packs';
import type { Edit, Shot } from './style';
import { rng, hashStr } from './style.ts';
import { drawIcon, iconForText } from './icons.ts';
import { setText, resetTracking, hexA, lum } from './text.ts';
import { clamp01, outExpo, popIn } from './ease.ts';
import { FILLER } from './mixed.ts';

export type FxId = 'grid' | 'paper' | 'window' | 'leaves' | 'shapes' | 'glow' | 'rec' | 'bars' | 'film' | 'vignette' | 'icons' | 'chips' | 'wave' | 'ticker' | 'circle' | 'neon' | 'name' | 'cta';
export interface FxText { name?: string; cta?: string }
export const FX: { id: FxId; name: string; kind: 'Page' | 'Footage' | 'Moments' | 'Tags'; note: string }[] = [
  { id: 'grid', name: 'Grid paper', kind: 'Page', note: 'Thin grid lines on design pages' },
  { id: 'paper', name: 'Paper', kind: 'Page', note: 'Paper fibres on design pages' },
  { id: 'window', name: 'Window light', kind: 'Page', note: 'Soft window shadow across the page' },
  { id: 'leaves', name: 'Leaf shadow', kind: 'Page', note: 'Swaying leaves in two corners' },
  { id: 'shapes', name: 'Corner shapes', kind: 'Page', note: 'Solid petal shapes in two corners' },
  { id: 'glow', name: 'Glow', kind: 'Page', note: 'Accent light behind the page' },
  { id: 'rec', name: 'REC frame', kind: 'Footage', note: 'Camera viewfinder over the speaker' },
  { id: 'bars', name: 'Side bars', kind: 'Footage', note: 'Accent bars slide in at both sides' },
  { id: 'film', name: 'Film border', kind: 'Footage', note: 'Film edge with sprocket holes' },
  { id: 'vignette', name: 'Dark edges', kind: 'Footage', note: 'Darker corners, eyes on the speaker' },
  { id: 'icons', name: 'Icon pops', kind: 'Moments', note: 'An icon for what is being said' },
  { id: 'chips', name: 'Chips', kind: 'Moments', note: 'Key words as stacked pills' },
  { id: 'wave', name: 'Sound wave', kind: 'Moments', note: 'Bars that move while you speak' },
  { id: 'ticker', name: 'Ticker', kind: 'Moments', note: 'Key words running along the top' },
  { id: 'circle', name: 'Drawn circle', kind: 'Moments', note: 'Hand-drawn circle on the key word (poster scenes)' },
  { id: 'neon', name: 'Text glow', kind: 'Moments', note: 'Key word glows (Mixed captions and poster scenes)' },
  { id: 'name', name: 'Name tag', kind: 'Tags', note: 'Your name after the opening' },
  { id: 'cta', name: 'End button', kind: 'Tags', note: 'A button over the last seconds' },
];
export const isFx = (x: unknown): x is FxId => FX.some((f) => f.id === x);

const tex = new Map<string, HTMLCanvasElement>();
function still(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const id = `${key}|${w}x${h}`;
  let c = tex.get(id);
  if (!c) {
    if (tex.size > 40) tex.clear();
    c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    draw(c.getContext('2d')!);
    tex.set(id, c);
  }
  return c;
}

/** Textures on a full-frame design page, straight after its background. */
export function drawPageFx(ctx: CanvasRenderingContext2D, W: number, H: number, pack: Pack, fx: readonly FxId[], t: number) {
  const on = (f: FxId) => fx.includes(f);
  const m = Math.min(W, H), dark = lum(pack.bg) < 0.22;
  ctx.save();
  if (on('glow')) {
    const a = (dark ? 0.34 : 0.22) + 0.05 * Math.sin(t * 1.1);
    const g = ctx.createRadialGradient(W * (0.5 + 0.06 * Math.sin(t * 0.4)), H * 0.3, 0, W * 0.5, H * 0.3, Math.max(W, H) * 0.62);
    g.addColorStop(0, hexA(pack.accent, a)); g.addColorStop(1, hexA(pack.accent, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  if (on('grid')) ctx.drawImage(still('grid' + pack.ink, W, H, (g) => {
    g.strokeStyle = hexA(pack.ink, dark ? 0.1 : 0.09); g.lineWidth = Math.max(1, m / 900);
    const s = m / 15;
    g.beginPath();
    for (let x = (W % s) / 2; x < W; x += s) { g.moveTo(x, 0); g.lineTo(x, H); }
    for (let y = (H % s) / 2; y < H; y += s) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();
  }), 0, 0);
  if (on('paper')) ctx.drawImage(still('paper' + dark, W, H, (g) => {
    const r = rng(7), n = Math.round((W * H) / 900);
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = r() * H, L = (2 + r() * 12) * (m / 1080), a = r() * Math.PI * 2;
      g.strokeStyle = r() < 0.5 ? `rgba(0,0,0,${0.02 + r() * 0.07})` : `rgba(255,255,255,${0.03 + r() * 0.1})`;
      g.lineWidth = m / 1080;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * L, y + Math.sin(a) * L, x + Math.cos(a + 0.7) * L * 1.6, y + Math.sin(a + 0.7) * L * 1.6); g.stroke();
    }
  }), 0, 0);
  if (on('window')) {
    const pad = m * 0.12;
    ctx.drawImage(still('window' + dark, W + 2 * pad, H + 2 * pad, (g) => {
      g.fillStyle = `rgba(0,0,0,${dark ? 0.28 : 0.13})`; g.fillRect(0, 0, W + 2 * pad, H + 2 * pad);
      g.globalCompositeOperation = 'destination-out';
      g.filter = `blur(${Math.round(m * 0.018)}px)`;
      g.transform(1, -0.18, 0.42, 1, -W * 0.12, H * 0.16);
      const pw = m * 0.3, ph = m * 0.42, gap = m * 0.045;
      for (let i = 0; i < 2; i++) for (let j = 0; j < 4; j++) g.fillRect(W * 0.18 + i * (pw + gap), j * (ph + gap), pw, ph);
    }), -pad + Math.sin(t * 0.35) * pad * 0.5, -pad + Math.cos(t * 0.28) * pad * 0.3);
  }
  if (on('leaves')) {
    const s = m * 0.62;
    const sprig = still('leaves' + pack.ink, s, s, (g) => {
      g.filter = `blur(${Math.max(1, m * 0.004)}px)`;
      g.strokeStyle = g.fillStyle = hexA(pack.ink, 0.22);
      g.lineWidth = m * 0.005;
      g.beginPath(); g.moveTo(0, s * 0.1); g.quadraticCurveTo(s * 0.45, s * 0.2, s * 0.82, s * 0.78); g.stroke();
      for (let i = 1; i <= 8; i++) {
        const q = i / 9, x = 2 * (1 - q) * q * s * 0.45 + q * q * s * 0.82, y = (1 - q) * (1 - q) * s * 0.1 + 2 * (1 - q) * q * s * 0.2 + q * q * s * 0.78;
        for (const side of [-1, 1]) { g.save(); g.translate(x, y); g.rotate(0.5 + q * 0.6 + side * 0.95); g.beginPath(); g.ellipse(s * 0.1, 0, s * 0.11 * (1.1 - q * 0.5), s * 0.034, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
      }
    });
    for (const c of [0, 1]) { ctx.save(); if (c) { ctx.translate(W, H); ctx.rotate(Math.PI); } ctx.rotate(0.035 * Math.sin(t * 0.8 + c)); ctx.drawImage(sprig, -m * 0.03, -m * 0.03); ctx.restore(); }
  }
  if (on('shapes')) {
    const p = outExpo(clamp01(t / 0.9));
    ctx.fillStyle = pack.ink;
    for (const c of [0, 1]) {
      ctx.save();
      ctx.translate(c ? W : 0, c ? 0 : H);
      ctx.rotate((c ? 0.4 : 0) + 0.05 * Math.sin(t * 0.5 + c * 2));
      const R = m * 0.21 * p;
      for (let i = 0; i < 4; i++) { ctx.rotate(Math.PI / 4); ctx.beginPath(); ctx.ellipse(0, 0, R, R * 0.3, 0, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
    }
  }
  ctx.restore();
}

export interface FxFrame {
  t: number; lt: number; dur: number; edit: Edit; shot: Shot; pack: Pack; text?: FxText;
  /** The speaker or B-roll fills the frame (no design page showing). */
  footage: boolean;
  /** The face in the frame, 0-1: pops go to the other side. */
  faceX: number;
  mixed?: boolean;
  /** Tag places on a card, phone or before / after page (layouts.ts pageTags). */
  page?: { cta: { x: number; y: number }; name: { x: number; y: number } };
}
const ink = (bg: string) => (lum(bg) > 0.35 ? '#111111' : '#FFFFFF');
const pill = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = h / 2) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
export const chipWords = (text: string): string[] => [...new Set(text.split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}%$₹]/gu, '')).filter((w) => w.length > 3 && !FILLER.test(w)).map((w) => w[0].toUpperCase() + w.slice(1)))].slice(0, 3);
/** How loud the bars are at t: full while a word is spoken, low in the gaps. From the word times, not the audio itself. */
export const speaking = (edit: Edit, t: number): number => {
  for (const c of edit.caps) if (t >= c.outS - 0.1 && t <= c.outE) for (const w of c.words) if (t >= w.s - 0.05 && t <= w.e + 0.08) return 1;
  return 0.18;
};

/** Everything that sits on top of the picture, under the captions. */
export function drawOverFx(ctx: CanvasRenderingContext2D, W: number, H: number, fx: readonly FxId[], f: FxFrame) {
  const on = (x: FxId) => fx.includes(x);
  const { t, lt, dur, pack, edit, shot } = f;
  const m = Math.min(W, H), k = m / 1080, wide = W > H, tall = H / W > 1.5;
  ctx.save();
  if (f.footage) {
    if (on('vignette')) {
      const g = ctx.createRadialGradient(W / 2, H * 0.45, m * 0.35, W / 2, H * 0.5, Math.hypot(W, H) * 0.56);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.72)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (on('bars')) {
      const p = outExpo(clamp01(lt / 0.45)), bw = W * 0.045;
      ctx.fillStyle = pack.accent;
      ctx.fillRect(0, 0, bw, H * p); ctx.fillRect(W - bw, H * (1 - p), bw, H * p);
    }
    if (on('film')) {
      const b = 46 * k;
      ctx.drawImage(still('film', W, H, (g) => {
        g.fillStyle = '#0A0A0A'; g.fillRect(0, 0, W, H);
        g.globalCompositeOperation = 'destination-out';
        g.beginPath(); g.roundRect(b * 1.9, b * 0.7, W - b * 3.8, H - b * 1.4, 20 * k); g.fill();
        for (let y = b * 0.6; y < H; y += b * 1.5) { for (const x of [b * 0.5, W - b * 1.2]) { g.beginPath(); g.roundRect(x, y, b * 0.7, b * 0.85, 6 * k); g.fill(); } }
      }), 0, 0);
      setText(ctx, { font: 'JetBrains Mono', weight: 700, tracking: 160 }, 17 * k);
      ctx.fillStyle = '#E8A33D'; ctx.textBaseline = 'middle';
      ctx.save(); ctx.translate(b * 1.56, H * 0.5); ctx.rotate(-Math.PI / 2); ctx.fillText('SAFETY FILM  400', 0, 0); ctx.fillText(`▸ ${Math.floor(t) + 1}A`, H * 0.3, 0); ctx.restore();
      resetTracking(ctx);
    }
    if (on('rec')) {
      const p = 54 * k, L = 74 * k;
      ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 4 * k;
      for (const [x, y, sx, sy] of [[p, p, 1, 1], [W - p, p, -1, 1], [p, H - p, 1, -1], [W - p, H - p, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x + sx * L, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * L); ctx.stroke(); }
      setText(ctx, { font: 'JetBrains Mono', weight: 700 }, 30 * k);
      ctx.textBaseline = 'middle'; ctx.fillStyle = '#FFFFFF';
      if (t % 1 < 0.6) { ctx.fillStyle = '#FF3B30'; ctx.beginPath(); ctx.arc(p + 40 * k, p + 46 * k, 11 * k, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#FFFFFF'; }
      ctx.fillText('REC', p + 64 * k, p + 47 * k);
      const two = (n: number) => String(Math.floor(n)).padStart(2, '0');
      ctx.textAlign = 'right'; ctx.fillText(`00:${two(t / 60)}:${two(t % 60)}:${two((t % 1) * 30)}`, W - p - 28 * k, p + 47 * k); ctx.textAlign = 'left';
    }
    const pops = !shot.mg && !shot.behind && shot.outS >= edit.hookEnd - 1e-3 && dur > 1.2;
    const leave = clamp01((dur - lt) / 0.22);
    const icon = pops && on('icons') ? iconForText(shot.text, '') : '';
    if (icon) {
      const p = popIn(clamp01((lt - 0.25) / 0.6)) * leave, s = 168 * k;
      const x = W * (f.faceX > 0.5 ? (wide ? 0.2 : 0.17) : (wide ? 0.8 : 0.83)), y = H * (tall ? 0.2 : 0.24) + Math.sin(t * 2) * 6 * k;
      if (p > 0.01) {
        ctx.save();
        ctx.translate(x, y); ctx.scale(p, p); ctx.rotate(0.06 * Math.sin(t * 1.4));
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 30 * k; ctx.shadowOffsetY = 12 * k; ctx.fillStyle = pack.accent; pill(ctx, -s / 2, -s / 2, s, s, s * 0.26); ctx.fill(); ctx.restore();
        drawIcon(ctx, icon, -s * 0.29, -s * 0.29, s * 0.58, ink(pack.accent), outExpo(clamp01((lt - 0.4) / 0.6)), 2.2);
        ctx.restore();
      }
    } else if (pops && on('chips') && hashStr(shot.key) % 2 === 0) {
      const ws = chipWords(shot.text), h = 74 * k;
      setText(ctx, { font: 'Manrope', weight: 700 }, 34 * k);
      ctx.textBaseline = 'middle';
      ws.forEach((w, i) => {
        const p = popIn(clamp01((lt - 0.2 - i * 0.22) / 0.55)) * leave;
        if (p <= 0.01) return;
        const cw = ctx.measureText(w).width + 100 * k, x = (f.faceX > 0.5 ? W * 0.07 : W * 0.93 - cw) , y = H * (tall ? 0.1 : 0.08) + i * h * 1.22;
        ctx.save();
        ctx.globalAlpha *= clamp01(p); ctx.translate(x + cw / 2, y + h / 2 + (1 - p) * 30 * k); ctx.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p); ctx.translate(-cw / 2, -h / 2);
        ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.28)'; ctx.shadowBlur = 24 * k; ctx.shadowOffsetY = 8 * k; ctx.fillStyle = 'rgba(255,255,255,0.94)'; pill(ctx, 0, 0, cw, h); ctx.fill(); ctx.restore();
        ctx.fillStyle = pack.accent; ctx.beginPath(); ctx.arc(36 * k, h / 2, 12 * k, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#141414'; ctx.fillText(w, 62 * k, h / 2 + 2 * k);
        ctx.restore();
      });
    }
  }
  if (on('ticker')) {
    const h = 46 * k, kws = edit.shots.map((s) => s.kw).filter(Boolean).slice(0, 14);
    const line = (kws.length ? kws : [pack.subject]).map((w) => w.toUpperCase()).join('   •   ') + '   •   ';
    ctx.fillStyle = 'rgba(0,0,0,0.62)'; ctx.fillRect(0, 0, W, h);
    setText(ctx, { font: 'JetBrains Mono', weight: 700 }, 22 * k);
    ctx.textBaseline = 'middle'; ctx.fillStyle = lum(pack.accent) > 0.16 ? pack.accent : '#FFFFFF';
    const lw = Math.max(1, ctx.measureText(line).width);
    for (let x = -((t * 90 * k) % lw); x < W; x += lw) ctx.fillText(line, x, h / 2 + k);
  }
  const ctaAt = Math.max(edit.hookEnd, edit.duration - 3.6);
  if (on('wave') && !(on('cta') && t >= ctaAt) && !(f.page && !tall)) { // the end button takes its place
    const n = wide ? 64 : 40, w = W * (wide ? 0.4 : 0.62), bw = w / n, y = H * (wide ? 0.95 : f.page ? 0.962 : 0.935), amp = (wide ? 30 : 46) * k, loud = speaking(edit, t);
    ctx.fillStyle = f.footage && lum(pack.accent) < 0.16 ? '#FFFFFF' : pack.accent;
    for (let i = 0; i < n; i++) {
      const shape = Math.sin((i / (n - 1)) * Math.PI), v = 0.5 + 0.5 * Math.sin(i * 1.7 + t * 11) * Math.sin(i * 0.63 - t * 7);
      const h = Math.max(bw * 0.5, amp * 2 * shape * v * loud);
      pill(ctx, W / 2 - w / 2 + i * bw, y - h / 2, bw * 0.56, h, bw * 0.28); ctx.fill();
    }
  }
  const name = f.text?.name?.trim();
  if (on('name') && name) {
    const s0 = edit.hookEnd + 0.1, a = outExpo(clamp01((t - s0) / 0.5)) * clamp01((s0 + 4.5 - t) / 0.35);
    if (a > 0) {
      const [big, small] = name.split('/').map((x) => x.trim());
      const x = f.page?.name.x ?? W * 0.07, y = f.page?.name.y ?? H * (tall ? (f.mixed ? 0.8 : 0.64) : 0.66);
      ctx.save();
      ctx.globalAlpha *= a; ctx.translate((1 - a) * -60 * k, 0);
      setText(ctx, { font: 'Manrope', weight: 800 }, 46 * k);
      const w = ctx.measureText(big).width;
      ctx.fillStyle = pack.accent; pill(ctx, x, y, w + 56 * k, 78 * k, 14 * k); ctx.fill();
      ctx.fillStyle = ink(pack.accent); ctx.textBaseline = 'middle'; ctx.fillText(big, x + 28 * k, y + 41 * k);
      if (small) { setText(ctx, { font: 'Instrument Serif', weight: 400, italic: true }, 42 * k); const w2 = ctx.measureText(small).width; ctx.fillStyle = 'rgba(255,255,255,0.95)'; pill(ctx, x, y + 84 * k, w2 + 48 * k, 62 * k, 12 * k); ctx.fill(); ctx.fillStyle = '#141414'; ctx.fillText(small, x + 24 * k, y + 116 * k); }
      ctx.restore();
    }
  }
  if (on('cta')) {
    const p = popIn(clamp01((t - ctaAt) / 0.6));
    if (p > 0) {
      const txt = f.text?.cta?.trim() || 'Follow for more';
      let size = 44 * k;
      setText(ctx, { font: 'Manrope', weight: 800 }, size);
      const max = W * (f.page && wide ? 0.36 : 0.78), tw = ctx.measureText(txt).width;
      if (tw > max) { size *= max / tw; setText(ctx, { font: 'Manrope', weight: 800 }, size); }
      const w = ctx.measureText(txt).width + 110 * k, h = (f.page ? 84 : 100) * k, z = p * (1 + 0.025 * Math.sin(t * 5));
      ctx.save();
      ctx.translate(f.page?.cta.x ?? W / 2, f.page?.cta.y ?? H * (wide ? 0.952 : 0.895)); ctx.scale(z, z);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 30 * k; ctx.shadowOffsetY = 10 * k; ctx.fillStyle = pack.accent; pill(ctx, -w / 2, -h / 2, w, h); ctx.fill(); ctx.restore();
      ctx.fillStyle = ink(pack.accent); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, 0, 3 * k);
      ctx.restore();
    }
  }
  resetTracking(ctx);
  ctx.restore();
}
