// Undo for the look and the saved timeline, plus the small pure helpers Create wires in.
import { buildEdit, hasWeights, MG_LAYOUTS, type Edit, type ShotEdit } from './style.ts';
import { CLIP_LAYOUTS, showsBroll } from './layouts.ts';
import { timelineSegs, shotEditsOf, capsFromTimeline, defaultTimeline, syncAuto, autoLive, type Timeline } from './tracks.ts';
import type { Project } from './db.ts';
import type { Pack } from './packs.ts';
import { groupById, type HookStyle } from './looks.ts';
import { planEdit } from './director.ts';
import { hideCuts } from './rules.ts';

const TEXT_LAYOUTS = new Set<string>([...MG_LAYOUTS, ...CLIP_LAYOUTS]);
// R36: captions, noZoom, layoutMix, face and cleanup too, so undoing "Re-run AI edit" restores everything it set.
// I4: templateId and motion too, so undoing a template switch puts its row and its motion back with the look.
const LOOK = ['packId', 'group', 'motif', 'hookStyle', 'capStyle', 'aspect', 'textProps', 'sound', 'canvas', 'captions', 'noZoom', 'layoutMix', 'face', 'cleanup', 'templateId', 'recipe', 'rules', 'motion', 'palette', 'fonts', 'objects', 'fx', 'fxText', 'plan', 'words'] as const;
type LookKey = (typeof LOOK)[number];
/**
 * shotEdits is beyond the plan's interface: commitTimeline clears p.shotEdits, so undoing the first timeline
 * change needs them back. Set only when there is no timeline (the timeline holds its own).
 * brolls/userSfx/music are references (Blobs shared, not copied) so undoing a clip removal or "clear upload" brings it back.
 */
export interface Snap { timeline?: Timeline; shotEdits?: Record<string, ShotEdit>; brolls?: Project['brolls']; userSfx?: Project['userSfx']; music?: Project['music']; look: Pick<Project, LookKey> }

export function createUndo(cap = 100) {
  const back: Snap[] = [], fwd: Snap[] = [];
  return {
    push(s: Snap) { back.push(s); if (back.length > cap) back.shift(); fwd.length = 0; },
    undo(cur: Snap): Snap | null { const s = back.pop(); if (!s) return null; fwd.push(cur); return s; },
    redo(cur: Snap): Snap | null { const s = fwd.pop(); if (!s) return null; back.push(cur); return s; },
    canUndo: () => back.length > 0,
    canRedo: () => fwd.length > 0,
  };
}

/** Saves tl on the project; p.shotEdits is cleared because the timeline now holds them. */
export function commitTimeline(p: Project, tl: Timeline): Project {
  return { ...p, timeline: tl, shotEdits: {} };
}

/**
 * A timeline change: the first one builds the default timeline from the current edit (p.shotEdits move into it).
 * f gets the timeline with its auto items synced to edit; it returns a timeline, or { tl, p } (detach) to change the project too.
 * A refused detach ({ refused }) commits nothing: p comes back as the same object (R21).
 * f returning its input unchanged = no commit (no undo step, nothing saved): p comes back as the same object (R30).
 */
export function withTimeline(p: Project, edit: Edit, f: (tl: Timeline) => Timeline | { tl: Timeline; p: Project; refused?: string }): Project {
  const tl = syncAuto(p.timeline ?? defaultTimeline(edit, p), edit, p);
  const r = f(tl);
  if ('tracks' in r) return r === tl ? p : commitTimeline(p, r);
  if (r.tl === tl && r.p === p) return p;
  return r.refused ? p : commitTimeline(r.p, r.tl);
}

export function snapOf(p: Project): Snap {
  const look = Object.fromEntries(LOOK.map((k) => [k, p[k]])) as Snap['look'];
  const clips = { brolls: p.brolls, userSfx: p.userSfx, music: p.music };
  return p.timeline ? { timeline: p.timeline, ...clips, look } : { shotEdits: p.shotEdits, ...clips, look };
}

export function applySnap(p: Project, s: Snap): Project {
  return { ...p, ...s.look, timeline: s.timeline, shotEdits: s.timeline ? {} : s.shotEdits ?? {}, brolls: s.brolls, userSfx: s.userSfx, music: s.music };
}

/** Which undoable fields differ by reference: the look keys, then timeline, shotEdits, brolls, userSfx, music. */
export function changedKeys(a: Project, b: Project): string[] {
  return [...LOOK, 'timeline', 'shotEdits', 'brolls', 'userSfx', 'music'].filter((k) => a[k as LookKey] !== b[k as LookKey]);
}

/** One shot's override set or cleared (null = back to auto). null values (mg: null, broll: null) are real overrides. */
export function patchShotEdits(cur: Record<string, ShotEdit>, key: string, patch: ShotEdit | null): Record<string, ShotEdit> {
  const next = { ...cur };
  if (patch && Object.values(patch).some((v) => v !== undefined)) next[key] = patch; else delete next[key];
  return next;
}

/** A shot-edits change: into the saved timeline when there is one (through commitTimeline), else into p.shotEdits as before. */
export function withShotEdits(p: Project, f: (cur: Record<string, ShotEdit>) => Record<string, ShotEdit>): Partial<Project> {
  return p.timeline ? commitTimeline(p, { ...p.timeline, shotEdits: f(p.timeline.shotEdits) }) : { shotEdits: f(p.shotEdits ?? {}) };
}

/** The edit to render: old projects exactly as before; with a timeline, its cuts, its shot edits, its hand captions and its track flags (R15). */
export function renderEdit(p: Pick<Project, 'words' | 'srcDur' | 'seed' | 'shotEdits' | 'cutout' | 'timeline' | 'layoutMix' | 'noZoom' | 'plan' | 'recipe' | 'rules'>, pack: Pack, o: { hook?: HookStyle } = {}): Edit {
  const e = editOf(p, pack, o); return p.rules ? { ...e, hide: hideCuts(e) } : e;
}
function editOf(p: Parameters<typeof renderEdit>[0], pack: Pack, o: { hook?: HookStyle }): Edit {
  const base = { cutout: p.cutout !== false, hook: o.hook, ...(hasWeights(p.layoutMix) && { layouts: p.layoutMix }), ...(p.noZoom && { noZoom: true }) };
  const look = { layouts: hasWeights(p.layoutMix) ? p.layoutMix! : groupById(pack.group).layouts, cutout: p.cutout !== false, seed: p.seed, ...(p.recipe && { skin: p.recipe }) };
  const tl = p.timeline;
  if (!tl) return planEdit(buildEdit(p.words, p.srcDur, pack, p.seed, { edits: p.shotEdits, ...base }), p.plan, look);
  const segs = timelineSegs(tl);
  const auto = buildEdit(p.words, p.srcDur, pack, p.seed, { ...base, segs, edits: tl.shotEdits });
  const live = autoLive(tl);
  let edits = shotEditsOf(tl, auto);
  // R15: a hidden Text / B-roll track switches its automatic content off, as a detach does per shot.
  // R20: panel and card layouts are empty without their text, so those shots play full (a card layout showing a clip keeps it).
  if (!live.text || !live.broll) edits = Object.fromEntries(auto.shots.map((s) => {
    const ed: ShotEdit = { ...edits[s.key], ...(!live.text && { mg: null }), ...(!live.broll && { broll: undefined }) };
    const lay = ed.layout ?? s.layout;
    if (!live.text && TEXT_LAYOUTS.has(lay) && !showsBroll({ layout: lay, broll: ed.broll })) ed.layout = 'full';
    return [s.key, ed];
  }));
  const e = buildEdit(p.words, p.srcDur, pack, p.seed, { ...base, segs, edits });
  // R24: live hand captions replace the auto ones; with none, the auto captions show only while their track is live
  return planEdit({ ...e, caps: capsFromTimeline(tl, e.segs) ?? (live.captions ? e.caps : []) }, p.plan, look);
}

/** Focus is in a text field, so Cmd/Ctrl+Z belongs to it. Sliders, colour pickers and buttons don't count. */
export function isTypingTarget(el: { tagName?: string; type?: string; isContentEditable?: boolean } | null): boolean {
  if (!el) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
  return el.tagName === 'INPUT' && !/^(range|color|checkbox|radio|button|submit|reset|file|image)$/.test(el.type ?? 'text');
}
