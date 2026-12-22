// The old Arena looks (67 styles + 18 locked templates), harvested from the user's old artifact into the git-ignored
// public/local/old/. The ready ones (and their previews) are also in the tracked public/looks/classic/ for the website.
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
  ac: 'Speaker layouts', r2: 'Text styles', r3: 'Brand themes',
  st: 'Studio', tr: 'Transitions', tpl: 'Full edits',
};

/** 'r3-blueprint' → 'Blueprint', 'st-team-blue-split' → 'Team Blue Split', 'ac-soft-split2' → 'Soft Split 2'. */
export function readableName(id: string): string {
  return id.replace(/^[a-z0-9]+-/, '').replace(/(\D)(\d+)$/, '$1-$2').split('-').filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
}

/** The full private set on the Mac (unfinished looks too), else the ready set the website ships; [] when neither loads. */
export async function loadOldStyles(): Promise<OldStyle[]> {
  for (const url of ['/local/old/old-styles.json', '/looks/classic/old-styles.json']) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const data: unknown = await res.json(); // the dev server's index.html fallback throws here
      if (Array.isArray(data)) return data as OldStyle[];
    } catch { /* try the next */ }
  }
  return [];
}
