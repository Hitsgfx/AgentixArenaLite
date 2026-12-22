// The set layouts (layouts.ts, site to select): what is drawn around, behind and over the speaker or the clip. renderFrame hands in the shot and
// a few tools; everything is made from the words said, in the look's own colours. Pure functions of the time.
import type { Shot } from './style';
import type { Pack } from './packs';
import type { Theme } from './smartdraw.ts';
import { box, card, dot, drawGraphic, fit, line, rr, since, tick } from './smartdraw.ts';
import { clipWindows, pageRects, stageRects, STAGE_LAYOUTS, type PageLayout, type StageLayout } from './layouts.ts';
import { chipWords } from './fx.ts';
import { mix } from './basebg.ts';
import { drawIcon, iconForText } from './icons.ts';
import { isRtl, resetTracking, setText } from './text.ts';
import { clamp01, inOut, lerp, outExpo, popIn } from './ease.ts';

type C = CanvasRenderingContext2D;
type R = { x: number; y: number; w: number; h: number };
export interface SetTools {
  W: number; H: number; k: number; t: number; lt: number; dur: number; shot: Shot; pack: Pack; T: Theme;
  /** The shot's title in an area; light: white, for footage and dark sets. */
  title: (area: R, light?: boolean) => void;
  /** The shot's clip (else the speaker, and always him with `him`) covering a rounded window. zoom > 1 is closer. */
  fill: (r: R & { r: number }, zoom?: number, him?: boolean) => void;
  hasClip: boolean;
  /** Premiere package: a see-through picture can't blur what is behind it, so a glass panel is darker instead. */
  flat?: boolean;
  /** The speaker full frame. */
  speaker: () => void;
  /** The speaker cut out, standing in a rect: draws him, or a rounded window with him when there is no cut-out. light 0..1 = how lit he is. */
  stand: (r: R, light?: number) => void;
}

const RED = '#E8432E', STEEL = '#CDCDCA';
/** Content words of a shot that its title does not already show, never empty. */
export function setWords(shot: Pick<Shot, 'text' | 'kw' | 'mg'>, subject: string): string[] {
  const list = shot.mg?.kind === 'list' ? shot.mg.items : [], used = shot.kw.toLowerCase();
  const all = [...list, ...chipWords(shot.text)].filter((w, i, a) => w && a.findIndex((x) => x.toLowerCase() === w.toLowerCase()) === i);
  const fresh = all.filter((w) => w.toLowerCase() !== used);
  return fresh.length ? fresh : all.length ? all : [shot.kw || subject];
}
/** The sentence in up to n even pieces, in order; every word is in exactly one. */
export function pieces(text: string, n: number): string[] {
  const ws = text.trim().split(/\s+/).filter(Boolean), m = Math.max(1, Math.min(n, Math.ceil(ws.length / 3)));
  return Array.from({ length: m }, (_, i) => ws.slice(Math.round((i * ws.length) / m), Math.round(((i + 1) * ws.length) / m)).join(' ')).filter(Boolean);
}
/** Two sides of a line. It splits at "but" or "instead"; off = the first side is really turned down, so it may be crossed out. */
export function sides(text: string): { a: string; b?: string; off: boolean } {
  const m = /^(.*?\S)[,.;]?\s+((?:but|instead|rather)\b.*)$/i.exec(text.trim()), two = m && m[1].split(/\s+/).length > 1 && m[2].split(/\s+/).length > 2 ? [m[1], m[2]] : null;
  const [a = '', b] = two ?? pieces(text, 2);
  return { a, b, off: !!b && (!!two || /\b(not|never|stop|avoid|no|\w+n['’]t)\b/i.test(a)) };
}
/** Down words turn the growth line round. */
export const goesDown = (text: string): boolean => /\b(los(e|es|ing|t)|drop(s|ped|ping)?|f[ae]ll(s|en|ing)?|declin\w*|crash\w*|shrink\w*|(go(es|ing)?|went|is|are|was) down)\b/i.test(text);

/** Draws a set and returns what goes on top of clips placed on the timeline (undefined = nothing). */
export function drawSet(g: C, kind: PageLayout | StageLayout, s: SetTools): (() => void) | undefined {
  const { W, H, k, t, lt, dur, shot, pack, T } = s, stage = (STAGE_LAYOUTS as readonly string[]).includes(kind);
  const S = stage ? stageRects(kind as StageLayout, W, H) : null, P = stage ? null : pageRects(kind as PageLayout, W, H);
  const wins = () => clipWindows(kind, W, H, lt, t);
  /** Draw in 1080-wide units inside a rect whose top-left becomes 0, 0. */
  const units = (r: R, f: (w: number, h: number) => void) => { g.save(); g.translate(r.x, r.y); g.scale(k, k); f(r.w / k, r.h / k); g.restore(); };
  const shadow = (r: R & { r: number }, fill: string) => { g.save(); g.shadowColor = 'rgba(0,0,0,0.34)'; g.shadowBlur = 46 * k; g.shadowOffsetY = 18 * k; box(g, r.x, r.y, r.w, r.h, r.r, fill); g.restore(); };
  const words = () => setWords(shot, pack.subject);
  /** A search typed and answered, where a clip could be. */
  const search = (r: R) => {
    const z = Math.min(r.w / 1060, r.h / 960), said = [shot.kw, words()[0]].filter((w, i, a) => w && a.indexOf(w) === i).join(' ').toLowerCase();
    g.save(); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip(); g.fillStyle = T.bg; g.fillRect(r.x, r.y, r.w, r.h);
    g.translate(r.x + r.w / 2, r.y + r.h / 2); g.scale(z, z); g.translate(-540, -905);
    drawGraphic(g, T, { kind: 'search', type: { text: said, at: 0.25, to: 1.05 }, send: 1.25 }, lt, 0); g.restore();
  };
  /** Dark behind a title over footage: from the top, or from the left in 16:9 when the title has that half. */
  const fadeTop = (h: number, a = 0.72, side = false) => { const gr = g.createLinearGradient(0, 0, side ? W * 0.62 : 0, side ? 0 : h); gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, W, side ? H : h); };
  const e = outExpo(clamp01(lt / 0.55));

  switch (kind) {
    case 'site': {
      const w = P!.win, body = wins()[0];
      s.title(P!.title);
      shadow({ ...w, r: 34 * k }, T.card);
      g.save(); rr(g, w.x, w.y, w.w, w.h, 34 * k); g.clip();
      if (s.hasClip) s.fill(body); else search(body);
      box(g, w.x, w.y, w.w, body.y - w.y, 0, T.line);
      units(w, (uw) => {
        ['#FF5F57', '#FEBC2E', '#28C840'].forEach((c, i) => dot(g, 40 + i * 32, 37, 10, c));
        box(g, 150, 15, uw - 190, 44, 22, T.card);
        fit(g, T, words()[0].toLowerCase(), 178, 37, uw - 260, 36, 28, T.soft, { left: true, body: true });
      });
      g.restore();
      return;
    }
    case 'laptop': {
      const r = wins()[0], w = P!.win, open = 1 - clamp01((r.w - w.w) / Math.max(1, W - w.w)), b = 20 * k;
      if (open > 0) {
        g.save(); g.globalAlpha *= open;
        shadow({ x: r.x - b, y: r.y - b, w: r.w + 2 * b, h: r.h + 2 * b, r: 26 * k }, '#17181B');
        const by = r.y + r.h + b, bw = r.w * 1.14, gr = g.createLinearGradient(0, by, 0, by + 30 * k); gr.addColorStop(0, '#F3F3F1'); gr.addColorStop(0.35, STEEL); gr.addColorStop(1, '#83837E');
        g.fillStyle = gr; g.beginPath(); g.roundRect(r.x + r.w / 2 - bw / 2, by, bw, 30 * k, [0, 0, 18 * k, 18 * k]); g.fill();
        box(g, r.x + r.w / 2 - 80 * k, by, 160 * k, 10 * k, 5 * k, '#95958F'); g.restore();
      }
      s.fill(r);
      return () => { if (open < 1) { g.save(); g.globalAlpha *= 1 - open; fadeTop(P!.title.y + P!.title.h * 1.5, W > H ? 0.85 : 0.72, W > H); g.restore(); } s.title(P!.title, open < 0.5); }; // through the screen, the title is over footage
    }
    case 'markup': {
      const r = wins()[0];
      s.title(P!.title); shadow(r, '#101010'); s.fill(r);
      return () => units(r, (w, h) => {
        const cx = w * 0.52, cy = h * 0.42, rx = Math.min(w * 0.3, 330), ry = Math.min(h * 0.24, 250), pen = (d: number, at: number) => inOut(clamp01((lt - at) / d));
        // a circle by hand: one and a bit turns, not quite closing on itself
        const n = 60, p = pen(0.7, 0.5), pts = Array.from({ length: Math.round(n * p) + 1 }, (_, i): [number, number] => { const a = -2.2 + (i / n) * 6.9, q = 1 + 0.05 * Math.sin(a * 2 + 1) + 0.05 * (i / n); return [cx + Math.cos(a) * rx * q, cy + Math.sin(a) * ry * q]; });
        if (p > 0) line(g, pts, 13, RED);
        const q = pen(0.5, 1.15); if (q <= 0) return;
        const a: [number, number] = [w * 0.13, h * 0.9], b: [number, number] = [cx - rx * 0.62, cy + ry * 1.12], mid: [number, number] = [w * 0.14, h * 0.7];
        const at = (z: number): [number, number] => [0, 1].map((i) => (1 - z) * (1 - z) * a[i] + 2 * z * (1 - z) * mid[i] + z * z * b[i]) as [number, number];
        g.save(); g.setLineDash([34, 26]); line(g, Array.from({ length: 25 }, (_, i) => at((i / 24) * q)), 11, RED); g.restore();
        if (q > 0.95) { const [x, y] = at(1), [x0, y0] = at(0.9), d = Math.atan2(y - y0, x - x0); line(g, [[x - 46 * Math.cos(d - 0.5), y - 46 * Math.sin(d - 0.5)], [x, y], [x - 46 * Math.cos(d + 0.5), y - 46 * Math.sin(d + 0.5)]], 11, RED); }
      });
    }
    case 'film': {
      const w = P!.win, edge = 62 * k, step = 58 * k, off = (t * 90 * k) % step;
      s.title(P!.title);
      g.fillStyle = '#0B0B0D'; g.fillRect(0, w.y - edge, W, w.h + 2 * edge);
      for (let x = -step + off; x < W + step; x += step) for (const y of [w.y - edge * 0.72, w.y + w.h + edge * 0.28]) box(g, x, y, 32 * k, edge * 0.44, 7 * k, 'rgba(255,255,255,0.2)');
      wins().forEach((r) => s.fill(r));
      return () => { // a light passes over the strip once
        const p = clamp01((lt - 0.35) / 1); if (p <= 0 || p >= 1) return;
        const x = lerp(-W * 0.3, W * 1.3, p), gr = g.createLinearGradient(x - W * 0.16, 0, x + W * 0.16, W * 0.06); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.28)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, w.y - edge, W, w.h + 2 * edge);
      };
    }
    case 'triptych': {
      const [a, b] = wins(), mid = { ...P!.win, r: a.r }, ws = words(), from = (r: typeof mid, i: number) => { const p = outExpo(clamp01((lt - i * 0.12) / 0.6)), wide = W > H; return { ...r, x: r.x + (wide ? 0 : (i % 2 ? 1 : -1) * W * (1 - p)), y: r.y + (wide ? (i % 2 ? 1 : -1) * H * (1 - p) : 0) }; };
      s.title(P!.title);
      const scene = (r: typeof mid, i: number, fill: string, ink: string) => {
        if (s.hasClip) return s.fill(from(r, i), i ? 1.5 : 1);
        const q = from(r, i); g.save(); rr(g, q.x, q.y, q.w, q.h, q.r); g.clip(); g.fillStyle = fill; g.fillRect(q.x, q.y, q.w, q.h);
        units(q, (w, h) => { const z = Math.min(h * 0.62, w * 0.42), side = w > h * 1.5; drawIcon(g, iconForText((i ? ws[1] ?? (shot.kw || ws[0]) : ws[0]), pack.icon), side ? w * 0.08 : (w - z) / 2, side ? (h - z) / 2 : h * 0.12, z, ink, outExpo(clamp01((lt - 0.3 - i * 0.15) / 0.8)), 1.6); fit(g, { ...T, upper: false }, (i ? ws[1] ?? (shot.kw || ws[0]) : ws[0]), side ? w * 0.7 : w / 2, side ? h / 2 : h * 0.8, side ? w * 0.5 : w * 0.86, h * 0.5, 104, ink); });
        g.restore();
      };
      scene(a, 0, T.accent, T.on); s.fill(from(mid, 1), 1.1, true); scene(b, 2, T.ink, T.bg);
      return;
    }
    case 'ticket': {
      const w = P!.win, ws = words();
      s.title(P!.title);
      units(w, (uw, uh) => {
        const cw = Math.min(uw, 860), h1 = Math.min(uh * 0.5, 430), h2 = Math.min(uh * 0.32, 250), cx = uw / 2, y0 = (uh - h1 - h2 - 60) / 2, p = popIn(clamp01((lt - 0.1) / 0.7));
        g.save(); g.translate(cx, y0 + h1 / 2 + Math.sin(t * 1.2) * 7); g.rotate(-0.045 * p); g.scale(0.8 + 0.2 * p, 0.8 + 0.2 * p); g.globalAlpha *= clamp01(p * 3);
        // the ticket: two bites out of its sides, a torn-off line of dots
        g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 50; g.shadowOffsetY = 22; g.fillStyle = T.accent; const X = cw / 2, Y = h1 / 2; g.beginPath(); g.moveTo(0, -Y); g.arcTo(X, -Y, X, 0, 34); g.arc(X, 0, 42, -Math.PI / 2, Math.PI / 2, true); g.arcTo(X, Y, 0, Y, 34); g.arcTo(-X, Y, -X, 0, 34); g.arc(-X, 0, 42, Math.PI / 2, -Math.PI / 2, true); g.arcTo(-X, -Y, 0, -Y, 34); g.closePath(); g.fill(); g.shadowColor = 'transparent';
        for (let y = -h1 / 2 + 34; y < h1 / 2 - 20; y += 36) dot(g, cw / 2 - 190, y, 6, mix(T.accent, T.on, 0.45));
        fit(g, T, pack.subject.toUpperCase(), -cw / 2 + 84, -h1 / 2 + 74, cw - 330, 50, 40, T.on, { left: true, body: true });
        fit(g, T, ws[0], -cw / 2 + 84, 40, cw - 330, h1 * 0.55, 190, T.on, { left: true });
        drawIcon(g, iconForText(shot.text, pack.icon), cw / 2 - 150, -52, 104, T.on, outExpo(clamp01((lt - 0.4) / 0.7)), 2); g.restore();
        const q = outExpo(clamp01((lt - 0.55) / 0.6)); if (q <= 0) return; // a card under it fills up as the shot runs
        g.save(); g.globalAlpha *= q; g.translate(0, 70 * (1 - q)); const x = cx - cw / 2, y = y0 + h1 + 60; card(g, T, x, y, cw, h2, 34);
        fit(g, T, ws[1] ?? shot.kw, x + 56, y + h2 * 0.36, cw - 112, h2 * 0.4, 84, T.ink, { left: true }); box(g, x + 56, y + h2 * 0.72, cw - 112, 22, 11, T.line); box(g, x + 56, y + h2 * 0.72, (cw - 112) * inOut(clamp01((lt - 0.7) / Math.max(0.6, dur - 1))), 22, 11, T.accent); g.restore();
      });
      return;
    }
    case 'rivals': {
      const w = P!.win, { a, b, off: no } = sides(shot.text), two = !!b;
      s.title(P!.title);
      units(w, (uw, uh) => {
        const h = Math.min(420, (uh - 50) / 2), y0 = (uh - (two ? 2 * h + 50 : h)) / 2, turn = Math.min(dur * 0.45, 1.6);
        [a || shot.kw, b].forEach((txt, i) => {
          if (!txt) return;
          const p = outExpo(clamp01((lt - (i ? turn : 0.1)) / 0.6)), last = i === 1 || !two, y = y0 + i * (h + 50); if (p <= 0) return;
          const off = !last && no ? inOut(clamp01((lt - turn) / 0.4)) : 0;
          g.save(); g.globalAlpha *= p * (1 - 0.35 * off); g.translate(0, 60 * (1 - p)); card(g, T, 0, y, uw, h, 40, T.card, last ? T.accent : T.line);
          drawIcon(g, last ? 'bulb' : no ? 'lock' : 'message', 52, y + h * 0.1, Math.min(76, h * 0.22), last ? T.accent : T.soft, p, 2); const ls = fit(g, { ...T, upper: false }, txt, 56, y + h * 0.64, uw - 112, h * 0.5, 92, last ? T.ink : T.soft, { left: true });
          if (off > 0) for (const l of ls) line(g, [[l.x, l.y], [l.x + l.w * off, l.y]], 9, RED);
          g.restore();
        });
      });
      return;
    }
    case 'climb': {
      const w = P!.win, down = goesDown(shot.text), hs = [0.28, 0.46, 0.68, 1];
      const gl = g.createRadialGradient(W * 0.7, H * 0.3, 0, W * 0.7, H * 0.3, Math.max(W, H) * 0.5); gl.addColorStop(0, T.accent); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.globalAlpha *= 0.22 + 0.05 * Math.sin(t); g.fillStyle = gl; g.fillRect(0, 0, W, H); g.restore();
      s.title(P!.title);
      units(w, (uw, uh) => { const gap = 28, bw = (uw - 3 * gap) / 4; (down ? [...hs].reverse() : hs).forEach((v, i) => { const p = popIn(clamp01((lt - 0.15 - i * 0.16) / 0.7)), h = Math.max(0, uh * v * 0.94 * p), x = i * (bw + gap); if (h <= 0) return; const gr = g.createLinearGradient(0, uh - h, 0, uh); gr.addColorStop(0, mix(T.accent, '#ffffff', 0.3)); gr.addColorStop(1, mix(T.accent, '#000000', 0.22)); g.fillStyle = gr; g.beginPath(); g.roundRect(x, uh - h, bw, h, [Math.min(24, h / 2), Math.min(24, h / 2), 0, 0]); g.fill(); }); });
      return;
    }
    case 'relay': {
      const w = P!.win, ws = words(), z = Math.min(w.w / 960, w.h / 920), b = Math.min(1.1, dur * 0.4);
      s.title(P!.title);
      g.save(); g.translate(w.x + w.w / 2, w.y + w.h / 2); g.scale(z, z); g.translate(-540, -745);
      drawGraphic(g, { ...T, upper: false }, { kind: 'flow', a: { text: ws[0], at: 0.1, icon: 'message' }, b: { text: shot.kw || ws.at(-1)!, at: b } }, lt, 0); g.restore();
      return;
    }
    case 'spotlight': {
      g.fillStyle = '#060606'; g.fillRect(0, 0, W, H);
      const cx = S!.win.x + S!.win.w / 2, on = inOut(clamp01((lt - 0.05) / 0.7)), top = 0.1 * S!.win.w, foot = 0.4 * S!.win.w, y1 = H * 0.8;
      const gr = g.createLinearGradient(0, 0, 0, y1); gr.addColorStop(0, `rgba(255,244,222,${0.42 * on})`); gr.addColorStop(1, 'rgba(255,244,222,0.02)');
      g.save(); g.filter = `blur(${(6 * k).toFixed(1)}px)`; g.fillStyle = gr; g.beginPath(); g.moveTo(cx - top, -20 * k); g.lineTo(cx + top, -20 * k); g.lineTo(cx + foot, y1); g.lineTo(cx - foot, y1); g.closePath(); g.fill(); g.restore();
      s.stand(S!.win, 0.22 + 0.78 * on);
      const fl = g.createLinearGradient(0, H * 0.55, 0, H); fl.addColorStop(0, 'rgba(6,6,6,0)'); fl.addColorStop(0.5, 'rgba(6,6,6,0.72)'); fl.addColorStop(1, '#060606'); g.fillStyle = fl; g.fillRect(0, H * 0.55, W, H * 0.45);
      return () => s.title(S!.title, true);
    }
    case 'orbit': {
      const w = S!.win, cx = w.x + w.w / 2, cy = w.y + w.h * 0.52, rx = w.w * 0.44, ry = w.h * 0.085, ws = words(), icons = [...new Set([iconForText(shot.text, pack.icon), ...ws.map((x) => iconForText(x, 'sparkline')), 'play', 'bot', 'code', 'message', 'wand', 'star'])].slice(0, 6);
      const ring = (front: boolean) => {
        g.save(); g.strokeStyle = T.accent; g.globalAlpha *= 0.55 * e; g.lineWidth = 4 * k; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, front ? 0 : Math.PI, front ? Math.PI : 2 * Math.PI); g.stroke(); g.restore();
        icons.forEach((ic, i) => {
          const a = t * 0.7 + (i * 2 * Math.PI) / icons.length, y = Math.sin(a), p = popIn(clamp01((lt - 0.1 - i * 0.07) / 0.5)); if (y > 0 !== front || p <= 0) return;
          const z = 104 * k * (0.84 + 0.2 * y) * p, x = cx + Math.cos(a) * rx, yy = cy + y * ry, fill = i % 2 ? '#FFFFFF' : T.accent;
          g.save(); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 22 * k; g.shadowOffsetY = 8 * k; box(g, x - z / 2, yy - z / 2, z, z, z * 0.24, fill); g.restore(); drawIcon(g, ic, x - z * 0.29, yy - z * 0.29, z * 0.58, i % 2 ? '#111111' : T.on, 1, 2.2);
        });
      };
      ring(false); s.stand(w); ring(true);
      return () => s.title(S!.title);
    }
    case 'halo': {
      const w = S!.win, cx = w.x + w.w / 2, cy = w.y + w.h * 0.36, r = Math.min(w.w * 0.4, w.h * 0.36) * (0.7 + 0.3 * popIn(clamp01(lt / 0.7)));
      const gl = g.createRadialGradient(cx, cy, r * 0.6, cx, cy, r * 1.7); gl.addColorStop(0, T.accent); gl.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.globalAlpha *= 0.4 * e; g.fillStyle = gl; g.fillRect(cx - r * 1.7, cy - r * 1.7, r * 3.4, r * 3.4); g.restore();
      const body = g.createRadialGradient(cx, cy, 0, cx, cy, r); body.addColorStop(0, mix(T.accent, '#000000', 0.55)); body.addColorStop(1, mix(T.accent, '#000000', 0.12)); g.save(); g.globalAlpha *= e; g.fillStyle = body; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill(); g.restore();
      g.strokeStyle = mix(T.accent, '#ffffff', 0.18); g.lineWidth = 9 * k; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, r + 26 * k, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * outExpo(clamp01((lt - 0.2) / 1))); g.stroke();
      s.stand(w);
      return () => s.title(S!.title);
    }
    case 'headlines': {
      const ls = pieces(shot.text, 3);
      s.title(S!.title);
      units(S!.art, (w, h) => {
        const gap = 18, ch = Math.min(150, (h - 2 * gap) / 3), y0 = (h - ls.length * ch - (ls.length - 1) * gap) / 2;
        ls.forEach((txt, i) => {
          const p = outExpo(clamp01((lt - 0.1 - i * 0.22) / 0.55)); if (p <= 0) return;
          const x = [0, 34, 8][i], y = y0 + i * (ch + gap), cw = w - 44;
          g.save(); g.globalAlpha *= p; g.translate(x + 60 * (1 - p), 0); g.save(); g.shadowColor = 'rgba(0,0,0,0.2)'; g.shadowBlur = 26; g.shadowOffsetY = 10; box(g, 0, y, cw, ch, 12, '#FFFFFF'); g.restore();
          setText(g, { font: pack.body, weight: 700, tracking: 160 }, 17); g.fillStyle = '#8A8A86'; g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillText(pack.subject.toUpperCase(), 30, y + ch * 0.3); resetTracking(g);
          let z = Math.min(58, ch * 0.44); for (; z > 20; z *= 0.94) { setText(g, { font: 'Instrument Serif', weight: 400, italic: true }, z); if (g.measureText(txt).width <= cw - 60) break; }
          const at = shot.kw ? txt.toLowerCase().indexOf(shot.kw.toLowerCase()) : -1;
          if (at >= 0) { const ww = g.measureText(txt.slice(at, at + shot.kw.length)).width, x0 = 30 + g.measureText(isRtl(txt) ? txt.slice(at + shot.kw.length) : txt.slice(0, at)).width; g.fillStyle = '#FFE14A'; g.fillRect(x0 - 5, y + ch * 0.8 - z * 0.8, (ww + 10) * inOut(clamp01((lt - 0.7 - i * 0.22) / 0.45)), z); }
          g.fillStyle = '#16161A'; g.fillText(txt, 30, y + ch * 0.8); g.restore();
        });
      });
      s.stand(S!.win);
      return;
    }
    case 'chart': {
      const down = goesDown(shot.text), ys = [0.1, 0.2, 0.16, 0.36, 0.42, 0.6, 0.7, 0.96];
      s.title(S!.title);
      units(S!.art, (w, h) => {
        const x0 = 20, y1 = h - 44, gw = w - 60, gh = y1 - 20, p = inOut(clamp01((lt - 0.25) / Math.min(1.6, dur * 0.6))), c = down ? RED : T.accent;
        g.save(); g.globalAlpha *= e; for (let i = 1; i < 6; i++) line(g, [[x0 + (gw * i) / 6, 20], [x0 + (gw * i) / 6, y1]], 2, T.line); for (let i = 0; i < 4; i++) line(g, [[x0, 20 + (gh * i) / 4], [x0 + gw, 20 + (gh * i) / 4]], 2, T.line); line(g, [[x0, 20], [x0, y1], [x0 + gw, y1]], 4, T.soft);
        setText(g, { font: pack.body, weight: 700, tracking: 120 }, 24); g.textBaseline = 'alphabetic'; g.fillStyle = T.soft; g.textAlign = 'left'; g.fillText('BEFORE', x0, h - 4); g.fillStyle = c; g.textAlign = 'right'; g.fillText('AFTER', x0 + gw, h - 4); g.textAlign = 'left'; resetTracking(g); g.restore();
        if (p <= 0) return;
        const pt = (i: number): [number, number] => [x0 + (gw * i) / (ys.length - 1), y1 - gh * (down ? 1.04 - ys[i] : ys[i])], f = p * (ys.length - 1), n = Math.min(ys.length - 2, Math.floor(f)), a = pt(n), b = pt(n + 1), tip: [number, number] = [lerp(a[0], b[0], f - n), lerp(a[1], b[1], f - n)], pts = [...Array.from({ length: n + 1 }, (_, i) => pt(i)), tip];
        g.save(); g.globalAlpha *= 0.16; g.fillStyle = c; g.beginPath(); g.moveTo(x0, y1); pts.forEach((q) => g.lineTo(...q)); g.lineTo(tip[0], y1); g.fill(); g.restore(); line(g, pts, 11, c);
        g.save(); g.globalAlpha *= 0.28; dot(g, tip[0], tip[1], 32 + 6 * Math.sin(t * 6), c); g.restore(); dot(g, tip[0], tip[1], 17, c);
      });
      s.stand(S!.win);
      return;
    }
    case 'checklist': {
      const items = setWords(shot, pack.subject).slice(0, 3);
      s.title(S!.title);
      units(S!.art, (w, h) => {
        const rh = Math.min(118, (h - 40) / 3), ch = rh * items.length + 40, y0 = (h - ch) / 2, fill = mix(T.ink, T.accent, 0.25), ink = T.bg;
        g.save(); g.globalAlpha *= e; card(g, T, 0, y0, w, ch, 30, fill, fill);
        items.forEach((it, i) => { const y = y0 + 20 + rh * (i + 0.5), at = 0.25 + i * 0.4, q = outExpo(since(lt, at, 0.4)); if (i) line(g, [[36, y - rh / 2], [w - 36, y - rh / 2]], 2, mix(fill, ink, 0.2)); if (q <= 0) return; g.save(); g.globalAlpha *= q; const z = Math.min(58, rh * 0.56); box(g, 40, y - z / 2, z, z, 14, ink); tick(g, 40 + z / 2, y, z * 0.44, since(lt, at + 0.3, 0.35), fill, 9); fit(g, { ...T, upper: false }, it, 40 + z + 32, y, w - z - 130, rh * 0.8, 64, ink, { left: true }); g.restore(); });
        g.restore();
      });
      s.stand(S!.win);
      return;
    }
    case 'glass': {
      if (s.hasClip) s.fill({ x: 0, y: 0, w: W, h: H, r: 0 }); else s.speaker();
      return () => {
        const p = outExpo(clamp01((lt - 0.1) / 0.6)), r = { ...S!.art, y: S!.art.y + 60 * k * (1 - p) }, m = g.getTransform(), rad = 40 * k; if (p <= 0) return;
        g.save(); g.globalAlpha *= p; rr(g, r.x, r.y, r.w, r.h, rad); g.clip();
        g.filter = `blur(${(26 * k * m.a).toFixed(1)}px)`; const b = 50 * k; // the picture behind it, out of focus
        g.drawImage(g.canvas, (r.x - b) * m.a + m.e, (r.y - b) * m.d + m.f, (r.w + 2 * b) * m.a, (r.h + 2 * b) * m.d, r.x - b, r.y - b, r.w + 2 * b, r.h + 2 * b); g.filter = 'none';
        g.fillStyle = `rgba(16,17,20,${s.flat ? 0.8 : 0.58})`; g.fillRect(r.x, r.y, r.w, r.h); g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 4 * k; rr(g, r.x, r.y, r.w, r.h, rad); g.stroke(); g.restore();
        s.title({ x: r.x + 34 * k, y: r.y + 20 * k, w: r.w - 68 * k, h: r.h - 40 * k }, true);
      };
    }
    case 'takeover': {
      const r = wins()[0]; s.speaker();
      if (r.y < H) { g.save(); g.fillStyle = `rgba(0,0,0,${0.5 * clamp01((H - r.y) / (H * 0.7))})`; g.fillRect(0, 0, W, H); g.restore(); shadow({ x: r.x - 10 * k, y: r.y - 34 * k, w: r.w + 20 * k, h: r.h + 60 * k, r: 52 * k }, '#1A1B1E'); box(g, W / 2 - 60 * k, r.y - 22 * k, 120 * k, 10 * k, 5 * k, 'rgba(255,255,255,0.4)'); g.save(); rr(g, r.x, r.y, r.w, r.h, r.r); g.clip(); if (s.hasClip) s.fill({ ...r, r: 0 }); else search({ ...r, h: r.h * 0.72 }); g.restore(); }
      return () => { fadeTop(S!.title.y + S!.title.h * 1.25, 0.6); s.title(S!.title, true); };
    }
    case 'select': {
      const r = wins()[0]; s.speaker();
      shadow(r, T.bg); if (s.hasClip) s.fill(r); else s.title({ x: r.x + r.w * 0.06, y: r.y + r.h * 0.08, w: r.w * 0.88, h: r.h * 0.84 });
      return () => {
        const p = outExpo(clamp01((lt - 0.15) / 0.6)), h = 20 * k; g.save(); g.globalAlpha *= p; g.strokeStyle = T.accent; g.lineWidth = 5 * k; g.strokeRect(r.x, r.y, r.w, r.h);
        for (const x of [0, 0.5, 1]) for (const y of [0, 0.5, 1]) if (x !== 0.5 || y !== 0.5) { box(g, r.x + r.w * x - h / 2, r.y + r.h * y - h / 2, h, h, 3 * k, '#FFFFFF'); g.strokeStyle = T.accent; g.lineWidth = 3 * k; g.strokeRect(r.x + r.w * x - h / 2, r.y + r.h * y - h / 2, h, h); }
        g.restore();
        if (s.hasClip) units(r, () => setWords(shot, pack.subject).slice(0, 3).forEach((it, i) => { const q = outExpo(clamp01((lt - 0.4 - i * 0.2) / 0.4)); if (q <= 0) return; g.save(); g.globalAlpha *= q; setText(g, { font: pack.body, weight: 800, tracking: 60 }, 30); const w = g.measureText(it.toUpperCase()).width; box(g, 26, 26 + i * 66, w + 74, 54, 8, 'rgba(8,8,10,0.82)'); box(g, 42, 45 + i * 66, 16, 16, 3, T.accent); g.fillStyle = '#FFFFFF'; g.textBaseline = 'middle'; g.fillText(it.toUpperCase(), 72, 54 + i * 66); resetTracking(g); g.restore(); }));
      };
    }
  }
  return;
}
