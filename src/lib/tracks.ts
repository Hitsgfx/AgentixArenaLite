// The saved multi-track timeline: Main Video cuts (source time), hand overrides and overlay items.
// Looks stay derived by buildEdit; items made from the automatic edit carry props.auto === true.
// They are shown in the timeline UI but never drawn by drawOverlays or mixed into the bed:
// renderFrame/buildBed already do that. Editing an auto item calls detach() first.
// drawOverlays never draws caption or video tracks, auto or not: hand captions reach the screen via capsFromTimeline replacing edit.caps.
// Auto items have stable ids auto:<kind>:<key> and are rebuilt from the current edit by syncAuto (withTimeline runs it first).
// Main Video is ALWAYS packed (no gaps): timelineSegs lays its items end to end from 0, so a plain Delete on Main Video
// ripples the speech; Lane 1 must not leave gaps (item start/end on that track are not where it plays).
// props.exactEnd on a hand caption: no 0.5 s hold — used for imported or typed timings.
// Track flags switch auto content too (autoLive / liveSound, R15): hidden Text / B-roll, muted Music / SFX, a hidden or muted caption track (its own captions, R24).
import { srcToOut, outToSrc, type Seg, type Edit, type ShotEdit, type CapGroup, type Word, type MG } from './style.ts';
import { CLIP_LAYOUTS } from './layouts.ts';
import { sfxEvents, soundOf, resolveTrack } from './sound.ts';
import type { Project } from './db.ts';
import type { LayoutKind } from './packs.ts';

export type TrackKind = 'video' | 'broll' | 'text' | 'caption' | 'media' | 'audio' | 'music' | 'sfx';
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'hold';
export interface Keyframe { t: number; v: number; ease: Ease } // t relative to item start (s)
export type KeyProp = 'x' | 'y' | 'scale' | 'rotation' | 'opacity' | 'volume';
export interface Item {
  id: string; start: number; end: number; // timeline (output) seconds
  srcIn?: number; srcOut?: number; // Main Video / media source seconds
  anchor?: { srcS: number; srcE: number }; // linked to speech (source seconds)
  asset?: { kind: 'local'; id: string } | { kind: 'drive'; id: string; previewUrl?: string } | { kind: 'gen'; id: string };
  props: Record<string, unknown>; // per-kind; layout?: LayoutKind on video items
  keys?: Partial<Record<KeyProp, Keyframe[]>>;
}
export interface Track { id: string; kind: TrackKind; name: string; items: Item[]; muted: boolean; hidden: boolean; locked: boolean }
export interface Timeline { version: 1; tracks: Track[]; shotEdits: Record<string, ShotEdit> }

export const MIN_ITEM = 1 / 30;
// shortcut: SFX items get a fixed 0.5 s length on the timeline, upgrade when the bed reports real clip lengths.
const SFX_LEN = 0.5;

const uid = () => crypto.randomUUID();
const track = (kind: TrackKind, name: string, items: Item[]): Track => ({ id: uid(), kind, name, items, muted: false, hidden: false, locked: false });

/** Output time -> source time; an end time on a seg boundary stays in the seg it ends. */
function endToSrc(segs: Seg[], t: number): number {
  for (const g of segs) if (t > g.outS && t <= g.outE + 1e-9) return g.srcS + (Math.min(t, g.outE) - g.outS);
  return outToSrc(segs, t);
}
const shotSrc = (segs: Seg[], outS: number, outE: number) => ({ srcS: outToSrc(segs, outS), srcE: endToSrc(segs, outE) });

export function defaultTimeline(edit: Edit, p: Pick<Project, 'srcDur' | 'words' | 'shotEdits' | 'brolls' | 'userSfx' | 'sound'>): Timeline {
  const auto = (props: Record<string, unknown> = {}) => ({ auto: true, ...props });
  const src = (w: Word) => p.words[w.i!] ?? w;
  const snd = soundOf(p.sound);
  const video = edit.segs.map((g) => ({ id: uid(), start: g.outS, end: g.outE, srcIn: g.srcS, srcOut: g.srcE, props: auto() }));
  const caption = edit.caps.map((c, i) => {
    const ws = c.words.map((w) => ({ ...src(w), w: w.w, i: w.i })); // the words as shown: "/mindmap", not "slash"
    return { id: `auto:caption:${i}:${ws[0].s}`, start: c.outS, end: c.outE, anchor: { srcS: ws[0].s, srcE: ws[ws.length - 1].e }, props: auto({ words: ws }) };
  });
  const text = edit.shots.filter((s) => s.mg || s.behind).map((s) => ({ id: `auto:text:${s.key}`, start: s.outS, end: s.outE, anchor: shotSrc(edit.segs, s.outS, s.outE), props: auto({ shotKey: s.key, mg: s.mg, behind: s.behind }) }));
  const broll = edit.shots.filter((s) => s.broll).map((s) => ({
    id: `auto:broll:${s.key}`, start: s.outS, end: s.outE, anchor: shotSrc(edit.segs, s.outS, s.outE),
    asset: { kind: 'local' as const, id: s.broll!.id }, props: auto({ shotKey: s.key, mode: s.broll!.mode, shotLayout: s.layout }),
  }));
  const music = snd.music !== 'off' ? [{ id: 'auto:music', start: 0, end: edit.duration, props: auto({ music: snd.music }) }] : [];
  const sfx: Item[] = [
    ...sfxEvents(edit, snd.sfx).map((ev) => {
      const at = outToSrc(edit.segs, ev.t);
      return { id: `auto:sfx:${ev.t}:${ev.id}`, start: ev.t, end: ev.t + SFX_LEN, anchor: { srcS: at, srcE: at }, props: auto({ sfx: ev.id }) };
    }),
    ...(p.userSfx ?? []).map((u) => ({ id: `auto:sfx:${u.t}:${u.id}`, start: u.t, end: u.t + SFX_LEN, asset: { kind: 'local' as const, id: u.id }, props: auto({ userSfx: u.id, name: u.name }) })),
  ];
  return {
    version: 1,
    tracks: [
      track('video', 'Main Video', video), track('caption', 'Captions', caption), track('text', 'Text', text),
      track('broll', 'B-roll', broll), track('music', 'Music', music), track('sfx', 'Sound effects', sfx),
    ],
    shotEdits: structuredClone(p.shotEdits ?? {}),
  };
}

/**
 * R13: every auto item rebuilt from the current edit (ids auto:<kind>:<key>, as defaultTimeline makes them) on the
 * first track of its kind (captions: on autoCapTrack); hand items, the Main Video track, track flags and tl.shotEdits stay as they are.
 * A kind with no track gets no auto items; no auto captions while a live (not hidden or muted) caption track has hand items (they are edit.caps then).
 * Hidden Text / B-roll tracks and switched-off captions (R15) keep their auto items as they were.
 */
export function syncAuto(tl: Timeline, edit: Edit, p: Pick<Project, 'srcDur' | 'words' | 'shotEdits' | 'brolls' | 'userSfx' | 'sound'>): Timeline {
  const d = defaultTimeline(edit, p);
  const all = tl.tracks.flatMap((t) => t.items);
  const handCaps = tl.tracks.some((t) => t.kind === 'caption' && !t.hidden && !t.muted && t.items.some((i) => i.props.hand === true)); // R24: as capsFromTimeline counts them
  const taken = new Set(all.filter((i) => i.props.auto !== true).map((i) => i.id)); // a detached item keeps its auto: id
  // R19: id~auto, id~auto2, id~auto3… until free (each detach cycle leaves one more taken id)
  const freeId = (id: string) => { let n = 1, x = `${id}~auto`; while (taken.has(x)) x = `${id}~auto${++n}`; taken.add(x); return x; };
  const seen = new Set<TrackKind>();
  // A track R15 switched off keeps the auto items it had: the edit has none for it, and hiding must not empty the track.
  const live = autoLive(tl);
  const off = (k: TrackKind) => (k === 'text' && !live.text) || (k === 'broll' && !live.broll) || (k === 'caption' && !live.captions);
  const capT = autoCapTrack(tl);
  return {
    ...tl,
    tracks: tl.tracks.map((t) => {
      if (t.kind === 'video' || off(t.kind)) return t;
      const first = t.kind === 'caption' ? t === capT : !seen.has(t.kind);
      seen.add(t.kind);
      const fresh = first && !(t.kind === 'caption' && handCaps) ? d.tracks.find((x) => x.kind === t.kind)?.items ?? [] : [];
      return { ...t, items: [...t.items.filter((i) => i.props.auto !== true), ...fresh.map((i) => (taken.has(i.id) ? { ...i, id: freeId(i.id) } : i))] };
    }),
  };
}

/**
 * The caption track the auto captions are on, or go on: the one holding them; else (0.6) the first caption track with
 * no hand captions (the one hand captions displaced them from); else the first caption track. autoLive and syncAuto agree on it.
 */
const autoCapTrack = (tl: Timeline): Track | undefined => {
  const caps = tl.tracks.filter((t) => t.kind === 'caption');
  return caps.find((t) => t.items.some((i) => i.props.auto === true)) ?? caps.find((t) => !t.items.some((i) => i.props.hand === true)) ?? caps[0];
};

/**
 * R15: which automatic content the track flags let through (no timeline = all of it). Auto items live on the first
 * track of their kind, so that track's flag decides; a missing track means none. Captions: the flags of the track holding the auto caption items.
 */
export function autoLive(tl?: Timeline): { captions: boolean; text: boolean; broll: boolean; music: boolean; sfx: boolean } {
  if (!tl) return { captions: true, text: true, broll: true, music: true, sfx: true };
  const first = (k: TrackKind) => tl.tracks.find((t) => t.kind === k);
  const shown = (k: TrackKind) => { const t = first(k); return !!t && !t.hidden; };
  const heard = (k: TrackKind) => { const t = first(k); return !!t && !t.muted; };
  // R24: auto captions follow the caption track that holds them (autoCapTrack when none does)
  const cap = autoCapTrack(tl);
  return { captions: !!cap && !cap.hidden && !cap.muted, text: shown('text'), broll: shown('broll'), music: heard('music'), sfx: heard('sfx') };
}

/** R15: the bed's sound settings and library effects with what a muted Music / SFX track switches off (same objects when nothing is). */
export function liveSound<S extends { music: string; sfx: readonly unknown[] }, U>(tl: Timeline | undefined, s: S, userSfx: U[]): { sound: S; userSfx: U[] } {
  const live = autoLive(tl);
  if (live.music && live.sfx) return { sound: s, userSfx };
  return { sound: { ...s, ...(!live.music && { music: 'off' }), ...(!live.sfx && { sfx: [] }) }, userSfx: live.sfx ? userSfx : [] };
}

const TRACK_NAMES: Record<TrackKind, string> = { video: 'Main Video', broll: 'B-roll', text: 'Text', caption: 'Captions', media: 'Media', audio: 'Audio', music: 'Music', sfx: 'Sound effects' };
/** Items onto the first `kind` track that is neither hidden, muted nor locked (they'd be unseen, unheard or uneditable); none = a new track after the last one of that kind. */
export function liveTrack(tl: Timeline, kind: TrackKind, items: Item[], name = TRACK_NAMES[kind]): Timeline {
  const live = tl.tracks.find((t) => t.kind === kind && !t.hidden && !t.muted && !t.locked);
  if (live) return { ...tl, tracks: tl.tracks.map((t) => (t === live ? { ...t, items: [...t.items, ...items] } : t)) };
  const last = tl.tracks.map((t) => t.kind).lastIndexOf(kind);
  const tracks = [...tl.tracks];
  tracks.splice(last < 0 ? tracks.length : last + 1, 0, track(kind, name, items));
  return { ...tl, tracks };
}

export function mainTrack(tl: Timeline): Track {
  return tl.tracks.find((t) => t.kind === 'video')!;
}

/** Main Video items -> segs, sorted by start, out times contiguous from 0. */
export function timelineSegs(tl: Timeline): Seg[] {
  let out = 0;
  return [...mainTrack(tl).items].sort((a, b) => a.start - b.start).map((it) => {
    const g = { srcS: it.srcIn!, srcE: it.srcOut!, outS: out, outE: out + (it.srcOut! - it.srcIn!) };
    out += it.srcOut! - it.srcIn!;
    return g;
  });
}

/** tl.shotEdits, then each video item's layout on every shot whose first word's source time is inside that item. */
export function shotEditsOf(tl: Timeline, edit: Edit): Record<string, ShotEdit> {
  const out = structuredClone(tl.shotEdits);
  const vids = mainTrack(tl).items.filter((it) => it.props.layout);
  if (!vids.length) return out;
  for (const s of edit.shots) {
    const w = edit.words.find((x) => `w${x.i}` === s.key);
    if (!w) continue;
    const t = outToSrc(edit.segs, w.s);
    const v = vids.find((it) => t >= it.srcIn! - 1e-9 && t < it.srcOut! - 1e-9);
    if (v) out[s.key] = { ...out[s.key], layout: v.props.layout as LayoutKind };
  }
  return out;
}

/** Where a source range plays on the timeline now; null when it was cut out completely. */
export function anchoredTime(tl: Timeline, a: { srcS: number; srcE: number }, segs: Seg[] = timelineSegs(tl)): { start: number; end: number } | null {
  let start = Infinity, end = -Infinity;
  const point = a.srcE - a.srcS < 1e-9;
  for (const g of segs) {
    const lo = Math.max(a.srcS, g.srcS), hi = Math.min(a.srcE, g.srcE);
    if (point ? lo > hi + 1e-9 : hi - lo <= 1e-9) continue;
    start = Math.min(start, g.outS + (lo - g.srcS));
    end = Math.max(end, g.outS + (hi - g.srcS));
  }
  return start === Infinity ? null : { start, end };
}

/**
 * Hand-made caption items on caption tracks that are neither hidden nor muted -> caption groups; null while captions are still automatic.
 * Word times and group times both come from timelineSegs(tl); the segs argument is ignored (kept for callers).
 */
export function capsFromTimeline(tl: Timeline, _segs?: Seg[]): CapGroup[] | null {
  const segs = timelineSegs(tl);
  const hand = tl.tracks.filter((t) => t.kind === 'caption' && !t.hidden && !t.muted).flatMap((t) => t.items).filter((it) => it.props.hand === true);
  if (!hand.length) return null;
  const caps: CapGroup[] = [];
  const exact = new Set<CapGroup>();
  for (const it of hand) {
    const r = it.anchor ? anchoredTime(tl, it.anchor, segs) : { start: it.start, end: it.end };
    if (!r) continue;
    const words: Word[] = [];
    for (const w of (it.props.words as Word[] | undefined) ?? []) {
      const s = srcToOut(segs, w.s);
      if (s == null) continue;
      words.push({ w: w.w, s, e: srcToOut(segs, w.e) ?? s + (w.e - w.s), i: w.i });
    }
    if (!words.length) continue;
    const g = { outS: r.start, outE: r.end, words };
    if (it.props.exactEnd === true) exact.add(g);
    caps.push(g);
  }
  caps.sort((a, b) => a.outS - b.outS);
  // The same 0.5 s hold buildEdit gives each group, stopping at the next one.
  const dur = segs.length ? segs[segs.length - 1].outE : Infinity;
  caps.forEach((c, i) => { if (!exact.has(c)) c.outE = Math.min(caps[i + 1]?.outS ?? dur, c.outE + 0.5); });
  return caps;
}

export const DETACH_REFUSED = 'Edit this one in the Shots panel.';
/** R16: can the overlay pass draw this auto item the way renderFrame does? Split or card-layout B-roll, designed MGs and behind words: no. */
function overlayCanDraw(kind: TrackKind, it: Item): boolean {
  if (kind === 'broll') return it.props.mode !== 'split' && !(CLIP_LAYOUTS as readonly unknown[]).includes(it.props.shotLayout);
  if (kind !== 'text') return true;
  const mg = it.props.mg as MG | undefined;
  return !it.props.behind && (!mg || (mg.kind === 'hook' && mg.style !== 'lockup' && !mg.behind));
}

/**
 * Turn an auto item into a real one and switch its automatic source off. Pure: returns new copies.
 * Built-in music and SFX become 'gen' assets (track id / SfxId) so the timeline bed can render them;
 * `group` is the edit's resolved style group (pack.group, as the live bed uses), which picks the Auto music track.
 * Refuses (inputs returned unchanged, plus `refused`) what the overlay pass can't draw the same way (R16).
 */
export function detach(tl: Timeline, itemId: string, p: Project, group: string): { tl: Timeline; p: Project; refused?: string } {
  const t0 = tl.tracks.find((t) => t.items.some((i) => i.id === itemId));
  const i0 = t0?.items.find((i) => i.id === itemId);
  if (!t0 || !i0 || i0.props.auto !== true) return { tl, p };
  if (!overlayCanDraw(t0.kind, i0)) return { tl, p, refused: DETACH_REFUSED };
  const t2 = structuredClone(tl);
  const tr = t2.tracks.find((t) => t.id === t0.id)!;
  const it = tr.items.find((i) => i.id === itemId)!;
  const real = (i: Item, extra: Record<string, unknown> = {}) => { i.props = { ...i.props, auto: false, ...extra }; };
  const key = it.props.shotKey as string;
  const p2: Project = { ...p };
  switch (tr.kind) {
    case 'broll': real(it); t2.shotEdits[key] = { ...t2.shotEdits[key], broll: null }; break;
    case 'text': real(it); t2.shotEdits[key] = { ...t2.shotEdits[key], mg: null }; break;
    case 'caption': tr.items.forEach((i) => real(i, { hand: true })); break;
    case 'music': {
      const mt = resolveTrack(soundOf(p.sound), group);
      it.asset = mt ? { kind: 'gen', id: mt.id } : { kind: 'local', id: 'music' };
      real(it, mt ? {} : { blob: p.music?.blob ?? undefined }); // uploaded music keeps its Blob, like a userSfx
      p2.sound = { ...p.sound, music: 'off' };
      break;
    }
    case 'sfx':
      if (it.props.userSfx) {
        const u = p.userSfx?.find((x) => x.id === it.props.userSfx);
        real(it, { blob: u?.blob }); // the clip leaves p.userSfx, so the item keeps its sound
        p2.userSfx = (p.userSfx ?? []).filter((x) => x.id !== it.props.userSfx);
      } else {
        // Removing the SfxId stops every event of that kind, so all of them become real items.
        tr.items.forEach((i) => { if (i.props.auto === true && i.props.sfx === it.props.sfx) { real(i); i.asset = { kind: 'gen', id: it.props.sfx as string }; } });
        p2.sound = { ...p.sound, sfx: soundOf(p.sound).sfx.filter((x) => x !== it.props.sfx) };
      }
      break;
    default: real(it);
  }
  return { tl: t2, p: p2 };
}
