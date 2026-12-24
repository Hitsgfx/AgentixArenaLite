// The Director: a scene plan written for one script. Claude writes it (a JSON file plus its pictures), the user loads it in the editor, and it
// takes the place of the rule-made shots. Every time in a plan is in seconds of the raw video, on the word it belongs to, so cutting pauses
// never moves a cue off its word. Pure: no DOM. Drawing is in scenedraw.ts.
import { NEEDS_CUT, pickWeighted, rng, type CapGroup, type Edit, type Seg, type Shot } from './style.ts';
import { lockupFromWords } from './kinetic.ts';
import { iconForText } from './icons.ts';
import { FILL, wordWeight } from './keyword.ts';
import { SET_LAYOUTS } from './layouts.ts';
import type { Skin } from './recipes.ts';
import { figure } from './talk.ts';
import type { LayoutKind } from './packs';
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
export type MockId = 'mindmap' | 'notes' | 'sheet' | 'doc' | 'dash' | 'calendar' | 'image' | 'video' | 'audio' | 'code' | 'chat' | 'mail' | 'web' | 'room' | 'qr' | 'palette' | 'progress' | 'files' | 'game' | 'post' | 'slides' | 'cube' | 'plant' | 'robot';
/** One column of a chart. of: how many columns it will have in the end, so nothing moves when the next one comes. */
export interface Bar extends Cue { value: number; of?: number }
/** One spoken word set as type, on the moment it is said. */
export interface TypeWord { text: string; at: number; key?: true; /** Starts a new group: the words before it go. */ cut?: true }
/** A motion graphic made from the words alone (smart.ts writes it, smartdraw.ts draws it). */
export type Graphic =
  | { kind: 'search'; type: Typed; send: number }
  | { kind: 'site'; url: Typed; head: string }
  | { kind: 'count'; value: number; from?: number; pre?: string; post?: string; label: string; at: number; to: number; of?: number; timer?: true; /** He says it went up or down. */ way?: 'up' | 'down' }
  /** Two or more figures of one kind, as columns. */
  | { kind: 'bars'; items: Bar[]; pre?: string; post?: string }
  /** A message arrived. */
  | { kind: 'notify'; icon: string; text: string; at: number; many?: true }
  /** What somebody said, as a message. me: he says it himself. */
  | { kind: 'chat'; words: TypeWord[]; me?: true }
  | { kind: 'tiles' | 'hub' | 'steps'; items: Cue[]; head: string }
  | { kind: 'checks'; items: Cue[]; head?: string }
  | { kind: 'flow'; a: Cue; b: Cue }
  | { kind: 'versus'; a: Cue; b?: Cue; strike?: number }
  | { kind: 'trend'; up: boolean; text: string; at: number }
  | { kind: 'many'; text: string; icon: string; at: number }
  | { kind: 'mock'; what: MockId; text: string; at: number }
  /** The line itself, set big, each word on its moment. tone: a problem or a result. */
  | { kind: 'text'; words: TypeWord[]; tone?: 'bad' | 'good' }
  | { kind: 'idea'; icon: string; text: string; at: number };

export interface Scene {
  start: number;
  /** face: the speaker full screen. page: the paper desk. clip: a B-roll clip from the library, full screen. */
  on: 'face' | 'page' | 'clip';
  /** face: 1 = as filmed, 1.2 = tighter. dim: 0..1 darker. */
  zoom?: number; dim?: number;
  title?: { lines: TitleLine[]; pos?: 'top' | 'bottom' | 'middle'; hand?: boolean };
  /** All its words as they are said, for a recipe's type (skins.ts), which shows them a few at a time. Only on scenes with a title or a text graphic. */
  said?: TypeWord[];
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
  /** The user put the speaker back here: a new plan for the same video keeps it. */
  kept?: true;
}
/** A library sound (file) or a built-in one (fx) on an exact moment. len: seconds to play; vol: 1 = as it is. */
export interface PlanSound { at: number; file?: string; fx?: 'whoosh' | 'click' | 'capture' | 'pop'; len?: number; vol?: number; /** Its loudest point lands on the moment, not its start: a slap with a rustle before it. */ peak?: boolean }
export interface Plan {
  /** Who wrote it, in the app; missing = a file the user loaded. */
  by?: 'smart' | 'claude';
  look?: 'pack';
  /** Written with the pace rules (recipes.ts): never more than `pages` graphics alone in a row. Missing = an older plan, drawn as it was. */
  pages?: number;
  /** Claude edit: its own answer, so a change can be asked for, the skills it used and what the check still found. */
  claude?: { out: import('./claudeschema').ClaudeOut; skills: string[]; left: string[]; missing: string };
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

export const SCENE_TIMES = new Set(['at', 'to', 'mark', 'strike', 'send', 'tap', 'start']);
/** The same scene with every moment on the edit's clock. */
export function retime<T>(x: T, segs: Seg[]): T {
  if (Array.isArray(x)) return x.map((v) => retime(v, segs)) as T;
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, SCENE_TIMES.has(k) && typeof v === 'number' ? toOut(segs, v) : retime(v, segs)])) as T;
}

/** True when the scene paints the whole frame itself, so the speaker isn't drawn under it. */
export const covers = (s: Scene | undefined): boolean => !!s && s.on === 'page';

/** What the Director needs to write a plan: every word with the app's own times. */
export const scriptFile = (p: { name: string; srcDur: number; words: { w: string; s: number; e: number }[] }): string =>
  JSON.stringify({ name: p.name, seconds: +p.srcDur.toFixed(2), words: p.words.map((w) => [+w.s.toFixed(2), +w.e.toFixed(2), w.w.trim()]) });

const bare = (t: string) => t.replace(/(\d)[.,](?=\d)/g, '$1').toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}'/ ]/gu, ' ').replace(/(^|\s)\//g, '$1').split(/\s+/).filter(Boolean);
/** Every text a scene shows, with the moment it is there. Typing counts from when it is done. */
export function texts(s: Scene): { text: string; at: number }[] {
  const g = s.graphic, t: { text: string; at: number }[] = [...(s.title?.lines ?? []), ...(s.tag ? [s.tag] : []), ...(s.notes ?? []), ...(s.phone?.type ?? []), ...(s.comment ? [{ text: s.comment.text.text, at: s.comment.text.at }, ...(s.comment.sub ? [s.comment.sub] : [])] : [])];
  if (!g) return t;
  if (g.kind === 'bars') return [...t, ...g.items.map((b) => ({ text: `${figure(b.value, g.pre, g.post)} ${b.text}`, at: b.at }))];
  if ('items' in g) return [...t, ...g.items, ...('head' in g && g.head ? [{ text: g.head, at: s.start }] : [])];
  switch (g.kind) {
    case 'search': return [...t, g.type];
    case 'site': return [...t, g.url, { text: g.head, at: g.url.to }];
    case 'count': return [...t, { text: `${g.value} ${g.post ?? ''} ${g.label}`, at: g.at }];
    case 'flow': case 'versus': return [...t, g.a, ...(g.b ? [g.b] : [])];
    case 'text': case 'chat': return [...t, ...g.words];
    default: return [...t, g];
  }
}
/** Every text of a shot, from its scene or from the look's own layout. */
export const shownIn = (s: Shot): { text: string; at: number }[] => (s.scene ? texts(s.scene) : [{ text: s.mg?.kind === 'word' ? `${s.mg.small} ${s.mg.big}` : s.mg?.kind === 'keyword' ? s.mg.text : s.behind ?? '', at: s.outS }]);
/** A caption that only repeats what the graphic already says. One word missing from the graphic, and the caption stays: nothing spoken is lost. */
function repeated(c: CapGroup, shots: Shot[], all = false): boolean {
  const s = shots.find((x) => c.outS >= x.outS - 1e-6 && c.outS < x.outE); if (!s) return false;
  const seen = shownIn(s).flatMap((x) => bare(x.text).map((w) => ({ w, at: x.at })));
  const on = (b: string, w: { s: number }) => seen.some((x) => x.w === b && x.at <= w.s + 0.45), small = (b: string) => !all && FILL.has(b); // all: every word counts, "to" and "gave" too
  // every real word is already on screen: little words (the, is, a) don't make it news
  return c.words.some((w) => bare(w.w).some((b) => on(b, w))) && c.words.every((w) => bare(w.w).every((b) => small(b) || on(b, w))); // a lone \u201cthe\u201d the graphic already shows is hidden too
}

/** The look's own layouts and their weights, so a smart plan is laid out like the rest of its template. */
export interface LookMix { layouts: Partial<Record<LayoutKind, number>>; cutout: boolean; seed: number; skin?: Skin }
/** Layouts that can hold a drawn graphic beside the speaker. The others keep their graphics on a full page. */
const SHARES = new Set<LayoutKind>(['split', 'stacked', 'circle', 'arch', 'polaroid', 'frame', 'page', 'phone', 'compare', 'band']);
/** A recipe's graphics that need the whole page: a browser or a search has no room above his head. */
export const wholePage = (g: Graphic): boolean => g.kind === 'site' || g.kind === 'search' || g.kind === 'many' || ('items' in g && g.items.length > 4);
/** Drawn down to the bottom of its room, where the half-and-half layout has its captions. */
const low = (g: Graphic): boolean => g.kind === 'bars' || (g.kind === 'count' && !!g.way);
/** Half a screen is too small for a long list or a mind map. */
const fitsHalf = (g: Graphic): boolean => ('items' in g ? g.items.length <= (g.kind === 'steps' || g.kind === 'bars' ? 4 : 3) : g.kind === 'text' ? g.words.length <= 7 : g.kind !== 'site' && g.kind !== 'search');
/**
 * A smart plan in the look's layouts: a speaker scene with a title becomes that layout, drawn exactly as the look draws it; a graphic shares the
 * frame with him where the layout has room. The opening, the comment box and the phone keep their own scenes. Picked live, so another template
 * lays the same plan out its own way.
 */
function dress(shots: Shot[], look: LookMix, pages = Infinity): void {
  if (look.skin) return staged(shots, look.skin);
  const mix = { ...look.layouts }, r = rng(look.seed);
  if (!look.cutout) for (const [k, to] of Object.entries({ ...NEEDS_CUT, behind: 'full' }) as [LayoutKind, LayoutKind][]) if (mix[k]) { mix[to] = (mix[to] ?? 0) + mix[k]!; delete mix[k]; }
  if (mix.broll) { mix.full = (mix.full ?? 0) + mix.broll; delete mix.broll; } // clips come from exact matches only
  // a short video has few scenes: full frame takes at most half of them, so the look's own layouts are really seen
  const own = Object.entries(mix).reduce((n, [k, v]) => n + (k === 'full' || k === 'punch' ? 0 : v ?? 0), 0), wide = (mix.full ?? 0) + (mix.punch ?? 0);
  if (own && wide > own) { if (mix.full) mix.full *= own / wide; if (mix.punch) mix.punch *= own / wide; }
  let before: LayoutKind | undefined, last: LayoutKind | undefined, beat = false; // beat: he came back on camera, so the next graphic starts a new idea
  shots.forEach((s, i) => {
    const c = s.scene!, skip = [before, ...(beat && c.graphic ? [last] : [])].filter((x): x is LayoutKind => !!x && x !== 'full' && x !== 'punch' && x !== 'poster');
    const L = pickWeighted<LayoutKind>(r, mix, new Set(skip), { full: 1 }); // drawn for every scene, so one scene never reshuffles the rest; a new idea gets another layout of the look
    if (c.on === 'face') beat = true;
    if (i === 0 || c.comment || c.tag || c.phone || c.on === 'clip') { before = undefined; return; }
    before = undefined; // only a layout that was really used is skipped next time
    const g = c.graphic, own = !!g && SET_LAYOUTS.includes(L) && (g.kind === 'idea' || g.kind === 'text'); // a plain line on a page: the look's own set says it instead
    if (g && !own) { beat = false; if (SHARES.has(L) && fitsHalf(g) && !(L === 'split' && low(g))) { s.panel = L; before = L; last = L; } return; }
    if ((!own && (c.on !== 'face' || !c.title?.lines.length)) || L === 'full' || L === 'punch') return;
    before = L;
    const ws = (g?.kind === 'idea' ? g.text : g?.kind === 'text' ? g.words.map((w) => w.text).join(' ') : c.title!.lines.map((l) => l.text).join(' ')).split(' '), say = ws.join(' ').toLowerCase().replace(/^./, (x) => x.toUpperCase()), score = (w: string) => wordWeight(w) - (FILL.has(w.toLowerCase()) ? 20 : 0), big = [...ws].sort((a, b) => score(b) - score(a))[0];
    if (L === 'poster') { if (s.outE - s.outS > 1.1) s.scene = { start: c.start, on: 'page', look: c.look, graphic: { kind: 'text', words: c.title!.lines.flatMap((l) => l.text.split(' ').map((w) => ({ text: w, at: l.at, ...(w === big && { key: true as const }) }))) } }; return; }
    const no = /^(NOT|NEVER|NO|NOBODY|NOTHING)$|N['’]T$/, at = ws.indexOf(big); if (L === 'behind' && ws.some((w) => no.test(w))) return; // one big word alone would say the opposite
    const end = ws.at(-1)!, lock = ws.length > 5 || ws.length < 3 || (at > 0 && at < ws.length - 1 && score(end) < 1) ? { small: '', big: say, order: undefined } : lockupFromWords(say.split(' '), at > 0 ? end : big); // every word of the title stays: the big one is its first or its last
    Object.assign(s, { scene: undefined, layout: L, auto: L, zoom: 1, kw: big, text: s.text, ...(L === 'behind' ? { behind: big } : { mg: L === 'split' || L === 'circle' || L === 'card' ? { kind: 'keyword', text: say, sub: '', icon: iconForText(say, 'star') } : { kind: 'word', small: lock.small, big: lock.big, order: lock.order } }), ...(L === 'card' && { card: 'editorial' }) });
  });
  // 16:9 puts every graphic beside him: he changes side after three graphics in a row, or after two when a new idea starts
  let side = false, run = 0; beat = false;
  for (const s of shots) {
    const c = s.scene;
    if (!c) { beat = true; continue; } // a titled speaker scene now drawn in the look's own layout
    if (c.on === 'page' && c.graphic && !c.comment && !c.phone) { if (run >= 3 || (beat && run >= 2)) { side = !side; run = 0; } run++; beat = false; if (side) s.mirror = true; }
    else if (c.on === 'face') beat = true;
  }
  // too many pages in a row: the next graphic shares the frame with him, in one of the look's own layouts when it has one
  const own2 = (Object.entries(look.layouts) as [LayoutKind, number][]).filter(([k, v]) => v > 0 && SHARES.has(k)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'frame'; run = 0;
  for (const s of shots) {
    const c = s.scene; if (!c || !covers(c) || s.panel) { run = 0; continue; }
    if (run >= pages && c.graphic && fitsHalf(c.graphic)) { s.panel = own2 === 'split' && low(c.graphic) ? 'frame' : own2; run = 0; } else run++;
  }
}
/**
 * A recipe's staging, from the first scene on: he and the graphic share the frame. A title is set as the words he says. A graphic takes the page when
 * it needs the room, or now and then after two shared shots, so the picture changes.
 */
function staged(shots: Shot[], skin: Skin): void {
  let shared = 0, n = 0;
  for (const s of shots) {
    const c = s.scene!; if (c.on === 'clip' && skin === 'paper') { s.skin = skin; s.turn = n++; s.panel = 'select'; shared++; continue; } // the clip above him, not in his place
    if (c.on === 'clip') { s.skin = skin; s.turn = n++; shared = 0; continue; } // full frame; the set is under it while it loads
    if (c.comment || c.phone || (c.tag && !c.said?.length)) { shared = 0; continue; }
    s.skin = skin; s.turn = n++;
    const g: Graphic | undefined = c.said?.length ? { kind: 'text', words: c.said, ...(c.graphic?.kind === 'text' && c.graphic.tone && { tone: c.graphic.tone }) } : c.graphic ?? (c.title && { kind: 'text', words: c.title.lines.flatMap((l) => l.text.split(' ').map((text, i) => ({ text, at: l.at + i * 0.12 }))) }); // a plan from before recipes has its title only
    if (!g) { shared = 0; continue; }
    const page = wholePage(g) || (shared >= 2 && !!c.graphic && ['count', 'mock', 'trend', 'flow', 'steps', 'checks'].includes(g.kind));
    s.scene = { ...c, on: 'page', graphic: g, tag: undefined, title: undefined }; // the title's and the tag's words are among those he says
    shared = page ? 0 : shared + 1;
    if (!page) s.panel = skin === 'glass' ? 'glass' : skin === 'ring' ? 'halo' : 'select';
  }
}

/** The edit with the plan's scenes as its shots. Cuts, words and sound stay the edit's own. */
export function planEdit(e: Edit, plan: Plan | undefined, look?: LookMix): Edit {
  if (!plan) return e;
  const at = plan.scenes.map((s) => toOut(e.segs, s.start));
  const shots: Shot[] = plan.scenes.flatMap((s, i) => {
    const outS = i === 0 ? 0 : at[i], outE = i + 1 < at.length ? at[i + 1] : e.duration;
    if (outE - outS < 1 / 30) return []; // its words were cut out
    const zoom = s.zoom ?? 1, layout = zoom > 1 ? ('punch' as const) : ('full' as const);
    return [{ key: `plan${i}`, outS, outE, layout, auto: layout, zoom, text: e.words.filter((w) => w.s >= outS && w.s < outE).map((w) => w.w.trim()).join(' '), kw: '', scene: { ...retime(s, e.segs), ...(plan.look && { look: plan.look }) } }];
  });
  if (!shots.length) return e;
  if (plan.by && look) dress(shots, look, plan.pages);
  // A caption never crosses a scene change: it splits there, and the one before it is gone by the cut.
  const cuts = shots.slice(1).map((s) => s.outS), part = (t: number) => cuts.filter((c) => c <= t + 0.12).length; // a word a hair before the cut belongs to the new scene
  const caps = e.caps.flatMap((c) => {
    const groups: CapGroup[] = [];
    for (const w of c.words) { const g = groups.at(-1); if (g && part(g.words[0].s) === part(w.s)) g.words.push(w); else groups.push({ outS: Math.max(w.s, part(w.s) ? cuts[part(w.s) - 1] : 0), outE: w.e, words: [w] }); }
    return groups.map((g, i) => ({ ...g, outE: Math.min(i + 1 < groups.length ? groups[i + 1].outS : c.outE, cuts[part(g.words[0].s)] ?? Infinity) }));
  });
  return { ...e, shots, caps: caps.map((c) => (repeated(c, shots, plan.pages != null) ? { ...c, shown: true as const } : c)), hookEnd: 0 };
}

/** The plan's library clips on the B-roll track, in place of whatever was there. */
export function planClips(tl: Timeline, plan: Plan, e: Edit, skin?: Skin): Timeline {
  const clean = { ...tl, tracks: tl.tracks.map((t) => (t.kind === 'broll' ? { ...t, items: t.items.filter((i) => i.props.auto === true) } : t)) };
  const rows = Object.values(plan.clips ?? {});
  const spots = planEdit(e, plan).shots.flatMap((s) => { const r = s.scene?.clip && plan.clips?.[s.scene.clip]; return r ? [{ shotKey: s.key, start: s.outS, end: s.outE, rowId: r.id, score: 0, ...(skin === 'paper' && !s.scene!.title && { win: 'paper' }) }] : []; });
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
      if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (SCENE_TIMES.has(k) && k !== 'start' && (!num(v) || (v as number) < s.start - 0.001 || (v as number) > end + 0.001)) bad(`"${k}" at ${String(v)}s is outside the scene`); walk(v); }
    };
    walk(s);
  });
  for (const s of p.sounds ?? []) if (!num(s.at) || s.at > p.end || (!s.file && !s.fx)) throw new Error('A sound in the plan has no time or no file.');
  for (const q of p.quiet ?? []) if (!num(q.at) || !(q.to > q.at)) throw new Error('A quiet moment in the plan has no length.');
  return { name: String(p.name ?? 'Scene plan'), end: p.end, scenes: p.scenes, sounds: p.sounds, quiet: p.quiet };
}
