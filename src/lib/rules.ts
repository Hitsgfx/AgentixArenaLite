// The core editing rules every generated edit follows, Smart AI edit and Claude edit alike; no template switches them off. Pure, so Node tests run it.
// 1 no text on the face  2 the head is never cut off  3 one caption height per layout, above the apps' own buttons  4 shots change on a pause or a
// clause (smart.ts onPauses)  5 no jump cuts: where a pause was cut out and he is in the picture, the framing changes by at least 6%.
import type { Edit, Shot } from './style.ts';

export interface Face { x: number; y: number; /** Height of the face, brow to chin, as a share of the picture; missing = not measured. */ h?: number }
export interface Placed { dx: number; dy: number; dw: number; dh: number }
type Rect = { x: number; y: number; w: number; h: number };

// ---------- jump cuts ----------
/** From t on, he is drawn z times closer. */
export interface Step { t: number; z: number }
const inPicture = (s: Shot) => !(s.scene?.on === 'page' && !s.panel) && s.scene?.on !== 'clip' && !['broll', 'poster', 'card'].includes(s.layout);
/** Shots with the same window show him in the same place. */
const windowOf = (s: Shot) => (s.skin ? (s.panel ? 'stage' : 'whole') : s.scene ? s.panel ?? 'whole' : s.layout === 'punch' || s.layout === 'behind' || s.layout === 'full' ? 'whole' : s.layout);
/** How close he is at the start or the end of a shot, before any step. Keep in line with render.ts. */
const close = (s: Shot, end: boolean, noZoom?: boolean): number => (noZoom ? 1 : s.skin ? ((s.turn ?? 0) % 2 ? 1.07 : 1) * (end ? 1.025 : 1) : s.panel ? 1 : s.zoom > 1 ? s.zoom : end ? 1.045 : 1);
const LEVELS = [1, 1.08, 1.16], SEEN = 0.055;
/** Moments where something was taken out of the raw video. */
export const pauseCuts = (e: Pick<Edit, 'segs'>): number[] => e.segs.slice(1).filter((g, i) => Math.abs(g.srcS - e.segs[i].srcE) > 0.02).map((g) => g.outS);
export function hideCuts(e: Edit): Step[] {
  const out: Step[] = [{ t: 0, z: 1 }], at = (t: number) => e.shots.find((s) => t >= s.outS && t < s.outE);
  for (const t of pauseCuts(e)) {
    const a = at(t - 0.02), b = at(t + 0.02), z = out.at(-1)!.z; if (!a || !b || !inPicture(b)) continue;
    if (!inPicture(a) || (a !== b && windowOf(a) !== windowOf(b))) continue; // the picture changes anyway
    const from = a === b ? z : close(a, true, e.noZoom) * z, to = a === b ? 1 : close(b, false, e.noZoom);
    const next = LEVELS.find((l) => Math.abs(Math.log((to * l) / from)) >= SEEN) ?? 1.16; if (next !== z) out.push({ t: a === b ? t : b.outS, z: next });
  }
  return out;
}
export const stepAt = (l: Step[] | undefined, t: number): number => { let z = 1; for (const s of l ?? []) if (s.t <= t + 1e-4) z = s.z; else break; return z; };

// ---------- framing ----------
export interface Head { /** Top of the hair. */ top: number; brow: number; chin: number; left: number; right: number }
/** His head in the frame, for a picture placed at X. */
export function headAt(X: Placed, f: Face): Head | null {
  if (!f.h) return null;
  const y = X.dy + f.y * X.dh, x = X.dx + f.x * X.dw, h = f.h * X.dh;
  return { top: y - 0.95 * h, brow: y - 0.4 * h, chin: y + 0.62 * h, left: x - 0.48 * h, right: x + 0.48 * h };
}
/** Moves the picture inside its window so the whole head shows, and the chin stays above `floor` when both fit. The window stays filled. */
export function seat(X: Placed, r: Rect, f: Face, floor = Infinity): Placed {
  const h = headAt(X, f); if (!h) return X;
  const air = 0.02 * r.h; let dy = X.dy; if (h.chin - h.top > r.h - air) { dy += r.y + r.h - air - h.chin; return { ...X, dy: Math.min(r.y, Math.max(r.y + r.h - X.dh, dy)) }; } // no room for all of it: the face down to the chin, and the hair goes if (h.chin > floor) dy -= h.chin - floor; const top = h.top + dy - X.dy; if (top < r.y + air) dy += r.y + air - top;
  return { ...X, dy: Math.min(r.y, Math.max(r.y + r.h - X.dh, dy)) };
}
/** How close he may be in a window of height rh so his whole head fits, with room for a step closer. dh: the picture's height at zoom 1. */
export const fitsIn = (zoom: number, rh: number, dh: number, f: Face): number => (f.h ? Math.min(zoom, Math.max(1, (0.87 * rh) / (1.57 * f.h * dh))) : zoom);
/** The caption's middle, moved under his chin, or over his hair, when it would lie on his face. half: half its height. */
export function clearOf(y: number, half: number, h: Head | null, H: number, lowest: number): number {
  const pad = 0.012 * H; if (!h || y - half > h.chin + pad || y + half < h.brow - pad) return y;
  const under = h.chin + pad + half; if (under + half <= lowest) return Math.max(y, under);
  const over = h.top - pad - half; return over - half > 0.05 * H ? over : lowest - half;
}
