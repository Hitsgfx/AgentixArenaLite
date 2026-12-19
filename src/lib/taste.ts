// What the user taught the app: Keep / Maybe / Drop on templates, and edits saved as templates. Auto picks with it.
// Kept in this browser (IndexedDB), like the projects.
import { get, update } from 'idb-keyval';
import { detectTheme, PACKS, type Aspect } from './packs.ts';
import { soundOf } from './sound.ts';
import type { Template } from './templates.ts';
import type { Project } from './db.ts';

export type Verdict = 'keep' | 'maybe' | 'drop';
export type Ratings = Record<string, Verdict>;
export const VERDICTS: { id: Verdict; name: string; hint: string }[] = [
  { id: 'keep', name: 'Keep', hint: 'Auto picks this look more often' },
  { id: 'maybe', name: 'Maybe', hint: 'Auto picks this look less often' },
  { id: 'drop', name: 'Drop', hint: 'Auto never picks this look, and it leaves the New video list' },
];

const RATINGS = 'learn:ratings', MINE = 'learn:templates';
let ratings: Ratings = {};
const subs = new Set<() => void>();
const show = (r: Ratings) => { ratings = r; subs.forEach((f) => f()); };
export const getRatings = () => ratings;
export const onRatings = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export async function loadRatings(): Promise<Ratings> {
  try { show((await get<Ratings>(RATINGS)) ?? {}); } catch { /* storage unavailable: nothing learned yet */ }
  return ratings;
}

/** undefined clears the rating. Throws when the browser can't store it. */
export async function rate(id: string, v: Verdict | undefined): Promise<void> {
  let next: Ratings = {};
  await update<Ratings>(RATINGS, (old) => { next = { ...old }; if (v) next[id] = v; else delete next[id]; return next; });
  show(next);
}

export async function loadMine(): Promise<Template[]> {
  try { return ((await get<Template[]>(MINE)) ?? []).filter((t) => PACKS.some((p) => p.id === t.look?.packId)); } catch { return []; }
}
/** Saving an edit as a template says it is good, so it starts as Keep. */
export async function saveMine(t: Template): Promise<void> {
  await update<Template[]>(MINE, (old) => [t, ...(old ?? [])]);
  await rate(t.id, 'keep');
}
export async function removeMine(id: string): Promise<void> {
  await update<Template[]>(MINE, (old) => (old ?? []).filter((t) => t.id !== id));
  await rate(id, undefined);
}

/** The look every new video starts with when none is picked; none = Auto reads the script. */
const DEFAULT = 'aal.template';
export const getDefault = (): string | null => { try { return localStorage.getItem(DEFAULT); } catch { return null; } };
export const setDefault = (id: string | null) => { if (id) localStorage.setItem(DEFAULT, id); else localStorage.removeItem(DEFAULT); };

/** The look of an edit as a template: words, cuts and single-shot edits stay behind; so do its own photo and music file. */
export function templateOf(p: Project, name: string, id: string): Template {
  const packId = p.packId === 'auto' ? p.autoPackId : p.packId;
  const script = detectTheme(p.words.map((w) => w.w).join(' '));
  const set = <T extends string>(v: T | 'auto' | undefined) => (v && v !== 'auto' ? (v as Exclude<T, 'auto'>) : undefined);
  const sound = p.sound && { ...p.sound, ...(soundOf(p.sound).music === 'upload' && { music: 'auto' }) };
  return {
    id, name, group: 'My templates', family: 'mine', aspects: [p.aspect], previews: {},
    look: {
      packId, group: set(p.group), motif: set(p.motif), capStyle: set(p.capStyle), hook: set(p.hookStyle), layouts: p.layoutMix, motion: p.motion, noZoom: p.noZoom, palette: p.palette, fx: p.fx,
      textProps: p.textProps, sound, canvas: p.canvas?.base === 'photo' ? undefined : p.canvas,
    },
    ...(script.scores[script.packId] > 0 && { topic: script.packId }),
  };
}

/** Auto's own choices; a look from another source joins once the user keeps it. */
const AUTO = new Set<Template['family']>(['reboot', 'pinterest', 'mine']);
/** A look of poster scenes only takes the speaker off screen for the whole video: never a surprise, only once kept. */
const hidesSpeaker = (t: Template) => { const on = Object.entries(t.look?.layouts ?? {}).filter(([, w]) => (w ?? 0) > 0); return on.length > 0 && on.every(([l]) => l === 'poster'); };
const FAVOUR: Record<Verdict, number> = { keep: 0.5, maybe: -0.25, drop: 0 };
/**
 * Auto's pick for a script: how well the look's subject fits (0-1), plus what the user thinks of it. Dropped looks never come back.
 * Equal looks are chosen by seed, so one video always gets the same one. null = nothing to go on: the caller keeps its own default.
 */
export function autoTemplate(text: string, all: Template[], rated: Ratings, aspect: Aspect, seed: number): Template | null {
  const { packId, scores } = detectTheme(text);
  const best = scores[packId];
  const scored = all.filter((t) => t.look && t.aspects.includes(aspect) && rated[t.id] !== 'drop' && ((AUTO.has(t.family) && !hidesSpeaker(t)) || rated[t.id] === 'keep')).map((t) => {
    const hits = Math.max(scores[t.look!.packId] ?? 0, t.topic ? scores[t.topic] ?? 0 : 0);
    return { t, score: (best ? hits / best : 0) + (rated[t.id] ? FAVOUR[rated[t.id]] : 0) };
  });
  const top = Math.max(0, ...scored.map((x) => x.score));
  if (!top) return null;
  const ties = scored.filter((x) => x.score === top);
  return ties[seed % ties.length].t;
}
