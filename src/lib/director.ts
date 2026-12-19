// The Director: a scene plan written for one script. Claude writes it (a JSON file plus its pictures), the user loads it in the editor, and it
// takes the place of the rule-made shots. Every time in a plan is in seconds of the raw video, on the word it belongs to, so cutting pauses
// never moves a cue off its word. Pure: no DOM. Drawing is in scenedraw.ts.
import type { CapGroup, Edit, Seg, Shot } from './style.ts';
import type { LibRow } from './libindex.ts';
import { placeAuto } from './automatch.ts';
import type { Timeline } from './tracks.ts';

/** x, y, w, h as shares of a picture (0..1). */
export type Box = [number, number, number, number];
/** One line of a title. at: it appears; mark: the highlighter swipes; strike: the red pen crosses it out; red: the words in red. */
export interface TitleLine { text: string; at: number; mark?: number; strike?: number; red?: string }
/** Text that types itself between two moments. */
export interface Typed { text: string; at: number; to: number }
export type PenMark = { kind: 'ring' | 'tick' | 'line'; at: number; box: Box };

/** One thing a graphic shows, on the word that names it. */
export interface Cue { text: string; icon?: string; at: number }
export type MockId = 'mindmap' | 'notes' | 'sheet' | 'doc' | 'dash' | 'calendar' | 'image' | 'video' | 'audio' | 'code' | 'chat' | 'mail' | 'web' | 'room' | 'qr' | 'palette' | 'progress' | 'files' | 'game' | 'post' | 'slides';
/** A motion graphic made from the words alone (smart.ts writes it, smartdraw.ts draws it). */
export type Graphic =
  | { kind: 'search'; type: Typed; send: number }
  | { kind: 'site'; url: Typed; head: string }
  | { kind: 'count'; value: number; from?: number; pre?: string; post?: string; label: string; at: number; to: number; of?: number; timer?: true }
  | { kind: 'tiles' | 'hub' | 'steps'; items: Cue[]; head: string }
  | { kind: 'checks'; items: Cue[] }
  | { kind: 'flow'; a: Cue; b: Cue }
  | { kind: 'versus'; a: Cue; b?: Cue; strike?: number }
  | { kind: 'trend'; up: boolean; text: string; at: number }
  | { kind: 'many'; text: string; icon: string; at: number }
  | { kind: 'mock'; what: MockId; text: string; at: number }
  /** The line itself, set big, each word on its moment. tone: a problem or a result. */
  | { kind: 'text'; words: { text: string; at: number; key?: true }[]; tone?: 'bad' | 'good' }
  | { kind: 'idea'; icon: string; text: string; at: number };

export interface Scene {
  start: number;
  /** face: the speaker full screen. page: the paper desk. clip: a B-roll clip from the library, full screen. */
  on: 'face' | 'page' | 'clip';
  /** face: 1 = as filmed, 1.2 = tighter. dim: 0..1 darker. */
  zoom?: number; dim?: number;
  title?: { lines: TitleLine[]; pos?: 'top' | 'bottom' | 'middle'; hand?: boolean };
  /** A small taped paper tag in the top corner. */
  tag?: { text: string; at: number };
  phone?: { name: string; place?: 'centre' | 'right'; from?: 'below' | 'centre' | 'right'; hello?: string; tap?: number; asked?: { text: string; pic?: string }; type?: Typed[]; send?: number };
  notes?: { text: string; colour: 'yellow' | 'pink' | 'blue'; at: number }[];
  /** A picture pinned to the desk. here: it is already lying there from the scene before. */
  picture?: { pic: string; crop?: Box; at: number; here?: boolean; camera?: { at: number; zoom: number; x: number; y: number }[]; pen?: PenMark[]; lift?: { crop: Box; at: number }[] };
  /** The speaker in a taped photo, with pictures sliding in under him. */
  desk?: { pics: { pic: string; crop?: Box; at: number }[] };
  comment?: { hint: string; text: Typed; send: number; button: string; sub?: { text: string; at: number } };
  /** File name of the clip in the connected library. */
  clip?: string;
  /** A motion graphic on the page. */
  graphic?: Graphic;
  /** 'pack': the page and titles take the template's colours and fonts, not the paper desk's. Set from the plan. */
  look?: 'pack';
}
/** A library sound (file) or a built-in one (fx) on an exact moment. len: seconds to play; vol: 1 = as it is. */
export interface PlanSound { at: number; file?: string; fx?: 'whoosh' | 'click' | 'capture' | 'pop'; len?: number; vol?: number; /** Its loudest point lands on the moment, not its start: a slap with a rustle before it. */ peak?: boolean }
export interface Plan {
  /** Who wrote it; missing = a file the user loaded. */
  by?: 'smart';
  look?: 'pack';
  name: string; end: number; scenes: Scene[]; sounds?: PlanSound[];
  /** The music drops almost away between these moments. */
  quiet?: { at: number; to: number }[];
  /** Filled in when the plan is loaded. */
  pics?: Record<string, Blob>; files?: Record<string, Blob>; clips?: Record<string, LibRow>;
}

/** Raw-video seconds -> edit seconds. A moment inside a removed pause becomes the cut itself. */
export function toOut(segs: Seg[], t: number): number {
  for (const g of segs) { if (t < g.srcS) return g.outS; if (t <= g.srcE) return g.outS + (t - g.srcS); }
  return segs.at(-1)?.outE ?? t;
}

const TIMES = new Set(['at', 'to', 'mark', 'strike', 'send', 'tap', 'start']);
/** The same scene with every moment on the edit's clock. */
export function retime<T>(x: T, segs: Seg[]): T {
  if (Array.isArray(x)) return x.map((v) => retime(v, segs)) as T;
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, TIMES.has(k) && typeof v === 'number' ? toOut(segs, v) : retime(v, segs)])) as T;
}

/** True when the scene paints the whole frame itself, so the speaker isn't drawn under it. */
export const covers = (s: Scene | undefined): boolean => !!s && s.on === 'page';

/** What the Director needs to write a plan: every word with the app's own times. */
export const scriptFile = (p: { name: string; srcDur: number; words: { w: string; s: number; e: number }[] }): string =>
  JSON.stringify({ name: p.name, seconds: +p.srcDur.toFixed(2), words: p.words.map((w) => [+w.s.toFixed(2), +w.e.toFixed(2), w.w.trim()]) });

const bare = (t: string) => t.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}'/ ]/gu, ' ').replace(/(^|\s)\//g, '$1').split(/\s+/).filter(Boolean);
/** Every text a scene shows, with the moment it is there. Typing counts from when it is done. */
function texts(s: Scene): { text: string; at: number }[] {
  const g = s.graphic, t: { text: string; at: number }[] = [...(s.title?.lines ?? []), ...(s.tag ? [s.tag] : []), ...(s.notes ?? []), ...(s.phone?.type ?? []), ...(s.comment ? [{ text: s.comment.text.text, at: s.comment.text.at }, ...(s.comment.sub ? [s.comment.sub] : [])] : [])];
  if (!g) return t;
  if ('items' in g) return [...t, ...g.items, ...('head' in g && g.head ? [{ text: g.head, at: s.start }] : [])];
  switch (g.kind) {
    case 'search': return [...t, g.type];
    case 'site': return [...t, g.url, { text: g.head, at: g.url.to }];
    case 'count': return [...t, { text: `${g.value} ${g.post ?? ''} ${g.label}`, at: g.at }];
    case 'flow': case 'versus': return [...t, g.a, ...(g.b ? [g.b] : [])];
    case 'text': return [...t, ...g.words];
    default: return [...t, g];
  }
}
/** A caption that only repeats what the graphic already says. One word missing from the graphic, and the caption stays: nothing spoken is lost. */
function repeated(c: CapGroup, shots: Shot[]): boolean {
  const s = shots.find((x) => c.outS >= x.outS - 1e-6 && c.outS < x.outE)?.scene; if (!s) return false;
  const seen = texts(s).flatMap((x) => bare(x.text).map((w) => ({ w, at: x.at })));
  return c.words.length > 0 && c.words.every((w) => bare(w.w).every((b) => seen.some((x) => x.w === b && x.at <= w.s + 0.45)));
}

/** The edit with the plan's scenes as its shots. Cuts, words and sound stay the edit's own. */
export function planEdit(e: Edit, plan: Plan | undefined): Edit {
  if (!plan) return e;
  const at = plan.scenes.map((s) => toOut(e.segs, s.start));
  const shots: Shot[] = plan.scenes.flatMap((s, i) => {
    const outS = i === 0 ? 0 : at[i], outE = i + 1 < at.length ? at[i + 1] : e.duration;
    if (outE - outS < 1 / 30) return []; // its words were cut out
    const zoom = s.zoom ?? 1, layout = zoom > 1 ? ('punch' as const) : ('full' as const);
    return [{ key: `plan${i}`, outS, outE, layout, auto: layout, zoom, text: e.words.filter((w) => w.s >= outS && w.s < outE).map((w) => w.w.trim()).join(' '), kw: '', scene: { ...retime(s, e.segs), ...(plan.look && { look: plan.look }) } }];
  });
  if (!shots.length) return e;
  // A caption never crosses a scene change: it splits there, and the one before it is gone by the cut.
  const cuts = shots.slice(1).map((s) => s.outS), part = (t: number) => cuts.filter((c) => c <= t + 0.12).length; // a word a hair before the cut belongs to the new scene
  const caps = e.caps.flatMap((c) => {
    const groups: CapGroup[] = [];
    for (const w of c.words) { const g = groups.at(-1); if (g && part(g.words[0].s) === part(w.s)) g.words.push(w); else groups.push({ outS: Math.max(w.s, part(w.s) ? cuts[part(w.s) - 1] : 0), outE: w.e, words: [w] }); }
    return groups.map((g, i) => ({ ...g, outE: Math.min(i + 1 < groups.length ? groups[i + 1].outS : c.outE, cuts[part(g.words[0].s)] ?? Infinity) }));
  });
  return { ...e, shots, caps: caps.map((c) => (repeated(c, shots) ? { ...c, shown: true as const } : c)), hookEnd: 0 };
}

/** The plan's library clips on the B-roll track, in place of whatever was there. */
export function planClips(tl: Timeline, plan: Plan, e: Edit): Timeline {
  const clean = { ...tl, tracks: tl.tracks.map((t) => (t.kind === 'broll' ? { ...t, items: t.items.filter((i) => i.props.auto === true) } : t)) };
  const rows = Object.values(plan.clips ?? {});
  const spots = planEdit(e, plan).shots.flatMap((s) => { const r = s.scene?.clip && plan.clips?.[s.scene.clip]; return r ? [{ shotKey: s.key, start: s.outS, end: s.outE, rowId: r.id, score: 0 }] : []; });
  return placeAuto(clean, spots, rows);
}

/** The B-roll track without the clips a plan put there. */
export const dropPlanClips = (tl: Timeline): Timeline => ({ ...tl, tracks: tl.tracks.map((t) => (t.kind === 'broll' ? { ...t, items: t.items.filter((i) => !String(i.props.shotKey ?? '').startsWith('plan')) } : t)) });

/** Names of the pictures, library clips and library sounds a plan needs. */
export function planNeeds(p: Plan): { pics: string[]; clips: string[]; files: string[] } {
  const pics = new Set<string>();
  for (const s of p.scenes) { if (s.picture) pics.add(s.picture.pic); if (s.phone?.asked?.pic) pics.add(s.phone.asked.pic); s.desk?.pics.forEach((d) => pics.add(d.pic)); }
  return { pics: [...pics], clips: [...new Set(p.scenes.flatMap((s) => (s.clip ? [s.clip] : [])))], files: [...new Set((p.sounds ?? []).flatMap((s) => (s.file ? [s.file] : [])))] };
}

/** Reads a plan file. Throws an Error whose message says which scene is wrong, so a broken plan never half-loads. */
export function readPlan(text: string): Plan {
  let p: Plan;
  try { p = JSON.parse(text) as Plan; } catch { throw new Error('That file is not a scene plan.'); }
  if (!p || !Array.isArray(p.scenes) || !p.scenes.length || typeof p.end !== 'number') throw new Error('That file is not a scene plan.');
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  p.scenes.forEach((s, i) => {
    const bad = (why: string) => { throw new Error(`Scene ${i + 1}: ${why}.`); };
    const end = p.scenes[i + 1]?.start ?? p.end;
    if (!['face', 'page', 'clip'].includes(s.on)) bad('unknown type');
    if (!num(s.start) || !(s.start < end)) bad('its time is not before the next scene');
    if (i === 0 && s.start !== 0) bad('the first scene must start at 0');
    if (s.on === 'clip' && !s.clip) bad('no clip named');
    const walk = (x: unknown): void => {
      if (Array.isArray(x)) return x.forEach(walk);
      if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (TIMES.has(k) && k !== 'start' && (!num(v) || (v as number) < s.start - 0.001 || (v as number) > end + 0.001)) bad(`"${k}" at ${String(v)}s is outside the scene`); walk(v); }
    };
    walk(s);
  });
  for (const s of p.sounds ?? []) if (!num(s.at) || s.at > p.end || (!s.file && !s.fx)) throw new Error('A sound in the plan has no time or no file.');
  for (const q of p.quiet ?? []) if (!num(q.at) || !(q.to > q.at)) throw new Error('A quiet moment in the plan has no length.');
  return { name: String(p.name ?? 'Scene plan'), end: p.end, scenes: p.scenes, sounds: p.sounds, quiet: p.quiet };
}
