// The timeline overlay pass: hand-made B-roll, media and text items, drawn the same way in the preview and in export.
// B-roll / media go through renderFrame's `under` hook (below grain and captions); text items draw after renderFrame.
// Auto items are skipped (renderFrame already draws them), and video/caption tracks are never drawn here (see tracks.ts).
import { lerp, outExpo, inOut } from './ease.ts';
import { CLIP_IN, clipWindows } from './layouts.ts';
import { placed, resolveText, setText, resetTracking, caseText } from './text.ts';
import type { TextOverrides } from './text.ts';
import { anchoredTime, timelineSegs, type Timeline, type Track, type Item, type Keyframe, type KeyProp, type TrackKind, type Ease } from './tracks.ts';
import { buildBed, normalize, renderLoop, renderSfx, trackById, type BedMusic, type SfxId, type SoundSettings } from './sound.ts';
import type { FrameSrc } from './render.ts';
import type { Pack, CaptionStyleId } from './packs.ts';
import type { MG, Edit, Seg } from './style.ts';

const EASE: Record<Exclude<Ease, 'hold'>, (x: number) => number> = {
  linear: (x) => x, out: outExpo, inOut, in: (x) => 1 - outExpo(1 - x), // 'in' = outExpo mirrored
};

/** Value of a keyed property at item-local time t; the earlier key's ease shapes each span. Keys sorted by t. */
export function sampleKey(keys: Keyframe[] | undefined, t: number, fallback: number): number {
  if (!keys?.length) return fallback;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (t >= b.t) continue;
    return a.ease === 'hold' ? a.v : lerp(a.v, b.v, EASE[a.ease]((t - a.t) / Math.max(1e-9, b.t - a.t)));
  }
  return keys[keys.length - 1].v;
}

/** Where an item plays now: an anchored item follows its speech through cuts (null = cut out); a point anchor keeps the item's length. */
export function itemSpan(tl: Timeline, item: Item, segs?: Seg[]): { start: number; end: number } | null {
  if (!item.anchor) return { start: item.start, end: item.end };
  const r = anchoredTime(tl, item.anchor, segs ?? timelineSegs(tl));
  return r && (r.end - r.start < 1e-9 ? { start: r.start, end: r.start + item.end - item.start } : r);
}

/**
 * Hand-made items playing at output time t (start inclusive, end exclusive, from itemSpan) on visible, unmuted tracks,
 * in track order. Auto items are left out before any span work; the Main Video segs are derived once per call.
 */
export function itemsAt(tl: Timeline, t: number, kinds?: TrackKind[]): { track: Track; item: Item; start: number; end: number }[] {
  return liveItems(tl, kinds, t);
}

function liveItems(tl: Timeline, kinds?: TrackKind[], t?: number): { track: Track; item: Item; start: number; end: number }[] {
  const out: { track: Track; item: Item; start: number; end: number }[] = [];
  let segs: Seg[] | undefined;
  for (const track of tl.tracks) {
    if (track.hidden || track.muted || (kinds && !kinds.includes(track.kind))) continue;
    for (const item of track.items) {
      if (item.props.auto === true) continue;
      const r = itemSpan(tl, item, item.anchor ? (segs ??= timelineSegs(tl)) : undefined);
      if (r && (t == null || (t >= r.start && t < r.end))) out.push({ track, item, ...r });
    }
  }
  return out;
}

/** Source time inside an item's media at output time t (start = its itemSpan start). Export keys its decoded frames on this. */
export const localT = (item: Item, t: number, start = item.start) => t - start + (item.srcIn ?? 0);

/** Timeline music/sfx/audio items to mix into the bed: hand-made, with an asset, on live tracks, at their itemSpan. */
export function bedInputs(tl: Timeline): { t: number; end: number; kind: TrackKind; asset: NonNullable<Item['asset']>; volume: Keyframe[] | undefined; item: Item }[] {
  return liveItems(tl, ['music', 'sfx', 'audio'])
    .filter(({ item }) => item.asset)
    .map(({ track, item, start, end }) => ({ t: start, end, kind: track.kind, asset: item.asset!, volume: item.keys?.volume, item }));
}

/** buf[off, off+n) copied, times the volume curve. */
function baked(src: AudioBuffer, off: number, n: number, vol?: (sec: number) => number): AudioBuffer {
  const sr = src.sampleRate;
  const out = new AudioBuffer({ length: n, numberOfChannels: src.numberOfChannels, sampleRate: sr });
  for (let c = 0; c < src.numberOfChannels; c++) {
    const a = src.getChannelData(c), d = out.getChannelData(c);
    for (let i = 0; i < n; i++) d[i] = a[off + i] * (vol ? vol(i / sr) : 1);
  }
  return out;
}

/**
 * The timeline's hand-made audio as one bed: music items through buildBed's music path (looped, ducked, musicVol),
 * sfx/audio items through its user path (sfxVol). 'gen' assets render with renderLoop / renderSfx; others come from decode.
 */
export async function timelineBed(edit: Edit, tl: Timeline, s: SoundSettings, o: {
  sr: number; decode: (item: Item) => Promise<AudioBuffer | null>;
  loop?: (id: string, sr: number) => Promise<{ buf: AudioBuffer; loop: number }>;
  sfx?: (id: SfxId, sr: number) => Promise<{ buf: AudioBuffer; anchor: number; level: number }>;
  signal?: AbortSignal;
}): Promise<AudioBuffer | null> {
  const { sr } = o;
  const loopOf = o.loop ?? ((id: string, r: number) => renderLoop(trackById(id), r));
  const sfxOf = o.sfx ?? renderSfx;
  const music: BedMusic[] = [], user: { t: number; buf: AudioBuffer; gain: number }[] = [];
  for (const b of bedInputs(tl)) {
    if (o.signal?.aborted) throw new Error('cancelled');
    const len = Math.round((b.end - b.t) * sr);
    if (len <= 0) continue;
    const vol = b.volume ? (sec: number) => sampleKey(b.volume, sec, 1) : undefined;
    if (b.kind === 'music') {
      // shortcut: music starts from the top of its loop/file (srcIn ignored), upgrade when music items get trimmed in the UI.
      if (b.asset.kind === 'gen') { const L = await loopOf(b.asset.id, sr).catch(() => null); if (!L) continue; music.push({ t: b.t, len, buf: L.buf, loop: L.loop, vol }); continue; }
      const src = await o.decode(b.item).catch(() => null);
      if (!src) continue;
      normalize(src, src.length, -20); // the same level the uploaded-music path uses
      music.push({ t: b.t, len, buf: src, loop: src.length / sr, xfade: src.length >= len ? 0 : Math.min(Math.round(sr * 1.5), Math.floor(src.length / 4)), vol });
      continue;
    }
    if (b.asset.kind === 'gen') {
      const fx = await sfxOf(b.asset.id as SfxId, sr).catch(() => null); // one bad render skips the item, not the export
      if (!fx) continue;
      // the buffer starts fx.anchor before the item, so the curve is read in item time
      user.push({ t: b.t - fx.anchor, buf: vol ? baked(fx.buf, 0, fx.buf.length, (sec) => vol(sec - fx.anchor)) : fx.buf, gain: fx.level });
      continue;
    }
    const src = await o.decode(b.item).catch(() => null);
    const off = Math.round((b.item.srcIn ?? 0) * sr), n = src ? Math.min(src.length - off, len) : 0;
    if (!src || n <= 0) continue;
    let pk = 0;
    for (let c = 0; c < src.numberOfChannels; c++) { const d = src.getChannelData(c); for (let i = off; i < off + n; i++) pk = Math.max(pk, Math.abs(d[i])); }
    // gain from the clip's own peak, so the volume curve baked in is not normalised away
    user.push({ t: b.t, buf: baked(src, off, n, vol), gain: 0.5 / (pk || 1) });
  }
  if (!music.length && !user.length) return null;
  return (await buildBed(edit, { ...s, music: 'off', sfx: [] }, { sr, group: '', user, music }))?.buf ?? null;
}

/** Export's frame lookup over decoded-frame maps keyed `${asset.id}@${localT}` (bx.items, overlayFrames); first hit wins. */
export const frameLookup = (...maps: (Map<string, FrameSrc> | null | undefined)[]): OverlayCtx['frame'] => (a, lt) => {
  const k = `${a.id}@${lt}`;
  for (const m of maps) { const f = m?.get(k); if (f) return f; }
  return null;
};

/** The Blob behind a timeline audio item: its own (a detached upload / userSfx), a project B-roll file, else audioBlob for non-local (drive) assets. */
export async function itemBlob(it: Item, brolls?: { id: string; blob?: Blob | null }[], audioBlob?: (item: Item) => Promise<Blob | null>): Promise<Blob | null> {
  if (it.props.blob instanceof Blob) return it.props.blob;
  if (it.asset?.kind === 'local') return brolls?.find((x) => x.id === it.asset!.id)?.blob ?? null;
  return it.asset && audioBlob ? audioBlob(it) : null;
}

export interface OverlayCtx { frame: (asset: NonNullable<Item['asset']>, localT: number) => FrameSrc | null; pack: Pack; text?: TextOverrides; capStyle: CaptionStyleId }
export type TextDrawer = (ctx: CanvasRenderingContext2D, item: Item, lt: number, W: number, H: number, o: OverlayCtx) => void;

const textStyles = new Map<string, TextDrawer>();
let driveFrame: OverlayCtx['frame'] | null = null;
/** Lane 2 registers 'kinetic'; unknown styles draw as plain text. */
export function registerTextStyle(style: string, f: TextDrawer) { textStyles.set(style, f); }
/** Lane 3 registers 'drive' for the preview; until then drive assets draw nothing there (export uses ExportOpts.overlayFrames). */
export function registerFrameSource(_kind: 'drive', f: OverlayCtx['frame']) { driveFrame = f; }

const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
/** Keyed x, y (0..1 of the frame, centre), scale (1 = 100%), rotation (deg), opacity (0..1); props hold the static value. */
const kv = (it: Item, k: KeyProp, lt: number, d: number) => sampleKey(it.keys?.[k], lt, num(it.props[k], d));
const xf = (it: Item, lt: number, x0: number, y0: number) =>
  ({ x: kv(it, 'x', lt, x0), y: kv(it, 'y', lt, y0), p: { scale: kv(it, 'scale', lt, 1) * 100, rotation: kv(it, 'rotation', lt, 0), opacity: kv(it, 'opacity', lt, 1) * 100 } });

function drawMedia(ctx: CanvasRenderingContext2D, W: number, H: number, it: Item, t: number, start: number, o: OverlayCtx) {
  const a = it.asset;
  if (!a) return;
  const lt = localT(it, t, start);
  // export hands drive frames in through o.frame (overlayFrames); the preview falls back to the registered source
  const fr = o.frame(a, lt) ?? (a.kind === 'drive' ? driveFrame?.(a, lt) ?? null : null);
  if (!fr) return;
  if (typeof it.props.win === 'string') {
    // Inside the window(s) renderFrame drew for this layout: same place, same corners; a phone gets its camera pill back on top.
    const k = Math.min(W, H) / 1080;
    for (const r of clipWindows(it.props.win, W, H, t - start + CLIP_IN, t)) {
      const z = Math.max(r.w / fr.w, r.h / fr.h);
      ctx.save();
      ctx.globalAlpha *= Math.min(1, Math.max(0, (t - start) / 0.25));
      ctx.beginPath(); ctx.roundRect(r.x, r.y, r.w, r.h, r.r); ctx.clip();
      ctx.drawImage(fr.img, r.x + (r.w - fr.w * z) / 2, r.y + (r.h - fr.h * z) / 2, fr.w * z, fr.h * z);
      if (it.props.win === 'phone') { ctx.fillStyle = '#101010'; ctx.beginPath(); ctx.roundRect(r.x + r.w * 0.34, r.y + 16 * k, r.w * 0.32, 30 * k, 15 * k); ctx.fill(); }
      ctx.restore();
    }
    return;
  }
  const pip = it.props.mode === 'pip';
  const s = pip ? (0.4 * W) / fr.w : Math.max(W / fr.w, H / fr.h);
  const w = fr.w * s, h = fr.h * s;
  const { x, y, p } = xf(it, t - start, pip ? 0.72 : 0.5, pip ? 0.28 : 0.5);
  placed(ctx, x * W, y * H, p, { x: -w / 2, y: -h / 2, w, h }, 'headline', undefined, () => ctx.drawImage(fr.img, -w / 2, -h / 2, w, h));
}

/** A text item's words: props.text, else the MG it was detached from (same wording as buildXml's markers), else the behind word. */
function itemText(it: Item): string {
  if (typeof it.props.text === 'string') return it.props.text;
  const mg = it.props.mg as MG | undefined;
  if (mg) return mg.kind === 'stat' ? `${mg.value} ${mg.label}` : mg.kind === 'list' ? `${mg.title}: ${mg.items.join(', ')}` : mg.kind === 'word' ? [mg.small, mg.big].filter(Boolean).join(' ') : mg.text;
  return typeof it.props.behind === 'string' ? it.props.behind : '';
}

function drawText(ctx: CanvasRenderingContext2D, W: number, H: number, it: Item, t: number, start: number, o: OverlayCtx) {
  const lt = t - start;
  const custom = textStyles.get(String(it.props.style ?? ''));
  if (custom) return custom(ctx, it, lt, W, H, o);
  const tp = resolveText('headline', o.pack, W, H, o.capStyle, o.text);
  const txt = caseText(itemText(it), tp.textCase);
  if (!txt.trim()) return;
  const size = 0.07 * Math.min(W, H) * (tp.size / 100);
  const { x, y, p } = xf(it, lt, 0.5, 0.5);
  setText(ctx, tp, size);
  const w = ctx.measureText(txt).width;
  placed(ctx, x * W, y * H, p, { x: -w / 2, y: -size / 2, w, h: size }, 'headline', undefined, () => {
    ctx.fillStyle = tp.fill;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, 0, 0);
  });
  resetTracking(ctx);
}

/** Draws the hand-made items of `kinds` (default broll/media/text) playing at t. Never touches ctx when there is nothing to draw. */
export function drawOverlays(ctx: CanvasRenderingContext2D, W: number, H: number, tl: Timeline, t: number, o: OverlayCtx, kinds: TrackKind[] = ['broll', 'media', 'text']): void {
  for (const { track, item, start } of itemsAt(tl, t, kinds.filter((k) => k === 'broll' || k === 'media' || k === 'text'))) {
    if (item.props.auto === true) continue;
    if (track.kind === 'text') drawText(ctx, W, H, item, t, start, o);
    else drawMedia(ctx, W, H, item, t, start, o);
  }
}
