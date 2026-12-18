// Pure view math for the timeline editor (TimelineEditor.tsx): zoom is px per second, scroll is px from time 0.
import { mainTrack, type Timeline, type Item, type KeyProp } from './tracks.ts';
import { itemSpan } from './overlay.ts';
import { snapTime } from './tledit.ts';
import type { Seg } from './style.ts';

export type Span = { start: number; end: number };
const EPS = 1e-9;

export const timeToX = (t: number, zoom: number, scroll: number) => t * zoom - scroll;
export const xToTime = (x: number, zoom: number, scroll: number) => (x + scroll) / zoom;
/** Seconds shown by a viewPx-wide view. */
export const visibleRange = (viewPx: number, zoom: number, scroll: number): [number, number] => [scroll / zoom, (scroll + viewPx) / zoom];

/**
 * Where every item plays now: Main Video items in play order (as timelineSegs lays them, so segs must be timelineSegs(tl)),
 * every other item at itemSpan; null = its speech was cut out.
 */
export function spansOf(tl: Timeline, segs: Seg[]): Map<string, Span | null> {
  const out = new Map<string, Span | null>();
  const main = mainTrack(tl);
  [...main.items].sort((a, b) => a.start - b.start).forEach((it, i) => out.set(it.id, { start: segs[i].outS, end: segs[i].outE }));
  for (const t of tl.tracks) if (t !== main) for (const it of t.items) out.set(it.id, itemSpan(tl, it, segs));
  return out;
}

/** The next (dir 1) or previous (dir -1) edit point from t, or null. points sorted. */
export function nextEdit(points: number[], t: number, dir: 1 | -1): number | null {
  if (dir > 0) return points.find((x) => x > t + 1e-6) ?? null;
  for (let i = points.length - 1; i >= 0; i--) if (points[i] < t - 1e-6) return points[i];
  return null;
}

/**
 * Limit a trim target `to` (output s) before trimItem: a Main Video clip stays inside 0..srcDur and off the source of the
 * other Main Video clips (a repeated source range breaks anchoring); other clips can't start before 0 or before their
 * own media's 0 (srcIn), and with clipDur not run past the clip's end.
 */
export function clampTrim(tl: Timeline, sp: Map<string, Span | null>, id: string, edge: 'start' | 'end', to: number, srcDur: number, clipDur?: number): number {
  const s = sp.get(id);
  const track = tl.tracks.find((t) => t.items.some((i) => i.id === id));
  const it = track?.items.find((i) => i.id === id);
  if (!s || !track || !it) return to;
  if (track === mainTrack(tl)) {
    const others = track.items.filter((o) => o !== it);
    const lo = Math.max(0, ...others.map((o) => o.srcOut!).filter((x) => x <= it.srcIn! + EPS));
    const hi = Math.min(srcDur, ...others.map((o) => o.srcIn!).filter((x) => x >= it.srcOut! - EPS));
    return edge === 'start' ? Math.max(to, s.start - (it.srcIn! - lo)) : Math.min(to, s.end + (hi - it.srcOut!));
  }
  const timed = track.kind !== 'text' && track.kind !== 'caption';
  if (edge === 'start') return Math.max(to, 0, timed && it.srcIn != null ? s.start - it.srcIn : 0);
  return timed && clipDur ? Math.min(to, s.start + clipDur - (it.srcIn ?? 0)) : to;
}

/** Ids of items on track rows row0..row1 whose span overlaps t0..t1. */
export function boxSelect(tl: Timeline, sp: Map<string, Span | null>, t0: number, t1: number, row0: number, row1: number): string[] {
  const out: string[] = [];
  tl.tracks.slice(row0, row1 + 1).forEach((t) => t.items.forEach((it: Item) => {
    const s = sp.get(it.id);
    if (s && s.start < t1 && s.end > t0) out.push(it.id);
  }));
  return out;
}

/** A dragged span snapped by whichever edge lands nearer a target; at = the target hit (for the snap line), else null. */
export function snapMove(start: number, len: number, targets: number[], pxPerSec: number): { start: number; at: number | null } {
  const a = snapTime(start, targets, pxPerSec), b = snapTime(start + len, targets, pxPerSec);
  const da = a !== start ? Math.abs(a - start) : Infinity, db = b !== start + len ? Math.abs(b - start - len) : Infinity;
  if (da === Infinity && db === Infinity) return { start, at: null };
  return da <= db ? { start: a, at: a } : { start: b - len, at: b };
}

/** Where to draw an item's keyframe diamonds for prop: sorted absolute times, start + k.t (start: where it plays, default item.start). */
export function keyDiamonds(item: Item, prop: KeyProp, start = item.start): number[] {
  return (item.keys?.[prop] ?? []).map((k) => start + k.t).sort((a, b) => a - b);
}
