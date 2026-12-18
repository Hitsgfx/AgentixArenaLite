// Pure folder / tab / trash rules for the Projects page (no idb import, so Node's test runner can load it).
import type { ProjectMeta } from './db';

export const TRASH_DAYS_MS = 30 * 86_400_000;
export type ProjectTab = 'all' | 'edited' | 'exported';

export const projectTab = (m: ProjectMeta): 'edited' | 'exported' => (m.exported ? 'exported' : 'edited');

/** Ids trashed more than 30 days ago, minus any with a queued or running render. */
export function purgeDue(metas: ProjectMeta[], now: number, busy: Set<string> = new Set()): string[] {
  return metas.filter((m) => m.trashedAt != null && now - m.trashedAt > TRASH_DAYS_MS && !busy.has(m.id)).map((m) => m.id);
}

export const forgetText = (name: string) => `Delete ${name} forever? This can't be undone.`;

/** where: null = every folder, 'trash' = Trash, else a folder id. Trash ignores the tab. */
export function inView(m: ProjectMeta, where: string | null, tab: ProjectTab): boolean {
  if (where === 'trash') return m.trashedAt != null;
  if (m.trashedAt != null) return false;
  if (where !== null && m.folderId !== where) return false;
  return tab === 'all' || projectTab(m) === tab;
}
