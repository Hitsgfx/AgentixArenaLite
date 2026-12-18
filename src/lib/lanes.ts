// Stand-ins for Lane 2 (creative.ts) and Lane 3 (brollname.ts, automatch.ts, clipcache.ts) until they merge.
// Same signatures as the real modules; Task 5.0 swaps these imports for the real ones and deletes this file.
import type { Edit } from './style.ts';
import type { Timeline, Item } from './tracks.ts';
import type { LibRow } from './libindex.ts';
import type { Aspect } from './packs.ts';

// Lane 2 — creative.ts
export function creativeItems(_edit: Edit, _seed: number, _face: { x: number; y: number } = { x: 0.5, y: 0.3 }): Item[] { return []; }
/** Adds the "Creative" text track (or removes it for null), as Lane 2 does. */
export function withCreative(tl: Timeline, items: Item[] | null): Timeline {
  const mine = (t: Timeline['tracks'][number]) => t.kind === 'text' && t.name === 'Creative';
  const has = tl.tracks.some(mine);
  if (items ? has : !has) return tl;
  if (!items) return { ...tl, tracks: tl.tracks.filter((t) => !mine(t)) };
  return { ...tl, tracks: [...tl.tracks, { id: 'creative', kind: 'text', name: 'Creative', items, muted: false, hidden: false, locked: false }] };
}

// Lane 3 — brollname.ts, automatch.ts, clipcache.ts
export interface NameFields { industry: string; sub: string; action: string; shot: string; words: string[] }
export function parseClipName(name: string, _folderPath: string): NameFields {
  return { industry: '', sub: '', action: '', shot: '', words: name.replace(/\.[^.]+$/, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean) };
}
export interface Placement { shotKey: string; start: number; end: number; rowId: string; score: number }
export const NO_BROLL_INDEX = 'No B-roll index yet. Say "refresh library", or connect Drive.';
export function autoBroll(_edit: Edit, rows: (LibRow & { fields: NameFields })[], _o: { minShot?: number; aspect?: Aspect } = {}): { placements: Placement[]; reason?: string } {
  return rows.some((r) => r.tab === 'broll') ? { placements: [] } : { placements: [], reason: NO_BROLL_INDEX };
}
export function placeAuto(tl: Timeline, _placements: Placement[], _rows: LibRow[]): Timeline { return tl; }
export async function fetchForExport(_ids: string[], _signal?: AbortSignal, _o: { sizes?: Record<string, number | null | undefined>; onProgress?: (p: number) => void } = {}): Promise<Map<string, Blob>> { return new Map(); }
export function clearExportCache(): void {}
