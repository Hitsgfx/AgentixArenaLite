// Pure folder / tab / trash rules for the Projects page (no idb import, so Node's test runner can load it).
import type { ProjectMeta } from './db';

export const TRASH_DAYS_MS = 30 * 86_400_000;
export type ProjectTab = 'all' | 'edited' | 'exported';

export const projectTab = (m: ProjectMeta): 'edited' | 'exported' => (m.exported ? 'exported' : 'edited');

/** Ids trashed more than 30 days ago, minus any with a queued or running render. */
export function purgeDue(metas: ProjectMeta[], now: number, busy: Set<string> = new Set()): string[] {
  return metas.filter((m) => m.trashedAt != null && now - m.trashedAt > TRASH_DAYS_MS && !busy.has(m.id)).map((m) => m.id);
}

/** Storage full: whose saved video goes first: trashed projects (oldest first), then the oldest; never `keep` (the one saving). */
export function evictVictim(metas: ProjectMeta[], keep: string): ProjectMeta | undefined {
  const c = metas.filter((m) => m.id !== keep && m.hasVideo).sort((a, b) => a.updated - b.updated);
  return c.find((m) => m.trashedAt != null) ?? c[0];
}

export const STORAGE_FULL = 'Browser storage is full. Free up space, then drop the rest again.';
/** Storage full: whose video goes to make room. 'stop' for a batch save, which never costs another project its video, nor saves its own without one. */
export const freeNext = (o: { keepOthers?: boolean }, metas: ProjectMeta[], keep: string) => (o.keepOthers ? 'stop' as const : evictVictim(metas, keep));

/** 4.5: an autosave ({ existing: true }) never writes a project back once its record is gone (deleted forever). */
export const skipSave = (o: { existing?: boolean }, cur: unknown): boolean => !!o.existing && cur == null;

/** R42: trashing, deleting or purging the project open in the editor closes it there first, so its autosave can't write it back. */
export const mustClose = (openId: string | null | undefined, ids: string[]): boolean => !!openId && ids.includes(openId);

export const forgetText = (name: string) => `Delete ${name} forever? This can't be undone.`;

/** where: null = every folder, 'trash' = Trash, else a folder id. Trash ignores the tab. */
export function inView(m: ProjectMeta, where: string | null, tab: ProjectTab): boolean {
  if (where === 'trash') return m.trashedAt != null;
  if (m.trashedAt != null) return false;
  if (where !== null && m.folderId !== where) return false;
  return tab === 'all' || projectTab(m) === tab;
}
