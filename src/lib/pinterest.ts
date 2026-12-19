// Pinterest templates (Step 3, Part 6 / Task 5.2), studied from the board into the git-ignored public/local/pinterest/.
// Code only reads them; a clean checkout has none. Previews stay empty (R49), so the gallery draws our own demo.
import type { Template } from './templates';
import { ASPECTS, PACKS } from './packs.ts';
import { isFx } from './fx.ts';

// Light shape check: a bad entry (hand-edited JSON) is dropped rather than breaking the gallery or applyTemplate.
const ok = (t: any): t is Template =>
  !!t && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.group === 'string' && t.family === 'pinterest'
  && Array.isArray(t.aspects) && t.aspects.length > 0 && t.aspects.every((a: unknown) => typeof a === 'string' && Object.hasOwn(ASPECTS, a))
  && (t.look === null || (typeof t.look === 'object' && PACKS.some((p) => p.id === t.look.packId)
    && (t.look.fx === undefined || (Array.isArray(t.look.fx) && t.look.fx.every(isFx)))))
  && !!t.previews && typeof t.previews === 'object';

/** [] when the private file is missing, unreadable, or the dev server answered with its index.html fallback. */
export async function loadPinterest(): Promise<Template[]> {
  try {
    const res = await fetch('/local/pinterest/pinterest.json');
    if (!res.ok) return [];
    const data: unknown = await res.json();
    return Array.isArray(data) ? data.filter(ok).map((t) => ({ ...t, group: t.group.replace(/^Pinterest · /, '') })) : [];
  } catch {
    return [];
  }
}
