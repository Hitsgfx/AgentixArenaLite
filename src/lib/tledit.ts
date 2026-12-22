// Pure timeline edit operations for the timeline editor (Task 1.2) and inspector (Task 1.3). Nothing here mutates its input.
// Rules: Main Video (mainTrack) is always packed, so every change to it repacks; its items are structure, editable even with
// props.auto. Any other item with props.auto === true is refused with 'detach first' (the UI calls detach, then the edit).
// A locked track refuses every item edit (setTrack still works, so it can be unlocked). Anchored items play at itemSpan, so
// edits read that span; an anchored item that is moved, trimmed, bladed or duplicated is re-anchored to its new place.
import { mainTrack, timelineSegs, MIN_ITEM, type Timeline, type Track, type Item, type TrackKind, type KeyProp, type Keyframe, type Ease } from './tracks.ts';
import { itemSpan, sampleKey } from './overlay.ts';
import { outToSrc, type Word, type Seg } from './style.ts';

export type Result = { ok: true; tl: Timeline } | { ok: false; reason: string };

const LOCKED = 'This track is locked.';
const DETACH = 'detach first';
const SHORT = "A clip can't be shorter than one frame.";
const EPS = 1e-9;
const NAMES: Record<TrackKind, string> = { video: 'Main Video', broll: 'B-roll', text: 'Text', caption: 'Captions', media: 'Media', audio: 'Audio', music: 'Music', sfx: 'Sound effects' };
type Span = { start: number; end: number };
type Keys = Partial<Record<KeyProp, Keyframe[]>>;

const uid = () => crypto.randomUUID();
const fail = (reason: string): Result => ({ ok: false, reason });
const done = (tl: Timeline): Result => ({ ok: true, tl });
/** Kinds whose items play a timed source, so a head trim or a split moves srcIn. */
const timed = (k: TrackKind) => k !== 'text' && k !== 'caption';

function locate(tl: Timeline, id: string): { track: Track; item: Item } | undefined {
  for (const track of tl.tracks) { const item = track.items.find((i) => i.id === id); if (item) return { track, item }; }
  return undefined;
}
/** Why this item can't be edited, or null. */
function blocked(tl: Timeline, loc: { track: Track; item: Item } | undefined): string | null {
  if (!loc) return 'That item is gone.';
  if (loc.track.locked) return LOCKED;
  return loc.track !== mainTrack(tl) && loc.item.props.auto === true ? DETACH : null;
}
const withItems = (tl: Timeline, changes: Map<string, Item[]>): Timeline =>
  ({ ...tl, tracks: tl.tracks.map((t) => (changes.has(t.id) ? { ...t, items: changes.get(t.id)! } : t)) });
const swap = (track: Track, from: Item, to: Item) => new Map([[track.id, track.items.map((i) => (i === from ? to : i))]]);

/** Main Video items in play order, laid end to end from 0 (what timelineSegs plays). */
const packed = (tl: Timeline) => lay([...mainTrack(tl).items].sort((a, b) => a.start - b.start));
function lay(items: Item[]): Item[] {
  let out = 0;
  return items.map((it) => { const len = it.srcOut! - it.srcIn!; const r = { ...it, start: out, end: out + len }; out += len; return r; });
}

/** Output -> source for an end time: a time on a seg boundary stays in the seg it ends (tracks.ts endToSrc is private). */
function endSrc(segs: Seg[], t: number): number {
  for (const g of segs) if (t > g.outS && t <= g.outE + EPS) return g.srcS + (Math.min(t, g.outE) - g.outS);
  return outToSrc(segs, t);
}
function anchorAt(segs: Seg[], start: number, end: number, point: boolean) {
  const srcS = outToSrc(segs, start);
  return { srcS, srcE: point ? srcS : endSrc(segs, end) };
}
/** The item at [start, end]; an anchored one is re-anchored there (a point anchor stays a point). */
function place(it: Item, start: number, end: number, segs: Seg[]): Item {
  const r = { ...it, start, end };
  if (it.anchor) r.anchor = anchorAt(segs, start, end, it.anchor.srcE - it.anchor.srcS < EPS);
  return r;
}
const spanOf = (tl: Timeline, it: Item, segs: Seg[]): Span => itemSpan(tl, it, segs) ?? { start: it.start, end: it.end };
/** R27: an anchored item whose speech was cut out doesn't play; its stored start/end are stale, so edits mustn't read them. */
const CUT_OUT = 'Its speech was cut out.';
const cutOut = (tl: Timeline, it: Item, segs: Seg[]) => !!it.anchor && !itemSpan(tl, it, segs);

const shiftKeys = (keys: Keys | undefined, d: number): Keys | undefined =>
  keys && Object.fromEntries(Object.entries(keys).map(([p, ks]) => [p, ks!.map((k) => ({ ...k, t: k.t - d }))]));
/** Keys split at item-local time c; each half gets a boundary key holding the value at c. */
function splitKeys(keys: Keys | undefined, c: number): [Keys | undefined, Keys | undefined] {
  if (!keys) return [undefined, undefined];
  const a: Keys = {}, b: Keys = {};
  for (const [p, ks] of Object.entries(keys) as [KeyProp, Keyframe[]][]) {
    if (!ks?.length) continue;
    const v = sampleKey(ks, c, ks[0].v);
    const ease = [...ks].reverse().find((k) => k.t <= c + EPS)?.ease ?? 'linear';
    a[p] = [...ks.filter((k) => k.t < c - EPS), { t: c, v, ease }];
    b[p] = [{ t: 0, v, ease }, ...ks.filter((k) => k.t > c + EPS).map((k) => ({ ...k, t: k.t - c }))];
  }
  return [a, b];
}

/** Move an item to toStart (output s), optionally onto another track of the same kind. Main Video reorders and repacks. */
export function moveItem(tl: Timeline, itemId: string, toStart: number, toTrackId?: string): Result {
  const loc = locate(tl, itemId);
  const why = blocked(tl, loc);
  if (why) return fail(why);
  const { track, item } = loc!;
  const dest = toTrackId ? tl.tracks.find((t) => t.id === toTrackId) : track;
  if (!dest) return fail('That track is gone.');
  if (dest.locked) return fail(LOCKED);
  if (dest.kind !== track.kind) return fail('Items move only between tracks of the same kind.');
  const main = mainTrack(tl);
  if ((track === main) !== (dest === main)) return fail('Main Video clips stay on Main Video.');
  if (track === main) {
    const seq = packed(tl);
    const me = seq.find((i) => i.id === itemId)!;
    const rest = seq.filter((i) => i !== me);
    const mid = toStart + (me.end - me.start) / 2; // lands after every clip whose middle is before its own middle
    rest.splice(rest.filter((i) => (i.start + i.end) / 2 < mid).length, 0, me);
    return done(withItems(tl, new Map([[main.id, lay(rest)]])));
  }
  const segs = timelineSegs(tl);
  if (cutOut(tl, item, segs)) return fail(CUT_OUT);
  const sp = spanOf(tl, item, segs);
  const s = Math.max(0, toStart);
  const moved = place(item, s, s + sp.end - sp.start, segs);
  if (dest === track) return done(withItems(tl, swap(track, item, moved)));
  return done(withItems(tl, new Map([[track.id, track.items.filter((i) => i !== item)], [dest.id, [...dest.items, moved]]])));
}

/**
 * Move one edge of an item to output time `to`. Timed kinds (all but text/caption) shift srcIn on a head trim (clamped at 0),
 * and srcOut on a tail trim when they have one; keys keep their absolute times. Refused below MIN_ITEM.
 * shortcut: a tail trim is not clamped to the source length (the timeline doesn't know it), so the UI must clamp srcOut to srcDur / the clip length.
 */
export function trimItem(tl: Timeline, itemId: string, edge: 'start' | 'end', to: number): Result {
  const loc = locate(tl, itemId);
  const why = blocked(tl, loc);
  if (why) return fail(why);
  const { track, item } = loc!;
  if (track === mainTrack(tl)) {
    const seq = packed(tl);
    const k = seq.findIndex((i) => i.id === itemId);
    const it = seq[k];
    const srcIn = edge === 'start' ? Math.max(0, it.srcIn! + to - it.start) : it.srcIn!;
    const srcOut = edge === 'end' ? it.srcOut! + to - it.end : it.srcOut!;
    if (srcOut - srcIn < MIN_ITEM - EPS) return fail(SHORT);
    seq[k] = { ...it, srcIn, srcOut };
    return done(withItems(tl, new Map([[track.id, lay(seq)]])));
  }
  const segs = timelineSegs(tl);
  if (cutOut(tl, item, segs)) return fail(CUT_OUT);
  const sp = spanOf(tl, item, segs);
  const start = edge === 'start' ? Math.max(0, to) : sp.start;
  const end = edge === 'end' ? to : sp.end;
  if (end - start < MIN_ITEM - EPS) return fail(SHORT);
  const d = start - sp.start, de = end - sp.end;
  const r = place(d ? { ...item, keys: shiftKeys(item.keys, d) } : item, start, end, segs);
  if (timed(track.kind) && d) r.srcIn = Math.max(0, (item.srcIn ?? 0) + d);
  if (item.srcOut != null && de) r.srcOut = item.srcOut + de;
  return done(withItems(tl, swap(track, item, r)));
}

/**
 * Split every item under output time t on the given tracks (default: every unlocked one). Auto overlay items are skipped,
 * and so is an item where either half would be under MIN_ITEM. Hand caption words split by source time.
 * A locked track named in trackIds refuses; so does finding nothing to split.
 */
export function blade(tl: Timeline, t: number, trackIds?: string[]): Result {
  const tracks = trackIds ? tl.tracks.filter((x) => trackIds.includes(x.id)) : tl.tracks.filter((x) => !x.locked);
  if (tracks.some((x) => x.locked)) return fail(LOCKED);
  const main = mainTrack(tl);
  const segs = timelineSegs(tl);
  const fits = (s: number, e: number) => t - s >= MIN_ITEM - EPS && e - t >= MIN_ITEM - EPS;
  const ch = new Map<string, Item[]>();
  for (const track of tracks) {
    if (track === main) {
      const seq = packed(tl);
      const k = seq.findIndex((i) => fits(i.start, i.end));
      if (k < 0) continue;
      const it = seq[k], cut = it.srcIn! + t - it.start;
      seq.splice(k, 1, { ...it, srcOut: cut }, { ...it, id: uid(), srcIn: cut, props: { ...it.props } });
      ch.set(track.id, lay(seq));
      continue;
    }
    let hit = false;
    const items = track.items.flatMap((it) => {
      if (it.props.auto === true || cutOut(tl, it, segs)) return [it];
      const sp = spanOf(tl, it, segs);
      if (!fits(sp.start, sp.end)) return [it];
      hit = true;
      const c = t - sp.start;
      const [ka, kb] = splitKeys(it.keys, c);
      const a = place({ ...it, keys: ka, props: { ...it.props } }, sp.start, t, segs);
      const b = place({ ...it, id: uid(), keys: kb, props: { ...it.props } }, t, sp.end, segs);
      if (it.srcOut != null) a.srcOut = (it.srcIn ?? 0) + c;
      if (timed(track.kind)) b.srcIn = (it.srcIn ?? 0) + c;
      if (Array.isArray(it.props.words)) { // capsFromTimeline draws every word of every hand item: each word goes to one half
        const at = outToSrc(segs, t);
        a.props.words = (it.props.words as Word[]).filter((w) => w.s < at);
        b.props.words = (it.props.words as Word[]).filter((w) => w.s >= at);
      }
      return [a, b];
    });
    if (hit) ch.set(track.id, items);
  }
  return ch.size ? done(withItems(tl, ch)) : fail('Nothing to split here.');
}

/**
 * Delete items. Main Video always closes up (R14). With ripple, deleting Main Video clips also pulls later un-anchored
 * items on every unlocked track left by the removed length; deleting overlay items closes the gap on their own track only
 * (it can't close a gap in the speech). Anchored and auto items follow the speech by themselves. Never empties Main Video.
 */
export function removeItems(tl: Timeline, ids: string[], ripple: boolean): Result {
  if (!ids.length) return fail('Nothing selected.');
  const locs = ids.map((id) => locate(tl, id));
  for (const l of locs) { const why = blocked(tl, l); if (why) return fail(why); }
  const gone = new Set(ids);
  const main = mainTrack(tl);
  const seq = packed(tl);
  if (seq.every((i) => gone.has(i.id))) return fail('Main Video needs at least one clip.');
  const segs = timelineSegs(tl);
  const ranges = new Map<string | null, Span[]>(); // null = Main Video ranges, which ripple every track
  for (const { track, item } of locs as { track: Track; item: Item }[]) {
    if (ripple && cutOut(tl, item, segs)) return fail(CUT_OUT); // a plain delete still removes it
    const key = track === main ? null : track.id;
    ranges.set(key, [...(ranges.get(key) ?? []), track === main ? seq.find((i) => i.id === item.id)! : spanOf(tl, item, segs)]);
  }
  const shift = (it: Item, rs: Span[]) => {
    if (it.anchor || it.props.auto === true) return it;
    const d = merge(rs).reduce((n, r) => n + (r.end <= it.start + EPS ? r.end - r.start : 0), 0);
    return d ? { ...it, start: it.start - d, end: it.end - d } : it;
  };
  const ch = new Map<string, Item[]>();
  for (const track of tl.tracks) {
    if (track === main) { ch.set(track.id, lay(seq.filter((i) => !gone.has(i.id)))); continue; }
    const rs = ripple && !track.locked ? [...(ranges.get(null) ?? []), ...(ranges.get(track.id) ?? [])] : [];
    if (!rs.length && !track.items.some((i) => gone.has(i.id))) continue;
    ch.set(track.id, track.items.filter((i) => !gone.has(i.id)).map((i) => (rs.length ? shift(i, rs) : i)));
  }
  return done(withItems(tl, ch));
}
function merge(rs: Span[]): Span[] {
  const out: Span[] = [];
  for (const r of [...rs].sort((a, b) => a.start - b.start)) {
    const l = out[out.length - 1];
    if (l && r.start <= l.end + EPS) l.end = Math.max(l.end, r.end);
    else out.push({ start: r.start, end: r.end });
  }
  return out;
}

/** A copy right after the item on the same track. Refused on Main Video (R27). */
export function duplicateItem(tl: Timeline, itemId: string): Result {
  const loc = locate(tl, itemId);
  const why = blocked(tl, loc);
  if (why) return fail(why);
  const { track, item } = loc!;
  // a repeated source range breaks anchoredTime (anchored items would span both copies)
  if (track === mainTrack(tl)) return fail("Duplicate isn't available on the main video.");
  const segs = timelineSegs(tl);
  if (cutOut(tl, item, segs)) return fail(CUT_OUT);
  const sp = spanOf(tl, item, segs);
  const copy = place({ ...item, id: uid(), props: { ...item.props } }, sp.end, 2 * sp.end - sp.start, segs);
  const items = [...track.items];
  items.splice(items.indexOf(item) + 1, 0, copy);
  return done(withItems(tl, new Map([[track.id, items]])));
}

/** A new hand item on a track (the caller makes it, so it knows the id). Main Video clips come only from the speech. */
export function addItem(tl: Timeline, trackId: string, item: Item): Result {
  const track = tl.tracks.find((t) => t.id === trackId);
  if (!track) return fail('That track is gone.');
  if (track.locked) return fail(LOCKED);
  if (track === mainTrack(tl)) return fail('Main Video clips come from the speech.');
  if (item.end - item.start < MIN_ITEM - EPS) return fail(SHORT);
  return done(withItems(tl, new Map([[track.id, [...track.items, item]]])));
}

/** A new empty track after the last one of its kind (else at the end). An extra video track never renders, so 'video' makes 'media'. */
export function addTrack(tl: Timeline, kind: TrackKind, name?: string): Timeline {
  const k = kind === 'video' ? 'media' : kind;
  const same = tl.tracks.filter((t) => t.kind === k).length;
  const track: Track = { id: uid(), kind: k, name: name ?? (same ? `${NAMES[k]} ${same + 1}` : NAMES[k]), items: [], muted: false, hidden: false, locked: false };
  const last = tl.tracks.map((t) => t.kind).lastIndexOf(k);
  const tracks = [...tl.tracks];
  tracks.splice(last < 0 ? tracks.length : last + 1, 0, track);
  return { ...tl, tracks };
}

export function setTrack(tl: Timeline, trackId: string, patch: Partial<Pick<Track, 'name' | 'muted' | 'hidden' | 'locked'>>): Timeline {
  return { ...tl, tracks: tl.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)) };
}

/**
 * Reorder a track (later tracks draw on top). Main Video stays first: it never moves and nothing goes above it.
 * Refused (same tl) when the first track of the kind would change: auto items and the R15 on/off gate live on that track.
 */
export function moveTrack(tl: Timeline, trackId: string, toIndex: number): Timeline {
  const from = tl.tracks.findIndex((t) => t.id === trackId);
  if (from < 0 || tl.tracks[from] === mainTrack(tl)) return tl;
  const tracks = [...tl.tracks];
  const [t] = tracks.splice(from, 1);
  const lo = tracks[0] === mainTrack(tl) ? 1 : 0;
  tracks.splice(Math.max(lo, Math.min(tracks.length, toIndex)), 0, t);
  const firstOf = (ts: Track[]) => ts.find((x) => x.kind === t.kind);
  return firstOf(tracks) === firstOf(tl.tracks) ? { ...tl, tracks } : tl;
}

/** Empty, unlocked tracks only; never the last video track. */
export function deleteTrack(tl: Timeline, trackId: string): Result {
  const t = tl.tracks.find((x) => x.id === trackId);
  if (!t) return fail('That track is gone.');
  if (t.locked) return fail(LOCKED);
  if (t.kind === 'video' && tl.tracks.filter((x) => x.kind === 'video').length < 2) return fail("Main Video can't be deleted.");
  if (t.items.length) return fail('Only empty tracks can be deleted.');
  return done({ ...tl, tracks: tl.tracks.filter((x) => x !== t) });
}

/** The nearest target within slopPx pixels of t, else t. */
export function snapTime(t: number, targets: number[], pxPerSec: number, slopPx = 8): number {
  let best = t, gap = slopPx / pxPerSec + EPS;
  for (const x of targets) if (Math.abs(x - t) <= gap) { gap = Math.abs(x - t); best = x; }
  return best;
}

/**
 * Sorted, unique snap times (output s): 0, the playhead, word edges, cut edges and every item edge (at itemSpan).
 * `words` are output time (edit.words); `segs` are the Main Video segs (timelineSegs). The caller drops the dragged item's own edges.
 */
export function snapTargets(tl: Timeline, playhead: number, words: Word[], segs: Seg[]): number[] {
  const main = mainTrack(tl);
  const xs = [0, playhead, ...words.flatMap((w) => [w.s, w.e]), ...segs.flatMap((g) => [g.outS, g.outE])];
  for (const t of tl.tracks) {
    if (t === main) continue;
    for (const it of t.items) { const r = itemSpan(tl, it, segs); if (r) xs.push(r.start, r.end); }
  }
  return [...new Set(xs)].sort((a, b) => a - b);
}

/**
 * Set a keyframe at item-local time t (as Keyframe.t), replacing one at the same t; keys stay sorted. Without an ease a
 * replaced key keeps its own (a new key: linear). Main Video, auto, locked or missing items: tl comes back unchanged.
 */
export function setKey(tl: Timeline, itemId: string, prop: KeyProp, t: number, v: number, ease?: Ease): Timeline {
  const loc = locate(tl, itemId);
  if (blocked(tl, loc) || loc!.track === mainTrack(tl)) return tl;
  const { track, item } = loc!;
  const ks = item.keys?.[prop] ?? [];
  const old = ks.find((k) => Math.abs(k.t - t) < 1e-3);
  const next = [...ks.filter((k) => k !== old), { t, v, ease: ease ?? old?.ease ?? 'linear' }].sort((a, b) => a.t - b.t);
  return withItems(tl, swap(track, item, { ...item, keys: { ...item.keys, [prop]: next } }));
}

/** Anchor the item to the speech playing under it now (SFX: a point at its start). Main Video, auto, locked, missing or cut out: unchanged. */
export function linkToSpeech(tl: Timeline, itemId: string, segs: Seg[]): Timeline {
  const loc = locate(tl, itemId);
  if (blocked(tl, loc) || loc!.track === mainTrack(tl)) return tl;
  const { track, item } = loc!;
  if (cutOut(tl, item, segs)) return tl;
  const sp = spanOf(tl, item, segs);
  return withItems(tl, swap(track, item, { ...item, ...sp, anchor: anchorAt(segs, sp.start, sp.end, track.kind === 'sfx') }));
}

/** Patch an item's props (an undefined value deletes the prop, e.g. layout: undefined = Auto). Main Video items are allowed. */
export function setProps(tl: Timeline, itemId: string, patch: Record<string, unknown>): Result {
  const loc = locate(tl, itemId);
  const why = blocked(tl, loc);
  if (why) return fail(why);
  const { track, item } = loc!;
  const props = { ...item.props, ...patch };
  for (const [k, v] of Object.entries(patch)) if (v === undefined) delete props[k];
  return done(withItems(tl, swap(track, item, { ...item, props })));
}

const KEY_EPS = 1e-3; // the same "same time" setKey uses
/** Move the key at item-local `from` to `to`, clamped to 0..the item's length; a key already at `to` is replaced. */
export function moveKey(tl: Timeline, itemId: string, prop: KeyProp, from: number, to: number): Result {
  const loc = locate(tl, itemId);
  const why = blocked(tl, loc) ?? (loc!.track === mainTrack(tl) ? 'Main Video clips have no keyframes.' : null);
  if (why) return fail(why);
  const { track, item } = loc!;
  const ks = item.keys?.[prop] ?? [];
  const k = ks.find((x) => Math.abs(x.t - from) < KEY_EPS);
  if (!k) return fail('No keyframe there.');
  const sp = spanOf(tl, item, timelineSegs(tl));
  const t = Math.max(0, Math.min(sp.end - sp.start, to));
  const next = [...ks.filter((x) => x !== k && Math.abs(x.t - t) >= KEY_EPS), { ...k, t }].sort((a, b) => a.t - b.t);
  return done(withItems(tl, swap(track, item, { ...item, keys: { ...item.keys, [prop]: next } })));
}

/** Remove the key at item-local t (the last one removes the prop). Nothing there, Main Video, auto or locked: tl unchanged. */
export function removeKey(tl: Timeline, itemId: string, prop: KeyProp, t: number): Timeline {
  const loc = locate(tl, itemId);
  if (blocked(tl, loc) || loc!.track === mainTrack(tl)) return tl;
  const { track, item } = loc!;
  const ks = item.keys?.[prop] ?? [];
  const next = ks.filter((x) => Math.abs(x.t - t) >= KEY_EPS);
  if (next.length === ks.length) return tl;
  const keys = { ...item.keys, [prop]: next };
  if (!next.length) delete keys[prop];
  return withItems(tl, swap(track, item, { ...item, keys }));
}
