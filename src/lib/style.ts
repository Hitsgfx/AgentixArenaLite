// Style engine: transcript words -> pause cuts -> beats -> shots + motion graphics + caption groups.
// Every shot has a stable key (its first word) so the Shots panel can override it.
import type { LayoutKind, Pack } from './packs';
import { iconForText } from './icons.ts';
import { groupById, type HookStyle } from './looks.ts';
import { lockupFromWords } from './kinetic.ts';
import { STUDY_LAYOUTS } from './layouts.ts';
import { joinSlash, labelNumber, versionNumber, wordWeight } from './keyword.ts';

export interface Word { w: string; s: number; e: number; i?: number }
export interface Seg { srcS: number; srcE: number; outS: number; outE: number }

export type CardKind = 'editorial' | 'data' | 'stack' | 'index' | 'object3d' | 'lockup';
export const CARD_KINDS: { id: CardKind; name: string }[] = [
  { id: 'editorial', name: 'Editorial' }, { id: 'data', name: 'Big number' }, { id: 'stack', name: 'Kinetic stack' },
  { id: 'index', name: 'Numbered list' }, { id: 'object3d', name: '3D object' }, { id: 'lockup', name: 'Two-font lockup' },
];

export type MG =
  | { kind: 'hook'; text: string; end: number; behind?: string; style?: 'lockup'; small?: string; big?: string; order?: 'small-big' | 'big-small' }
  | { kind: 'word'; small: string; big: string; order?: 'small-big' | 'big-small' }
  | { kind: 'stat'; value: string; label: string; icon: string }
  | { kind: 'list'; title: string; items: string[]; icon: string }
  | { kind: 'keyword'; text: string; sub: string; icon: string }
  | { kind: 'quote'; text: string; icon: string }
  | { kind: 'cta'; text: string; icon: string };

export interface BrollRef { id: string; mode: 'full' | 'split' }
export interface Shot {
  key: string; outS: number; outE: number; layout: LayoutKind; auto: LayoutKind; zoom: number;
  mg?: MG; card?: CardKind; behind?: string; broll?: BrollRef; hint?: { query: string; prompt: string; pick?: boolean };
  text: string; kw: string;
  /** Set only by a scene plan (director.ts), its times on the edit's clock: the scene is drawn in place of the layout. */
  scene?: import('./director').Scene;
  /** Smart AI edit: this scene's graphic shares the frame with the speaker, in this layout of the look (render.ts panelGeo). */
  panel?: LayoutKind;
  /** Smart AI edit, 16:9: the speaker is on the left and the graphic on the right. */
  mirror?: true;
  /** Smart AI edit in a template with a recipe: drawn by skins.ts. turn: which of the recipe's shots this is. */
  skin?: import('./recipes').Skin; turn?: number;
}
export interface CapGroup { outS: number; outE: number; words: Word[];
  /** Every one of its words is already on screen in the scene's graphic: not drawn, but kept for subtitle files. */
  shown?: true }

/** mg: null = no automatic MG on this shot (its text was detached to a timeline item). */
export interface ShotEdit { layout?: LayoutKind; text?: string; card?: CardKind; broll?: BrollRef | null; mg?: null }
/**
 * segs: the timeline's Main Video cuts, used in place of cutPauses.
 * layouts: replaces the group's layout mix (same weights format; {} or all zeros = unset, R22); stat, list and CTA beats keep their own layouts.
 * noZoom: every shot zoom 1 (no punch-in). Both unset = the group's own output, unchanged.
 */
export interface EditOpts { edits?: Record<string, ShotEdit>; cutout?: boolean; hook?: HookStyle; segs?: Seg[]; layouts?: Partial<Record<LayoutKind, number>>; noZoom?: boolean }

export interface Edit {
  duration: number;
  segs: Seg[];
  words: Word[];
  shots: Shot[];
  caps: CapGroup[];
  hookEnd: number;
  /** Set only by EditOpts.noZoom: the renderer drops its slow push too (R23). */
  noZoom?: true;
  /** The core rules (rules.ts) hold for this edit: where he moves closer, so no pause cut shows as a jump. */
  hide?: import('./rules').Step[];
}

/** True when a shot needs the speaker cut out (text behind, frame break, sticker). */
export const usesCutout = (edit: Edit) =>
  edit.shots.some((s) => s.layout === 'behind' || s.layout === 'frame' || s.layout === 'sticker' || s.skin === 'ring' || s.skin === 'paper' || (s.mg?.kind === 'hook' && !!s.mg.behind));

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * The video without its long pauses. quiet (waveform.ts quietRanges): the measured silences; only those are cut, so no part of a word ever goes.
 * Without it (the sound could not be read) the gaps between word times are cut, and those times can be off by half a second.
 */
export function cutPauses(words: Word[], srcDur: number, quiet?: [number, number][]): Seg[] {
  const maxGap = 0.42, pad = 0.12;
  if (!words.length) return [{ srcS: 0, srcE: srcDur, outS: 0, outE: srcDur }];
  const ranges: [number, number][] = [];
  if (quiet) {
    let from = 0;
    for (const [a, b] of quiet) {
      const lead = a <= 0, tail = b >= srcDur - 0.05;
      if (!lead && !tail && b - a <= maxGap) continue;
      let s = lead ? 0 : a + pad, e = tail ? srcDur : b - pad;
      // a word timed inside the pause would lose its caption: the cut starts after one that is late, and ends before one that is early
      for (const w of words) if (w.s >= s && w.s < e) { if (w.e > b) e = w.s; else s = w.s + 0.05; }
      if (e - s < 0.08) continue;
      if (s > from) ranges.push([from, s]);
      from = e;
    }
    if (from < srcDur) ranges.push([from, srcDur]);
  } else {
    let s = Math.max(0, words[0].s - pad);
    let e = words[0].e + pad;
    for (let i = 1; i < words.length; i++) {
      const w = words[i];
      if (w.s - pad > e && w.s - words[i - 1].e > maxGap) {
        ranges.push([s, e]);
        s = w.s - pad;
      }
      e = Math.max(e, w.e + pad);
    }
    ranges.push([s, Math.min(srcDur, e)]);
  }
  const segs: Seg[] = [];
  let out = 0;
  for (const [a, b] of ranges) {
    if (b - a < 0.08) continue;
    segs.push({ srcS: a, srcE: b, outS: out, outE: out + (b - a) });
    out += b - a;
  }
  return segs;
}

export function srcToOut(segs: Seg[], t: number): number | null {
  for (const g of segs) if (t >= g.srcS - 1e-4 && t <= g.srcE + 1e-4) return g.outS + (t - g.srcS);
  return null;
}
export function outToSrc(segs: Seg[], t: number): number {
  for (const g of segs) if (t < g.outE) return g.srcS + Math.max(0, t - g.outS);
  const l = segs[segs.length - 1];
  return l ? l.srcE : t;
}

const STOP = new Set('a an the and or but so to of in on at for with from by is are was were be been being it its this that these those i you he she we they me my your our their them his her as if then than there here what which who whom whose when where why how all any both each few more most other some such no nor not only own same too very can will just do does did done have has had having about into over after before again further once up down out off also get got going gonna like really thing things know think yeah okay ok um uh let lets just actually right now one part'.split(' '));

export const clean = (w: string) => w.replace(/^[^\p{L}\p{N}$₹]+|[^\p{L}\p{N}%]+$/gu, '');

const ends = (w?: Word) => /[.?!]$/.test(w?.w.trim() ?? '');
/** dangling: the words stop mid-phrase ("…a board of colorful sticky" | "notes"), so the last one is only half of something. */
export function keywordOf(ws: Word[], dangling = false): string {
  let best = '', score = -Infinity;
  ws.forEach((w, k) => {
    const c = clean(w.w);
    if (!c || STOP.has(c.toLowerCase()) || labelNumber(ws[k - 1] && clean(ws[k - 1].w), w.w, k < 2 || ends(ws[k - 2]))) return;
    const last = k === ws.length - 1;
    const sc = wordWeight(c, { start: k === 0 || ends(ws[k - 1]), end: (last && !dangling) || /[.?!,;:]$/.test(w.w.trim()) }) - (last && dangling ? 3 : 0);
    if (sc >= score) { score = sc; best = c; }
  });
  return best;
}

const NUM_RE = /^(\$|₹)?\d[\d,.]*(%|k|m|b|x)?$/i;
const NUM_WORDS: Record<string, string> = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', hundred: '100', thousand: '1,000', million: '1M', billion: '1B' };
const CTA_RE = /\b(follow|subscribe|comment|link|dm|bio|join|register|sign up|signup|click|save this|share)\b/i;
const LIST_RE = /\b(first|second|third|step|number one|tip|reasons?|ways?)\b/i;
const ENERGETIC = new Set(['ignite', 'loud', 'pulse', 'signal']);

/** The first figure in a line, for a full-frame graphic; a version ("Gemini 4") is a name, not a figure. */
export function numberIn(ws: Word[]): string | null {
  for (const [i, w] of ws.entries()) {
    const c = clean(w.w);
    if (versionNumber(ws[i - 1] && clean(ws[i - 1].w), c, i < 2 || ends(ws[i - 2]))) continue;
    if (NUM_RE.test(c) && /\d/.test(c)) return c;
    if (NUM_WORDS[c.toLowerCase()]) return NUM_WORDS[c.toLowerCase()];
  }
  return null;
}

function statOf(ws: Word[]): { value: string; label: string } | null {
  for (let i = 0; i < ws.length; i++) {
    const c = clean(ws[i].w);
    let v: string | null = null;
    if (NUM_RE.test(c) && c.replace(/\D/g, '').length > 0) v = c;
    else if (NUM_WORDS[c.toLowerCase()] && i + 1 < ws.length) v = NUM_WORDS[c.toLowerCase()];
    const unit = /^(percent|million|billion|thousand|lakh|crore|x|times)$/i.test(clean(ws[i + 1]?.w ?? ''));
    if (v && !unit && labelNumber(ws[i - 1] && clean(ws[i - 1].w), ws[i].w, i < 2 || ends(ws[i - 2]))) v = null;
    if (v) {
      const nx = clean(ws[i + 1]?.w ?? '').toLowerCase();
      if (nx === 'percent') v += '%';
      else if (['million', 'billion', 'thousand', 'lakh', 'crore', 'x', 'times'].includes(nx)) v += ' ' + (nx === 'times' ? 'x' : nx);
      const after = ws.slice(i + 1, i + 6).map((w) => clean(w.w)).filter((w) => w && !['percent', 'million', 'billion', 'thousand'].includes(w.toLowerCase()));
      return { value: v, label: after.slice(0, 3).join(' ') };
    }
  }
  return null;
}

function beats(words: Word[]): Word[][] {
  const out: Word[][] = [];
  let cur: Word[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    cur.push(w);
    const len = cur[cur.length - 1].e - cur[0].s;
    const endPunct = /[.?!]$/.test(w.w.trim());
    const next = words[i + 1];
    const gapNext = next ? next.s - w.e : 1;
    if ((endPunct && len > 1.6) || len > 4.6 || (len > 2.6 && gapNext > 0.25) || !next) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  const merged: Word[][] = [];
  for (const b of out) {
    const len = b[b.length - 1].e - b[0].s;
    if (merged.length && len < 1.0) merged[merged.length - 1].push(...b);
    else merged.push(b);
  }
  return merged;
}

/** True when a layout mix has at least one positive weight (R22: {} or all zeros means "no mix"). */
export const hasWeights = (m?: Partial<Record<string, number>>) => !!m && Object.values(m).some((v) => (v ?? 0) > 0);

/** R22: no positive weight -> the fallback (group) mix, else the first layout named, else 'full'. */
export function pickWeighted<T extends string>(r: () => number, weights: Partial<Record<T, number>>, avoid: Set<T>, fallback?: Partial<Record<T, number>>): T {
  const all = (Object.entries(weights) as [T, number][]).filter(([, v]) => v > 0);
  if (!all.length) return fallback ? pickWeighted(r, fallback, avoid) : ((Object.keys(weights)[0] ?? 'full') as T);
  const kept = all.filter(([k]) => !avoid.has(k));
  const entries = kept.length ? kept : all; // a one-layout mix (a template) repeats instead of running out
  const total = entries.reduce((a, [, v]) => a + v, 0);
  let x = r() * total;
  for (const [k, v] of entries) { x -= v; if (x <= 0) return k; }
  return entries[0][0];
}

const sentence = (ws: Word[], max = 6) => ws.slice(0, max).map((w) => clean(w.w)).filter(Boolean).join(' ');
/** The line a card or title quotes: one sentence, past a two-word opener like "Part 1." (a hook keeps every word: its captions are hidden). */
const lineOf = (ws: Word[]) => {
  const cut = ws.findIndex(ends);
  const from = cut >= 0 && cut < 2 && ws.length - cut > 2 ? ws.slice(cut + 1) : ws;
  const stop = from.findIndex(ends);
  return stop < 0 ? from : from.slice(0, stop + 1);
};
const line = (ws: Word[], max = 6) => sentence(lineOf(ws), max);
/** A call to action up to its first comma or "and": "Comment PROMPT", not "Comment PROMPT and I'll". */
const ask = (ws: Word[]) => {
  const l = lineOf(ws), stop = l.findIndex((w, i) => i > 0 && (/[,;:]$/.test(w.w.trim()) || /^(and|so|because)$/i.test(clean(l[i + 1]?.w ?? ''))));
  return sentence(stop < 0 ? l : l.slice(0, stop + 1), 6);
};
const contentWords = (ws: Word[]) => ws.map((w) => clean(w.w)).filter((w) => w.length > 3 && !STOP.has(w.toLowerCase()) && !/^\d/.test(w));
export const MG_LAYOUTS = new Set<LayoutKind>(['split', 'card', 'circle', 'arch', 'polaroid', 'band', 'frame', 'sticker', 'duotone', ...(STUDY_LAYOUTS as LayoutKind[])]);
/** Layouts that show a keyword/stat beside or above the speaker. */
const PANEL_LAYOUTS = new Set<LayoutKind>(['split', 'circle', 'arch', 'polaroid', 'band', 'frame', 'sticker', 'duotone', ...(STUDY_LAYOUTS as LayoutKind[])]);
/** Layouts that need the subject cut-out, and what they become without it. */
export const NEEDS_CUT: Partial<Record<LayoutKind, LayoutKind>> = { frame: 'arch', sticker: 'polaroid' };

function cardFor(mg: MG | undefined, pack: Pack, r: () => number): CardKind {
  if (mg?.kind === 'stat') return r() < 0.7 ? 'data' : 'object3d';
  if (mg?.kind === 'list') return 'index';
  // Each style group has its own full-graphic set (common look across its presets).
  const set = groupById(pack.group).cards.filter((c) => c !== 'data' && c !== 'index');
  const x = r();
  if (set.length) return set[Math.min(set.length - 1, Math.floor(x * set.length))];
  if (ENERGETIC.has(pack.id)) return x < 0.45 ? 'stack' : x < 0.8 ? 'editorial' : 'object3d';
  return x < 0.55 ? 'editorial' : x < 0.8 ? 'object3d' : 'stack';
}

const HOOK_MAX = 12;

/** Lockup text typed by hand: "small line / BIG WORD", or let the key word be picked. */
function splitLockup(t: string): { small: string; big: string; order: 'small-big' | 'big-small' } {
  if (t.includes('/')) {
    const [a, b] = t.split('/').map((x) => x.trim());
    return { small: a, big: b || a, order: 'small-big' };
  }
  const ws = t.split(/\s+/).filter(Boolean);
  const L = lockupFromWords(ws, keywordOf(ws.map((w) => ({ w, s: 0, e: 0 }))));
  return { small: L.small, big: L.big, order: L.order ?? 'small-big' };
}

export function buildEdit(srcWords: Word[], srcDur: number, pack: Pack, seed: number, opts: EditOpts = {}): Edit {
  const r = rng(seed);
  const G = groupById(pack.group);
  const hookStyle: HookStyle = opts.hook ?? G.hook;
  // The group's layout set; layouts that need the cut-out fall back when it is off.
  const mix: Partial<Record<LayoutKind, number>> = { ...(hasWeights(opts.layouts) ? opts.layouts : G.layouts) };
  if (!opts.cutout) for (const [k, to] of Object.entries(NEEDS_CUT) as [LayoutKind, LayoutKind][]) if (mix[k]) { mix[to] = (mix[to] ?? 0) + mix[k]!; delete mix[k]; }
  const panelPick = (Object.keys(mix) as LayoutKind[]).filter((l) => PANEL_LAYOUTS.has(l) && l !== 'split' && l !== 'circle');
  // A mix of poster scenes only: nobody on camera from the first frame to the last.
  const solo = !!mix.poster && Object.entries(mix).every(([l, w]) => l === 'poster' || !((w ?? 0) > 0));
  // A template with page or poster layouts keeps them for its numbers, lists and call to action too.
  const own = panelPick.filter((l) => STUDY_LAYOUTS.includes(l) && mix[l]! > 0);
  const ownLay = (): LayoutKind | undefined => (solo ? 'poster' : own.length ? own[Math.floor(r() * own.length)] : undefined);
  const segs = opts.segs ?? cutPauses(srcWords, srcDur);
  const heard: Word[] = [];
  srcWords.forEach((w, i) => {
    const s = srcToOut(segs, w.s);
    const e = srcToOut(segs, w.e);
    if (s == null) return;
    heard.push({ w: w.w, s, e: e ?? s + (w.e - w.s), i });
  });
  const words = joinSlash(heard);
  const duration = segs.length ? segs[segs.length - 1].outE : srcDur;
  const bs = beats(words);
  const shots: Shot[] = [];
  let mgTime = 0;
  let prev: LayoutKind | null = null;
  let hookEnd = 0;
  bs.forEach((b, i) => {
    const outS = i === 0 ? 0 : b[0].s;
    const outE = i === bs.length - 1 ? duration : bs[i + 1][0].s;
    const len = outE - outS;
    const text = b.map((w) => w.w).join(' ');
    const icon = iconForText(text, pack.icon);
    const said = lineOf(b), open = i < bs.length - 1 && said.at(-1) === b.at(-1) && !/[.?!,;:]$/.test(b.at(-1)!.w.trim());
    const kw = keywordOf(said, open) || keywordOf(b); // from the sentence the card quotes
    const base = { key: `w${b[0].i ?? i}`, outS, outE, text, kw };
    let shot: Shot;
    if (i === 0) {
      const end = b.length > HOOK_MAX ? b[HOOK_MAX].s : outE;
      hookEnd = end;
      const hk = b.slice(0, HOOK_MAX);
      if (hookStyle === 'lockup') {
        const L = lockupFromWords(hk.map((w) => w.w), keywordOf(hk) || kw);
        shot = { ...base, layout: 'full', auto: 'full', zoom: 1.0, mg: { kind: 'hook', text: sentence(b, HOOK_MAX), end, style: 'lockup', small: L.small, big: L.big, order: L.order } };
      } else shot = { ...base, layout: 'full', auto: 'full', zoom: 1.0, mg: { kind: 'hook', text: sentence(b, HOOK_MAX), end, behind: opts.cutout && !solo ? kw : undefined } };
      if (solo) shot.layout = shot.auto = 'poster';
    } else if (i === bs.length - 1 && CTA_RE.test(text)) {
      const lay: LayoutKind = ownLay() ?? (prev === 'split' || prev === 'circle' ? 'card' : 'split');
      shot = { ...base, layout: lay, auto: lay, zoom: 1, mg: { kind: 'cta', text: ask(b), icon: /comment|dm|message/i.test(text) ? 'message' : /link|bio|click/i.test(text) ? 'link' : /subscribe/i.test(text) ? 'bell' : /follow/i.test(text) ? 'heart' : 'rocket' } };
      if (lay === 'card') shot.card = 'editorial';
    } else {
      const stat = statOf(b);
      const isList = LIST_RE.test(text);
      const mgShare = mgTime / Math.max(1, outS);
      const allowMG = solo || (!MG_LAYOUTS.has(prev as LayoutKind) && mgShare < 0.5 && len > 1.2);
      if (stat && allowMG) {
        const x = r();
        const alt = panelPick.filter((l) => l !== 'duotone' && l !== 'sticker');
        const lay: LayoutKind = ownLay() ?? (x < 0.4 ? 'split' : x < 0.7 || !alt.length ? 'card' : alt[Math.floor(r() * alt.length)]);
        shot = { ...base, layout: lay, auto: lay, zoom: 1, mg: { kind: 'stat', ...stat, icon } };
      } else if (isList && allowMG) {
        const items = b.map((w) => clean(w.w)).filter((w) => w && !STOP.has(w.toLowerCase())).slice(0, 3);
        const lay: LayoutKind = ownLay() ?? 'split';
        shot = { ...base, layout: lay, auto: lay, zoom: 1, mg: { kind: 'list', title: kw || 'Key points', items, icon } };
      } else {
        const avoid = new Set<LayoutKind>();
        if (prev) avoid.add(prev);
        if (!allowMG) for (const l of MG_LAYOUTS) avoid.add(l);
        const layout = pickWeighted<LayoutKind>(r, mix, avoid, G.layouts);
        if (PANEL_LAYOUTS.has(layout)) shot = { ...base, layout, auto: layout, zoom: 1, mg: { kind: 'keyword', text: kw || line(b, 2), sub: line(b, 7), icon: iconForText(kw, icon) } };
        else if (layout === 'card') shot = { ...base, layout, auto: layout, zoom: 1, mg: { kind: 'quote', text: line(b, 7), icon } };
        else shot = { ...base, layout, auto: layout, zoom: layout === 'punch' ? 1.16 + r() * 0.08 : 1.0 };
      }
      if (shot.layout === 'card') shot.card = cardFor(shot.mg, pack, r);
    }
    if (MG_LAYOUTS.has(shot.layout)) mgTime += len;
    prev = shot.layout;
    shots.push(shot);
  });
  if (!shots.length) shots.push({ key: 'w0', outS: 0, outE: duration, layout: 'full', auto: 'full', zoom: 1, text: '', kw: '' });

  // One mid-video "text behind subject" moment, on a plain talking-head beat with a strong word.
  if (opts.cutout && shots.length > 4) {
    let best = -1, bestD = Infinity;
    shots.forEach((s, i) => {
      if (i < 2 || i > shots.length - 2 || (s.layout !== 'full' && s.layout !== 'punch') || s.kw.length < 4 || s.outE - s.outS < 1.3) return;
      if (MG_LAYOUTS.has(shots[i - 1].layout) && MG_LAYOUTS.has(shots[i + 1].layout)) return;
      const d = Math.abs((s.outS + s.outE) / 2 - duration * 0.55);
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best > 0) { shots[best].layout = 'behind'; shots[best].auto = 'behind'; shots[best].behind = shots[best].kw; shots[best].zoom = 1; }
  }

  // Kinetic main-word lockups on some plain talking-head beats (the group decides how often).
  let lastWord = -99;
  shots.forEach((s, i) => {
    if (i === 0 || i === shots.length - 1 || s.mg || (s.layout !== 'full' && s.layout !== 'punch')) return;
    if (s.outE - s.outS < 1.5 || s.kw.length < 4 || s.outS - lastWord < 5.5) return;
    if (r() > G.words) return;
    const L = lockupFromWords((bs[i] ?? []).map((w) => w.w), s.kw);
    if (!L.big) return;
    s.mg = { kind: 'word', small: L.small, big: L.big, order: L.order };
    lastWord = s.outS;
  });

  // B-roll spots: talking-head beats with concrete words, roughly one every 7 seconds.
  let lastHint = -99;
  shots.forEach((s, i) => {
    if (i === 0 || i === shots.length - 1) return;
    const b = bs[i] ?? [];
    const cw = contentWords(b);
    if (!cw.length) return;
    s.hint = {
      query: cw.slice(0, 3).join(' ').toLowerCase(),
      prompt: `Cinematic B-roll for "${sentence(b, 12)}": ${cw.slice(0, 3).join(', ').toLowerCase()} — real-world shot, natural light, 35mm, shallow depth of field, slow push-in, no on-screen text`,
    };
    if (s.layout === 'broll' || ((s.layout === 'full' || s.layout === 'punch') && s.outS - lastHint > 7 && s.outE - s.outS > 1.4)) { lastHint = s.outS; s.hint.pick = true; }
  });

  // Per-shot overrides from the Shots panel.
  const ed = opts.edits ?? {};
  shots.forEach((s, i) => {
    const e = ed[s.key];
    if (!e) return;
    const b = bs[i] ?? [];
    const icon = iconForText(s.text, pack.icon);
    if (e.layout && e.layout !== s.layout) {
      const L = e.layout;
      const keepMg = s.mg && s.mg.kind !== 'hook' ? s.mg : undefined;
      s.layout = L;
      s.zoom = L === 'punch' ? 1.18 : 1;
      if (L === 'full') s.mg = s.mg?.kind === 'hook' ? s.mg : undefined;
      else if (L === 'punch') s.mg = undefined;
      else if (PANEL_LAYOUTS.has(L)) s.mg = keepMg && keepMg.kind !== 'quote' && keepMg.kind !== 'word' ? keepMg : { kind: 'keyword', text: s.kw || line(b, 2), sub: line(b, 7), icon: iconForText(s.kw, icon) };
      else if (L === 'card') { s.mg = keepMg && keepMg.kind !== 'word' ? keepMg : { kind: 'quote', text: line(b, 7), icon }; s.card = cardFor(s.mg, pack, rng(hashStr(s.key))); }
      else if (L === 'behind') { s.mg = s.mg?.kind === 'hook' ? s.mg : undefined; s.behind = s.kw || clean(b[0]?.w ?? ''); }
      else if (L === 'broll') s.mg = s.mg?.kind === 'hook' ? s.mg : undefined;
    }
    if (e.card && s.layout === 'card') s.card = e.card;
    if (e.broll) s.broll = e.broll;
    if (e.text != null && e.text.trim()) {
      const t = e.text.trim();
      const m = s.mg;
      if (s.layout === 'behind') s.behind = t;
      else if (m?.kind === 'hook' && m.style === 'lockup') { m.text = t; Object.assign(m, splitLockup(t)); }
      else if (m?.kind === 'hook') m.text = t;
      else if (m?.kind === 'word') Object.assign(m, splitLockup(t));
      else if (m?.kind === 'keyword' || m?.kind === 'quote' || m?.kind === 'cta') m.text = t;
      else if (m?.kind === 'list') m.title = t;
      else if (m?.kind === 'stat') m.label = t;
    }
    if (e.mg === null) { s.mg = undefined; s.behind = undefined; }
  });
  // No clip yet, from a template's mix or the Shots panel: the speaker stays on screen.
  for (const s of shots) if (s.layout === 'broll' && !s.broll) s.layout = 'full';
  const first = shots[0];
  if (first.mg?.kind === 'hook' && ed[first.key]?.layout === 'behind') first.mg.behind = first.behind;
  if (first.layout === 'behind' && first.mg?.kind === 'hook') { first.mg.behind = first.behind ?? first.mg.behind; }

  if (opts.noZoom) for (const s of shots) s.zoom = 1;

  // Caption groups. A group never straddles the end of the hook, so no word is lost when it fades.
  const caps: CapGroup[] = [];
  let g: Word[] = [];
  const flush = () => { if (g.length) caps.push({ outS: g[0].s, outE: g[g.length - 1].e, words: g }); g = []; };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const chars = g.map((x) => x.w.trim()).join(' ').length + w.w.trim().length;
    const crossesHook = g.length && g[0].s < hookEnd - 1e-3 && w.s >= hookEnd - 1e-3;
    const full = g.length && (g.length >= 4 || chars > 20), apart = g.length && (w.s - g[g.length - 1].e > 0.3 || crossesHook);
    // a short word that ends the sentence never stands alone: the word before it comes down with it ("and I will / send it!")
    if (full && !apart && g.length >= 2 && /[.?!,]$/.test(w.w.trim()) && w.w.replace(/[^\p{L}\p{N}]/gu, '').length <= 4) { const carry = g.pop()!; flush(); g.push(carry); }
    else if (full || apart) flush();
    g.push(w);
    if (/[.?!,]$/.test(w.w.trim())) flush();
  }
  flush();
  for (let i = 0; i < caps.length; i++) {
    const nx = caps[i + 1];
    caps[i].outE = nx ? Math.min(nx.outS, caps[i].outE + 0.5) : Math.min(duration, caps[i].outE + 0.5);
  }
  return { duration, segs, words, shots, caps, hookEnd, ...(opts.noZoom && { noZoom: true as const }) };
}
