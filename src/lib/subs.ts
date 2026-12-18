// Subtitle files: parse SRT/VTT, build SRT-compatible VTT and TXT. No imports from export.ts (it doesn't load under node --test).
import { outToSrc, type Edit, type Seg, type Word } from './style.ts';
import { anchoredTime, timelineSegs, MIN_ITEM, type Item, type Timeline } from './tracks.ts';

export interface Cue { start: number; end: number; text: string }

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const sec = (m: RegExpMatchArray) => (+(m[1] ?? 0)) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000;

/** SRT or VTT (auto-detected; both parse the same way). Overlaps are clipped to the next cue's start. */
export function parseSubs(text: string): Cue[] {
  const raw: Cue[] = [];
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue; // WEBVTT header, NOTE, STYLE blocks
    const [a, b] = lines[at].split('-->');
    const ma = a.match(TIME), mb = b.trim().split(/\s+/)[0].match(TIME); // cue settings follow the end time
    if (!ma || !mb) continue;
    const t = lines.slice(at + 1).join('\n').replace(/<[^>]*>/g, '').trim();
    raw.push({ start: sec(ma), end: sec(mb), text: t });
  }
  raw.sort((x, y) => x.start - y.start);
  raw.forEach((c, i) => { if (i + 1 < raw.length && c.end > raw[i + 1].start) c.end = raw[i + 1].start; });
  return raw.filter((c) => c.text && c.end > c.start);
}

export function cuesToWords(cues: Cue[]): Word[] {
  return cues.flatMap((c) => {
    const ws = c.text.split(/\s+/).filter(Boolean), d = (c.end - c.start) / ws.length;
    return ws.map((w, i) => ({ w, s: c.start + i * d, e: c.start + (i + 1) * d }));
  });
}

const ts = (t: number) => {
  const ms = Math.round(t * 1000);
  const p = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))}.${p(ms % 1000, 3)}`;
};
// Same grouping as buildSrt: one cue per edit.caps group.
const capText = (c: Edit['caps'][number]) => c.words.map((w) => w.w.trim()).join(' ');

export const buildVtt = (edit: Edit): string =>
  'WEBVTT\n\n' + edit.caps.map((c) => `${ts(c.outS)} --> ${ts(c.outE)}\n${capText(c)}\n`).join('\n');

export const buildTxt = (edit: Edit): string => edit.caps.map((c) => capText(c) + '\n').join('');

// ---------- hand caption ops (pure; Timeline in, Timeline out) ----------
// Hand caption items: props.words in SOURCE time, props.hand = true, anchor { srcS, srcE }, as capsFromTimeline reads them.
// Any hand caption replaces every auto caption, so each op first turns caption tracks that still hold auto items
// hand-made, the same rule detach() uses for a caption (all items on the track: auto false, hand true, ids kept).

const handMade = (tl: Timeline): Timeline => ({
  ...tl,
  tracks: tl.tracks.map((t) => t.kind !== 'caption' || !t.items.some((i) => i.props.auto === true) ? t
    : { ...t, items: t.items.map((i) => ({ ...i, props: { ...i.props, auto: false, hand: true } })) }),
});

/** A cue in OUTPUT time -> a hand caption item: words spread evenly, mapped to source time. */
function cueItem(c: Cue, segs: Seg[], id: string = crypto.randomUUID(), exactEnd = false): Item {
  const words = cuesToWords([c]).map((w) => ({ w: w.w, s: outToSrc(segs, w.s), e: outToSrc(segs, w.e) }));
  return { id, start: c.start, end: c.end, anchor: { srcS: outToSrc(segs, c.start), srcE: outToSrc(segs, c.end) }, props: { hand: true, words, ...(exactEnd && { exactEnd: true }) } };
}

const durOf = (segs: Seg[]) => segs[segs.length - 1]?.outE ?? 0;
const wordsOf = (it: Item) => (it.props.words as Word[] | undefined) ?? [];
const isCap = (tl: Timeline, id: string) => tl.tracks.some((t) => t.kind === 'caption' && t.items.some((i) => i.id === id));
const mapItems = (tl: Timeline, f: (items: Item[]) => Item[]): Timeline =>
  ({ ...tl, tracks: tl.tracks.map((t) => (t.kind === 'caption' ? { ...t, items: f(t.items) } : t)) });

/** A 1.5 s caption at output time t on the first live caption track (a new "Captions" track when none is live). */
export function addCaptionAt(tl: Timeline, t: number, text: string, segs: Seg[]): Timeline {
  const dur = durOf(segs), start = Math.max(0, Math.min(t, dur - MIN_ITEM)), end = Math.min(start + 1.5, dur);
  if (!text.trim() || end - start < MIN_ITEM) return tl;
  const it = cueItem({ start, end, text }, segs);
  const h = handMade(tl);
  const live = h.tracks.find((x) => x.kind === 'caption' && !x.hidden && !x.muted);
  return live
    ? { ...h, tracks: h.tracks.map((x) => (x === live ? { ...x, items: [...x.items, it] } : x)) }
    : { ...h, tracks: [...h.tracks, { id: crypto.randomUUID(), kind: 'caption', name: 'Captions', items: [it], muted: false, hidden: false, locked: false }] };
}

/**
 * Cues (OUTPUT times, as in the file) on a new "Imported captions" track. The caption tracks already there are made
 * hand-made (so they never vanish) and hidden (so they don't double the imported lines); unhide one to show both.
 * Cues past the end are dropped and the last one is clipped to the video length.
 */
export function importCues(tl: Timeline, cues: Cue[], segs: Seg[]): Timeline {
  const dur = durOf(segs);
  const items = cues.filter((c) => c.start < dur - MIN_ITEM).map((c) => cueItem({ ...c, end: Math.min(c.end, dur) }, segs, undefined, true)); // R29: the file's own ends, no hold
  if (!items.length) return tl;
  const h = handMade(tl);
  return {
    ...h,
    tracks: [...h.tracks.map((t) => (t.kind === 'caption' ? { ...t, hidden: true } : t)),
      { id: crypto.randomUUID(), kind: 'caption', name: 'Imported captions', items, muted: false, hidden: false, locked: false }],
  };
}

/** Words [0, atWord) stay on the item, the rest go to a new item right after it. 0 < atWord < word count, else no change. */
export function splitCaption(tl: Timeline, itemId: string, atWord: number): Timeline {
  if (!isCap(tl, itemId)) return tl;
  const h = handMade(tl);
  const it = h.tracks.flatMap((t) => t.items).find((i) => i.id === itemId)!;
  const ws = wordsOf(it);
  if (!(atWord > 0 && atWord < ws.length)) return tl;
  const segs = timelineSegs(h);
  const half = (w: Word[], id: string): Item => {
    const anchor = { srcS: w[0].s, srcE: w[w.length - 1].e };
    return { ...it, id, ...(anchoredTime(h, anchor, segs) ?? {}), anchor, props: { ...it.props, words: w } };
  };
  return mapItems(h, (items) => items.flatMap((i) => (i.id === itemId ? [half(ws.slice(0, atWord), it.id), half(ws.slice(atWord), crypto.randomUUID())] : [i])));
}

/** One caption from two: the earlier one keeps its id and track, words joined in order (so the text joins with one space). */
export function mergeCaptions(tl: Timeline, aId: string, bId: string): Timeline {
  if (aId === bId || !isCap(tl, aId) || !isCap(tl, bId)) return tl;
  const h = handMade(tl);
  const all = h.tracks.flatMap((t) => t.items);
  const [a, b] = [all.find((i) => i.id === aId)!, all.find((i) => i.id === bId)!].sort((x, y) => (x.anchor?.srcS ?? x.start) - (y.anchor?.srcS ?? y.start));
  const m: Item = {
    ...a, start: Math.min(a.start, b.start), end: Math.max(a.end, b.end),
    ...(a.anchor && b.anchor && { anchor: { srcS: Math.min(a.anchor.srcS, b.anchor.srcS), srcE: Math.max(a.anchor.srcE, b.anchor.srcE) } }),
    props: { ...a.props, words: [...wordsOf(a), ...wordsOf(b)] },
  };
  return mapItems(h, (items) => items.filter((i) => i.id !== b.id).map((i) => (i.id === a.id ? m : i)));
}

/**
 * The panel's caption editor: new text and/or OUTPUT start/end. Only the text, same word count: word times kept.
 * Otherwise the words are spread evenly over the range. Typed times keep their own end (exactEnd, R29). Under 1 frame long: no change.
 */
export function setCaption(tl: Timeline, itemId: string, patch: { text?: string; start?: number; end?: number }, segs: Seg[]): Timeline {
  if (!isCap(tl, itemId)) return tl;
  const h = handMade(tl);
  const it = h.tracks.flatMap((t) => t.items).find((i) => i.id === itemId)!;
  const r = (it.anchor && anchoredTime(h, it.anchor)) || { start: it.start, end: it.end };
  const start = patch.start ?? r.start, end = Math.min(patch.end ?? r.end, durOf(segs));
  const text = (patch.text ?? wordsOf(it).map((w) => w.w.trim()).join(' ')).trim();
  const parts = text.split(/\s+/).filter(Boolean);
  if (!parts.length || end - start < MIN_ITEM) return tl;
  const timed = patch.start != null || patch.end != null;
  const same = !timed && parts.length === wordsOf(it).length;
  const fresh = cueItem({ start, end, text }, segs, it.id, timed);
  const next: Item = same ? { ...it, props: { ...it.props, words: wordsOf(it).map((w, k) => ({ ...w, w: parts[k] })) } } : { ...fresh, props: { ...it.props, ...fresh.props } };
  return mapItems(h, (items) => items.map((i) => (i.id === itemId ? next : i)));
}
