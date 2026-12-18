// "+" in the music panel: real music / SFX items on the timeline. Pure; Create runs these inside withTimeline.
import { detach, MIN_ITEM, type Timeline, type Track, type Item, type TrackKind } from './tracks.ts';
import type { Project } from './db.ts';

/** Drive audio over this is refused (preview fetches the whole file). */
export const MAX_AUDIO = 50e6;
export const tooBig = (size: number | null | undefined) => typeof size === 'number' && size > MAX_AUDIO;

type Asset = NonNullable<Item['asset']>;
const NAMES: Partial<Record<TrackKind, string>> = { music: 'Music', sfx: 'Sound effects' };

/** The first track of `kind` gets `items(old)`; with no such track a new one is added. */
function onTrack(tl: Timeline, kind: TrackKind, items: (old: Item[]) => Item[]): Timeline {
  const i = tl.tracks.findIndex((t) => t.kind === kind);
  if (i >= 0) return { ...tl, tracks: tl.tracks.map((t, k) => (k === i ? { ...t, items: items(t.items) } : t)) };
  const t: Track = { id: crypto.randomUUID(), kind, name: NAMES[kind] ?? kind, items: items([]), muted: false, hidden: false, locked: false };
  return { ...tl, tracks: [...tl.tracks, t] };
}

/**
 * A music item from 0 to `end` (the edit's length) that becomes the only bed on the first music track:
 * the auto music is detached first (auto music goes off) and dropped with any earlier items there, so two beds never play.
 */
export function addMusic(tl: Timeline, p: Project, group: string, asset: Asset, end: number, props: Record<string, unknown>): { tl: Timeline; p: Project } {
  const auto = tl.tracks.find((t) => t.kind === 'music')?.items.find((i) => i.props.auto === true);
  const r = auto ? detach(tl, auto.id, p, group) : { tl, p };
  const item: Item = { id: crypto.randomUUID(), start: 0, end, asset, props: { auto: false, ...props } };
  return { tl: onTrack(r.tl, 'music', () => [item]), p: r.p };
}

/** An SFX item at `start` lasting `len` (cut at the end of the video), added to the first SFX track. */
export function addSfx(tl: Timeline, asset: Asset, start: number, len: number, duration: number, props: Record<string, unknown>): Timeline {
  const item: Item = { id: crypto.randomUUID(), start, end: Math.max(start + MIN_ITEM, Math.min(duration, start + len)), asset, props: { auto: false, ...props } };
  return onTrack(tl, 'sfx', (old) => [...old, item]);
}
