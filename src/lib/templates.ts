// Templates (Step 3, Part 4): one shape for every look in the start dialog's gallery: our presets,
// the 15 Clone Studio layouts rebuilt in our engine, the old Arena styles (private, Task 4.1) and Pinterest (Task 5.2).
import type { GroupId, HookStyle, MotifId } from './looks';
import type { Aspect, CaptionStyleId, LayoutKind } from './packs';
import type { MotionQuality } from './motion';
import type { Project } from './db';
import { PACKS } from './packs.ts';
import { GROUPS } from './looks.ts';
import { loadOldStyles, FAMILY_GROUPS, type OldStyle } from './oldstyles.ts';
import { loadPinterest } from './pinterest.ts';
import { CARD_LAYOUTS, STUDY_LAYOUTS } from './layouts.ts';
import type { Palette } from './basebg';
import type { FxId } from './fx';
import { LAYOUT_NAMES } from './timeline.ts';
import { recipeFor, RECIPES } from './recipes.ts';

const captionOf = (id: string) => { const r = recipeFor(id), c = r && RECIPES[r].caption; return c ? { caption: c } : undefined; };

/** What a template sets on a project. Unset fields keep the pack's own; layouts is a weight map, written to Project.layoutMix. */
export interface TemplateLook { packId: string; group?: GroupId; motif?: MotifId; capStyle?: CaptionStyleId; hook?: HookStyle; layouts?: Partial<Record<LayoutKind, number>>; motion?: MotionQuality; noZoom?: boolean; palette?: Palette; fx?: FxId[];
  /** An own theme's fonts (theme.ts), one of the app's own families each. */ fonts?: { display?: string; caption?: string } }

export interface Template {
  id: string;
  name: string;
  group: string;
  family: 'preset' | 'arena' | 'clone' | 'pinterest' | 'mine';
  aspects: Aspect[];
  /** null = the engine can't draw it yet: shown greyed out, "Not available yet". */
  look: TemplateLook | null;
  /** Missing still = the gallery draws the look with renderDemo. */
  previews: Partial<Record<Aspect, { still: string; motion?: string }>>;
  note?: string;
}

/** The gallery's categories, in order, and where each template comes from. */
export const CATEGORIES: { name: string; from: Template['family'][] }[] = [
  { name: 'My themes', from: ['mine'] }, { name: "Editor's Choice", from: ['pinterest'] }, { name: 'Classic', from: ['arena'] }, { name: 'Social Media', from: ['clone', 'preset'] },
];
export const categoryOf = (t: Template): string => CATEGORIES.find((c) => c.from.includes(t.family))!.name;
/** A preset's style theme: layouts and presets of one theme share a group. */
const themeOf = (packId: string) => { const g = PACKS.find((p) => p.id === packId)?.group; return GROUPS.find((x) => x.id === g)?.name ?? 'Other'; };

const ALL_ASPECTS: Aspect[] = ['9:16', '4:5', '16:9', '1:1'];

/** R32: the special layout a template's rendered demo shows (a card, page or poster layout, heaviest first); undefined = the pack's own. */
export const demoLayout = (t: Template): LayoutKind | undefined => ([...STUDY_LAYOUTS, ...CARD_LAYOUTS] as LayoutKind[])
  .filter((k) => t.look?.layouts?.[k]).sort((a, b) => t.look!.layouts![b]! - t.look!.layouts![a]!)[0];

// Packs picked from the closest PACKS entry; the reason for each is in .agentix/template-notes.md.
const clone = (name: string, packId: string, layouts: Partial<Record<LayoutKind, number>>, aspect: Aspect): Template => ({
  id: 'clone-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, ''),
  name, group: themeOf(packId), family: 'clone', aspects: [aspect], look: { packId, layouts }, previews: {},
});
export const CLONE_LAYOUT_TEMPLATES: Template[] = [
  clone('Fast Cuts', 'pulse', { punch: 2, full: 1 }, '9:16'),
  clone('Top Strip', 'signal', { split: 1 }, '4:5'),
  clone('Floating Card', 'atlas', { float: 1 }, '4:5'),
  clone('Gallery Cards', 'lens', { gallery: 1 }, '4:5'),
  clone('Half Split', 'blueprint', { split: 1 }, '4:5'),
  clone('Stacked Cards', 'focus', { stacked: 1 }, '4:5'),
  clone('Soft Split', 'vital', { split: 1, card: 1 }, '4:5'),
  clone('Website showcase', 'launch', { card: 1, broll: 1 }, '9:16'),
  clone('Listicle', 'career', { card: 1, full: 1 }, '9:16'),
  clone('News explainer (light)', 'lab', { band: 1, split: 1 }, '9:16'),
  clone('Clean creator', 'campus', { full: 1, circle: 1 }, '9:16'),
  clone('Bold hook', 'ignite', { behind: 1, punch: 1 }, '9:16'),
  clone('Kinetic Type', 'loud', { full: 1 }, '16:9'),
  clone('Ad / promo', 'mint', { broll: 1, card: 1 }, '16:9'),
  clone('Documentary', 'archive', { broll: 1, full: 1 }, '16:9'),
];

/** One per preset. Ids keep their old prefix: saved projects and the default look point at them. */
export function presetTemplates(): Template[] {
  return PACKS.map((p) => ({
    id: 'reboot-' + p.id, name: `${p.subject} — ${p.name}`, group: themeOf(p.id),
    family: 'preset', aspects: ALL_ASPECTS, look: { packId: p.id }, previews: {},
  }));
}

function fromOld(o: OldStyle): Template {
  const shapes = Object.keys(o.previews) as Aspect[];
  // shortcut: an old style with no saved preview is offered in every shape (drawn as a demo), until it gets previews.
  return { id: o.id, name: o.name, group: FAMILY_GROUPS[o.family], family: 'arena', aspects: shapes.length ? shapes : ALL_ASPECTS, look: o.look, previews: o.previews, note: o.note };
}

export async function allTemplates(): Promise<Template[]> {
  const [old, pin, mine] = await Promise.all([loadOldStyles(), loadPinterest(), import('./theme.ts').then((m) => m.loadThemes()).catch(() => [])]);
  return [...mine, ...pin, ...old.map(fromOld), ...CLONE_LAYOUT_TEMPLATES, ...presetTemplates()];
}

/** Restyle in place: only look fields change; words, timeline and hand edits stay. A look: null template is refused.
 * A look with no capStyle keeps the project's own (the user's default caption, R34). */
export function applyTemplate(p: Project, t: Template): Project {
  const l = t.look;
  if (!l) return p;
  return {
    ...p, templateId: t.id, recipe: recipeFor(t.id), packId: l.packId, group: l.group ?? 'auto', motif: l.motif ?? 'auto', capStyle: l.capStyle ?? p.capStyle, hookStyle: l.hook ?? 'auto',
    layoutMix: l.layouts, noZoom: l.noZoom || undefined, palette: l.palette, fx: l.fx, fonts: l.fonts ?? captionOf(t.id), ...(l.motion && { motion: l.motion }),
    ...(t.aspects.length === 1 && { aspect: t.aspects[0] }),
  };
}

/** I4: a layout mix in words for the editor's Template row, heaviest first. */
export function layoutWords(mix: Partial<Record<LayoutKind, number>> | undefined): string {
  const ks = Object.entries(mix ?? {}).filter(([, w]) => (w ?? 0) > 0).sort((a, b) => b[1]! - a[1]!).map(([k]) => LAYOUT_NAMES[k] ?? k);
  return ks.length ? ks.join(', ') : "The preset's own layouts";
}

export interface TemplateGroup { key: string; category: string; group: string; items: Template[] }
/** Templates showing in one shape tab, by category and theme, in first-seen order; ones that work come first, in a group and between groups. */
export function groupTemplates(ts: Template[], aspect: Aspect | 'all'): TemplateGroup[] {
  const out = new Map<string, Template[]>();
  for (const t of ts) if (aspect === 'all' || t.aspects.includes(aspect)) { const k = `${categoryOf(t)}|${t.group}`; out.set(k, [...(out.get(k) ?? []), t]); }
  const works = (t: Template) => (t.look ? 0 : 1);
  return [...out].map(([key, items]) => ({ key, category: categoryOf(items[0]), group: items[0].group, items: items.sort((a, b) => works(a) - works(b)) })).sort((a, b) => works(a.items[0]) - works(b.items[0]));
}
