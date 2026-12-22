// The look a new video starts with: the admin's default, or Auto's pick from the script.
import { detectTheme, type Aspect } from './packs.ts';
import type { Template } from './templates.ts';

/** The look every new video starts with when none is picked; none = Auto reads the script. */
const DEFAULT = 'aal.template';
export const getDefault = (): string | null => { try { return localStorage.getItem(DEFAULT); } catch { return null; } };
export const setDefault = (id: string | null) => { if (id) localStorage.setItem(DEFAULT, id); else localStorage.removeItem(DEFAULT); };

/** The sources Auto chooses from; the others are only ever picked by hand. */
const AUTO = new Set<Template['family']>(['preset', 'pinterest']);
/** A look of poster scenes only takes the speaker off screen for the whole video: never a surprise. */
const hidesSpeaker = (t: Template) => { const on = Object.entries(t.look?.layouts ?? {}).filter(([, w]) => (w ?? 0) > 0); return on.length > 0 && on.every(([l]) => l === 'poster'); };
/**
 * Auto's pick for a script: the look whose subject fits it best. Equal looks are chosen by seed, so one video always gets the same one.
 * null = nothing to go on: the caller keeps its own default.
 */
export function autoTemplate(text: string, all: Template[], aspect: Aspect, seed: number): Template | null {
  const { scores } = detectTheme(text);
  const fit = (t: Template) => scores[t.look!.packId] ?? 0;
  const can = all.filter((t) => t.look && t.aspects.includes(aspect) && AUTO.has(t.family) && !hidesSpeaker(t));
  const top = Math.max(0, ...can.map(fit));
  if (!top) return null;
  const ties = can.filter((t) => fit(t) === top);
  return ties[seed % ties.length];
}
