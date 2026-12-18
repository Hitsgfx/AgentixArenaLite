// The old Arena looks (67 styles + 18 locked templates), harvested from the user's old artifact into the git-ignored
// public/local/old/. Code only reads them; a clean checkout has none and the gallery shows rendered demos instead.
import type { Aspect } from './packs';
import type { TemplateLook } from './templates';

export interface OldStyle {
  id: string;
  family: 'ac' | 'r2' | 'r3' | 'st' | 'tr' | 'tpl';
  name: string;
  group: string;
  /** null = the engine can't draw it yet (shown greyed out, "Not available yet"); note says what's missing. */
  look: TemplateLook | null;
  previews: Partial<Record<Aspect, { still: string; motion: string }>>;
  note?: string;
}

export const FAMILY_GROUPS: Record<OldStyle['family'], string> = {
  ac: 'Arena · Avatar comps', r2: 'Arena · Text styles', r3: 'Arena · Brand themes',
  st: 'Arena · Studio', tr: 'Arena · Transitions', tpl: 'Arena · Saved templates',
};

/** 'r3-blueprint' → 'Blueprint', 'st-team-blue-split' → 'Team Blue Split', 'ac-soft-split2' → 'Soft Split 2'. */
export function readableName(id: string): string {
  return id.replace(/^[a-z0-9]+-/, '').replace(/(\D)(\d+)$/, '$1-$2').split('-').filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

/** [] when the private file is missing, unreadable, or the dev server answered with its index.html fallback. */
export async function loadOldStyles(): Promise<OldStyle[]> {
  try {
    const res = await fetch('/local/old/old-styles.json');
    if (!res.ok) return [];
    const data: unknown = await res.json();
    return Array.isArray(data) ? (data as OldStyle[]) : [];
  } catch {
    return [];
  }
}
