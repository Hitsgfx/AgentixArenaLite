// Poster scene: a full-screen designed page that follows the voice, with nobody on camera.
// The words being spoken are the picture: one phrase at a time in mixed type, with a hero that fits what is said.
import type { Edit, Shot, Word } from './style';
import { hashStr } from './style.ts';
import type { FxId } from './fx.ts';
import { chipWords } from './fx.ts';
import { drawMixed, mixFonts, mixLayout, phrases, type MixStyle } from './mixed.ts';
import { countUp } from './kinetic.ts';
import { iconBadge, type Typo } from './mg.ts';
import { iconForText } from './icons.ts';
import { ready3D, render3DIcon } from './three3d.ts';
import { setText, resetTracking, hexA, lum } from './text.ts';
import { clamp01, outExpo, popIn } from './ease.ts';

export type PosterHero = 'number' | 'list' | 'object' | 'ghost' | 'plain';
/** What fills the page beside the words: a number counts up, a list becomes cards, otherwise it varies by scene. */
export function heroOf(shot: Pick<Shot, 'key' | 'mg' | 'text'>): PosterHero {
  if (shot.mg?.kind === 'stat') return 'number';
  if (shot.mg?.kind === 'list' && chipWords(shot.text).length > 1) return 'list';
  return (['object', 'ghost', 'object', 'plain'] as const)[hashStr(shot.key) % 4];
}
export const shotWords = (edit: Edit, shot: Shot): Word[] => edit.caps.flatMap((c) => c.words).filter((w) => w.s >= shot.outS - 1e-3 && w.s < shot.outE - 1e-3);

export function drawPoster(ctx: CanvasRenderingContext2D, W: number, H: number, edit: Edit, shot: Shot, T: Typo, fx: readonly FxId[], t: number) {
  const { pack } = T, lt = t - shot.outS, dur = shot.outE - shot.outS;
  const m = Math.min(W, H), k = m / 1080, wide = W > H, tall = H / W > 1.5;
  const hero = heroOf(shot);
  const leave = clamp01((dur - lt) / 0.25);
  const side = hero !== 'ghost' && hero !== 'plain';
  // Where the hero and the words go.
  const box = wide ? { x: W * 0.07, y: H * 0.18, w: W * 0.36, h: H * 0.64 } : { x: W * 0.12, y: H * (tall ? 0.15 : 0.1), w: W * 0.76, h: H * (tall ? 0.3 : 0.34) };
  const cx = wide && side ? W * 0.7 : W / 2, cy = wide ? H / 2 : side ? H * (tall ? 0.64 : 0.68) : H * 0.5;
  const maxW = wide && side ? W * 0.48 : W * 0.84;
  const st: MixStyle = { ...mixFonts(pack), keyColor: pack.accent, smallColor: pack.ink, glow: fx.includes('neon') ? pack.accent : undefined };

  ctx.save();
  ctx.globalAlpha *= leave;
  if (hero === 'number' && shot.mg?.kind === 'stat') {
    const txt = countUp(shot.mg.value, lt, dur);
    let size = box.h * 0.62;
    setText(ctx, st.key, size);
    const w = ctx.measureText(shot.mg.value).width;
    if (w > box.w) { size *= box.w / w; setText(ctx, st.key, size); }
    const by = box.y + box.h * 0.5 + size * 0.2;
    ctx.save();
    if (st.glow) { ctx.shadowColor = hexA(st.glow, 0.85); ctx.shadowBlur = 40 * k; }
    ctx.fillStyle = pack.accent; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha *= outExpo(clamp01(lt / 0.3));
    ctx.fillText(txt, box.x + box.w / 2, by);
    ctx.restore();
    resetTracking(ctx);
    // A line climbs under the number.
    const p = outExpo(clamp01((lt - 0.2) / Math.min(1.6, dur * 0.7))), ys = [0.05, 0.16, 0.12, 0.34, 0.3, 0.58, 0.72, 1], gx = box.x + box.w * 0.08, gw = box.w * 0.84, gy = box.y + box.h, gh = box.h * 0.34;
    const pt = (i: number): [number, number] => [gx + (gw * i) / (ys.length - 1), gy - gh * ys[i] * 0.9];
    ctx.save();
    ctx.beginPath(); ctx.rect(gx - 20 * k, gy - gh - 30 * k, (gw + 40 * k) * p, gh + 60 * k); ctx.clip();
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.beginPath(); ys.forEach((_, i) => (i ? ctx.lineTo(...pt(i)) : ctx.moveTo(...pt(0))));
    ctx.strokeStyle = pack.ink; ctx.lineWidth = 7 * k; ctx.stroke();
    ctx.lineTo(gx + gw, gy); ctx.lineTo(gx, gy); ctx.closePath(); ctx.fillStyle = hexA(pack.accent, 0.16); ctx.fill();
    ctx.restore();
    if (p > 0.97) { const [x, y] = pt(ys.length - 1); ctx.fillStyle = pack.accent; ctx.beginPath(); ctx.arc(x, y, (13 + 3 * Math.sin(t * 6)) * k, 0, Math.PI * 2); ctx.fill(); }
  } else if (hero === 'list') {
    const items = chipWords(shot.text), h = Math.min(box.h / 3 - 18 * k, 128 * k), w = Math.min(box.w, 760 * k);
    items.forEach((it, i) => {
      const p = popIn(clamp01((lt - 0.15 - i * 0.3) / 0.6));
      if (p <= 0.01) return;
      const x = box.x + (box.w - w) / 2, y = box.y + i * (h + 18 * k) + (1 - p) * 50 * k;
      ctx.save();
      ctx.globalAlpha *= clamp01(p);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.2)'; ctx.shadowBlur = 28 * k; ctx.shadowOffsetY = 10 * k; ctx.fillStyle = lum(pack.bg) < 0.22 ? pack.bg2 : '#FFFFFF'; ctx.beginPath(); ctx.roundRect(x, y, w, h, 24 * k); ctx.fill(); ctx.restore();
      iconBadge(ctx, iconForText(it, 'check'), x + h * 0.18, y + h * 0.18, h * 0.64, pack, lt - 0.2 - i * 0.3);
      setText(ctx, { font: 'Manrope', weight: 800 }, h * 0.36);
      ctx.fillStyle = lum(pack.bg) < 0.22 ? pack.ink : '#141414'; ctx.textBaseline = 'middle'; ctx.fillText(it, x + h * 1.05, y + h * 0.52);
      ctx.restore();
    });
  } else if (hero === 'object') {
    const icon = iconForText(shot.text, pack.icon), s = Math.min(box.w, box.h), x = box.x + (box.w - s) / 2, y = box.y + (box.h - s) / 2;
    // One shared 3D canvas for every scene: browsers allow only about 16 at once.
    const cv = ready3D() ? render3DIcon('poster', icon, pack.accent, Math.max(0, lt), Math.min(900, Math.round(s))) : null;
    const sh = ctx.createRadialGradient(0, 0, 1, 0, 0, s * 0.36);
    sh.addColorStop(0, 'rgba(0,0,0,0.3)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save(); ctx.translate(x + s / 2, y + s * 0.95); ctx.scale(1, 0.16); ctx.fillStyle = sh; ctx.fillRect(-s, -s, 2 * s, 2 * s); ctx.restore();
    if (cv) ctx.drawImage(cv, x, y, s, s); else iconBadge(ctx, icon, x + s * 0.18, y + s * 0.14 + Math.sin(t * 1.6) * 8 * k, s * 0.64, pack, lt);
  } else if (hero === 'ghost' && shot.kw) {
    let size = m * 0.6;
    setText(ctx, st.key, size);
    const w = ctx.measureText(shot.kw.toUpperCase()).width;
    if (w > W * 1.25) { size *= (W * 1.25) / w; setText(ctx, st.key, size); }
    ctx.save();
    ctx.globalAlpha *= 0.1 * outExpo(clamp01(lt / 0.8));
    ctx.fillStyle = pack.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(shot.kw.toUpperCase(), W / 2 + (0.5 - lt / Math.max(dur, 0.1)) * 60 * k, H * (wide ? 0.5 : 0.36));
    ctx.restore();
    resetTracking(ctx);
  }

  // The spoken phrase, one at a time.
  const ps = phrases(shotWords(edit, shot));
  let pi = 0;
  ps.forEach((p, i) => { if (t >= p[0].s - 0.12) pi = i; });
  const ph = ps[pi];
  if (ph) {
    const end = ps[pi + 1] ? ps[pi + 1][0].s - 0.12 : shot.outE, out = clamp01((end - t) / 0.16);
    const lay = mixLayout(ctx, ph.map((w) => w.w), st, maxW, (tall ? 250 : wide ? 170 : 190) * k, 58 * k, hero !== 'number', fx.includes('circle') ? 0.16 : 0);
    const push = 1 + 0.035 * clamp01((t - ph[0].s) / Math.max(0.4, end - ph[0].s));
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(push, push);
    drawMixed(ctx, lay, ph, t, st, k, out);
    const key = lay.lines.find((l) => l.key);
    if (key && fx.includes('circle')) {
      const p = outExpo(clamp01((t - ph[key.words[0].i].s - 0.2) / 0.7)) * Math.PI * 2.12;
      if (p > 0) {
        ctx.globalAlpha *= out; ctx.strokeStyle = pack.accent; ctx.lineWidth = 7 * k; ctx.lineCap = 'round';
        ctx.beginPath();
        for (let a = 0; a <= p; a += 0.08) { const r = 1 + 0.04 * Math.sin(a * 1.5) + a * 0.012; const x = Math.cos(a - 2.2) * (key.w / 2 + 46 * k) * r, y = key.y - key.size * 0.34 + Math.sin(a - 2.2) * key.size * 0.56 * r; if (a) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}
