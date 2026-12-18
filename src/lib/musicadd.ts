// "+" in the music panel: real music / SFX items on the timeline. Pure; Create runs these inside withTimeline.
import { detach, MIN_ITEM, type Timeline, type Track, type Item, type TrackKind } from './tracks.ts';
import { resolveTrack, soundOf } from './sound.ts';
import type { Project } from './db.ts';

/** Drive audio over this is refused (preview fetches the whole file). */
export const MAX_AUDIO = 50e6;
export const tooBig = (size: number | null | undefined) => typeof size === 'number' && size > MAX_AUDIO;

type Asset = NonNullable<Item['asset']>;
const NAMES: Partial<Record<TrackKind, string>> = { music: 'Music', sfx: 'Sound effects' };

/** The item goes on the first track of `kind` that is neither muted nor locked (a muted one would play nothing); none = a new track. */
function onLiveTrack(tl: Timeline, kind: TrackKind, item: Item): Timeline {
  const i = tl.tracks.findIndex((t) => t.kind === kind && !t.muted && !t.locked);
  if (i >= 0) return { ...tl, tracks: tl.tracks.map((t, k) => (k === i ? { ...t, items: [...t.items, item] } : t)) };
  const t: Track = { id: crypto.randomUUID(), kind, name: NAMES[kind] ?? kind, items: [item], muted: false, hidden: false, locked: false };
  return { ...tl, tracks: [...tl.tracks, t] };
}

/** Auto music lives on the first music track (found by flag: a detach cycle renames its id to ~auto). */
const autoMusic = (tl: Timeline) => tl.tracks.find((t) => t.kind === 'music')?.items.find((i) => i.props.auto === true);
const isBed = (i: Item) => i.props.bed === true;

/** R35: names of what Music "+" replaces: the auto music and earlier "+" beds. */
export function musicReplaced(tl: Timeline, p: Project, group: string): string[] {
  const a = autoMusic(tl);
  const auto = a ? [resolveTrack(soundOf(p.sound), group)?.name ?? p.music?.name ?? 'Auto music'] : [];
  return [...auto, ...tl.tracks.filter((t) => t.kind === 'music').flatMap((t) => t.items.filter(isBed)).map((i) => String(i.props.name ?? 'Music'))];
}

/**
 * R35: a music bed (props.bed) from 0 to `end` (the edit's length). The auto music is detached (auto music goes off) and dropped,
 * with earlier "+" beds, so two beds never play; other hand music items (trimmed, keyframed, stingers) stay.
 */
export function addMusic(tl: Timeline, p: Project, group: string, asset: Asset, end: number, props: Record<string, unknown>): { tl: Timeline; p: Project } {
  const auto = autoMusic(tl);
  const r = auto ? detach(tl, auto.id, p, group) : { tl, p };
  const kept = { ...r.tl, tracks: r.tl.tracks.map((t) => (t.kind === 'music' ? { ...t, items: t.items.filter((i) => i.id !== auto?.id && !isBed(i)) } : t)) };
  const item: Item = { id: crypto.randomUUID(), start: 0, end, asset, props: { auto: false, bed: true, ...props } };
  return { tl: onLiveTrack(kept, 'music', item), p: r.p };
}

/** An SFX item at `start` lasting `len` (cut at the end of the video), on the first live SFX track. */
export function addSfx(tl: Timeline, asset: Asset, start: number, len: number, duration: number, props: Record<string, unknown>): Timeline {
  const item: Item = { id: crypto.randomUUID(), start, end: Math.max(start + MIN_ITEM, Math.min(duration, start + len)), asset, props: { auto: false, ...props } };
  return onLiveTrack(tl, 'sfx', item);
}
