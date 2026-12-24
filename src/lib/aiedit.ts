// The AI edit setup's choices -> a fresh timeline. Pure (no DOM), so Node tests run it.
import { buildEdit, cutPauses, hasWeights, type Seg } from './style.ts';
import { packById, type Aspect } from './packs.ts';
import { SOUND_DEFAULT, soundOf } from './sound.ts';
import { defaultTimeline, liveTrack, type Timeline } from './tracks.ts';
import { commitTimeline } from './undo.ts';
import { cutRetakes } from './retakes.ts';
import { creativeItems, withCreative, hasCreative } from './creative.ts';
import { autoBroll, placeAuto } from './automatch.ts';
import { planClips, type Plan } from './director.ts';
import { smartPlan, type ClipHit } from './smart.ts';
import { libraryOn } from './meaning.ts';
import type { Face } from './rules.ts';
import { paceOf, recipeFor } from './recipes.ts';
import type { NameFields } from './brollname.ts';
import type { LibRow } from './libindex.ts';
import type { Project } from './db.ts';

export interface AiChoices { cuts: boolean; broll: boolean; cleanup: boolean; effects: boolean; subtitles: boolean; creative: boolean;
  /** Who writes the scenes: the app's own script reader, or Claude (automatic shots until its plan is loaded). */
  director?: 'smart' | 'claude'; aspect: Aspect; face: Face }
export const AI_DEFAULTS: Omit<AiChoices, 'aspect' | 'face'> = { cuts: true, broll: true, cleanup: true, effects: true, subtitles: true, creative: false, director: 'smart' };

/** Main Video cuts: pauses plus retakes, or the whole source as one piece. */
export function aiSegs(p: Pick<Project, 'words' | 'srcDur' | 'quiet'>, cuts: boolean): Seg[] {
  return cuts ? cutRetakes(p.words, cutPauses(p.words, p.srcDur, p.quiet)) : [{ srcS: 0, srcE: p.srcDur, outS: 0, outE: p.srcDur }];
}

/**
 * Builds p.timeline from scratch with the choices applied (any saved timeline and its hand edits are replaced; the look stays).
 * Effects: zoom + built-in SFX (on brings back the default SFX only when the list is empty). Cleanup: export's noise gate (Create).
 */
export function runAiEdit(p: Project, c: AiChoices, rows: (LibRow & { fields: NameFields })[], clips: ClipHit[] = [], plan?: Plan): Project {
  const sfx = soundOf(p.sound).sfx;
  const q: Project = {
    ...p, aspect: c.aspect, face: { ...(p.face?.h && { h: p.face.h }), ...c.face }, captions: c.subtitles, cleanup: c.cleanup, noZoom: !c.effects, shotEdits: {}, timeline: undefined,
    rules: true, recipe: p.recipe ?? recipeFor(p.templateId), // a project from before recipes gets its template's now
    sound: { ...p.sound, sfx: c.effects ? (sfx.length ? sfx : SOUND_DEFAULT.sfx) : [] },
  };
  const segs = aiSegs(q, c.cuts);
  if (plan) q.plan = plan; // Claude's
  else if (c.director === 'smart') q.plan = smartPlan(q.words, q.srcDur, { clips: c.broll ? clips : [], segs, effects: c.effects, pace: paceOf(q) });
  else if (q.plan?.by) q.plan = undefined;
  const base = packById(q.packId === 'auto' ? q.autoPackId : q.packId);
  const pack = { ...base, group: q.group && q.group !== 'auto' ? q.group : base.group, motif: q.motif && q.motif !== 'auto' ? q.motif : base.motif };
  const edit = buildEdit(q.words, q.srcDur, pack, q.seed, {
    segs, edits: {}, cutout: q.cutout !== false, hook: q.hookStyle && q.hookStyle !== 'auto' ? q.hookStyle : undefined,
    ...(hasWeights(q.layoutMix) && { layouts: q.layoutMix }), ...(q.noZoom && { noZoom: true }),
  });
  let tl = defaultTimeline(edit, q);
  if (q.plan) tl = planClips(tl, q.plan, edit, q.recipe);
  else if (c.broll) tl = placeAuto(tl, autoBroll(edit, rows, { aspect: c.aspect }).placements, rows);
  if (c.creative) tl = withCreative(tl, creativeItems(edit, q.seed, c.face));
  return commitTimeline(q, carryAudio(p.timeline, tl, edit.duration));
}

/**
 * I3: the old timeline's hand music / SFX / audio items (Music "+" beds, detached effects, library audio) onto the new
 * timeline: live tracks onto its first live track of the kind, a muted track as a muted copy (it stays silent).
 * A "+" bed spans the new edit; a built-in effect the new auto SFX list plays again is dropped (it would double).
 */
function carryAudio(old: Timeline | undefined, tl: Timeline, dur: number): Timeline {
  for (const t of old?.tracks ?? []) {
    if (t.kind !== 'music' && t.kind !== 'sfx' && t.kind !== 'audio') continue;
    const hand = t.items.filter((i) => i.props.auto !== true && !(t.kind === 'sfx' && i.props.sfx))
      .map((i) => (i.props.bed === true ? { ...i, end: dur } : i));
    if (hand.length) tl = t.muted ? { ...tl, tracks: [...tl.tracks, { ...t, items: hand }] } : liveTrack(tl, t.kind, hand);
  }
  return tl;
}

/** What the setup screen starts with: a fresh project gives AI_DEFAULTS; a template's no-zoom or an earlier run's choices show as they are. */
export function aiChoicesOf(p: Project): AiChoices {
  return {
    cuts: true, broll: libraryOn(), cleanup: p.cleanup ?? true, effects: !p.noZoom && soundOf(p.sound).sfx.length > 0, subtitles: p.captions,
    creative: hasCreative(p.timeline), director: p.plan?.by === 'smart' || (!p.plan && !p.timeline) ? 'smart' : 'claude', aspect: p.aspect, face: p.face,
  };
}
