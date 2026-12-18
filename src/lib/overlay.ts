// The timeline overlay pass: hand-made B-roll, media and text items, drawn after renderFrame the
// same way in the preview and in export. Auto items are skipped (renderFrame already draws them),
// and video/caption tracks are never drawn here (see tracks.ts).
import { lerp, outExpo, inOut } from './ease.ts';
import { placed, resolveText, setText, resetTracking, caseText } from './text.ts';
import type { TextOverrides } from './text.ts';
import type { Timeline, Track, Item, Keyframe, KeyProp, TrackKind, Ease } from './tracks.ts';
import type { FrameSrc } from './render.ts';
import type { Pack, CaptionStyleId } from './packs.ts';
import type { MG } from './style.ts';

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

/** Items playing at output time t (start inclusive, end exclusive) on visible, unmuted tracks, in track order. */
export function itemsAt(tl: Timeline, t: number, kinds?: TrackKind[]): { track: Track; item: Item }[] {
  const out: { track: Track; item: Item }[] = [];
  for (const track of tl.tracks) {
    if (track.hidden || track.muted || (kinds && !kinds.includes(track.kind))) continue;
    for (const item of track.items) if (t >= item.start && t < item.end) out.push({ track, item });
  }
  return out;
}

/** Source time inside an item's media at output time t. Export keys its decoded frames on this. */
export const localT = (item: Item, t: number) => t - item.start + (item.srcIn ?? 0);

/** Timeline music/sfx/audio items to mix into the bed: hand-made, with an asset, on live tracks. */
export function bedInputs(tl: Timeline): { t: number; asset: NonNullable<Item['asset']>; volume: Keyframe[] | undefined; item: Item }[] {
  return tl.tracks
    .filter((tr) => !tr.muted && !tr.hidden && (tr.kind === 'music' || tr.kind === 'sfx' || tr.kind === 'audio'))
    .flatMap((tr) => tr.items)
    .filter((it) => it.props.auto !== true && it.asset)
    .map((item) => ({ t: item.start, asset: item.asset!, volume: item.keys?.volume, item }));
}

export interface OverlayCtx { frame: (asset: NonNullable<Item['asset']>, localT: number) => FrameSrc | null; pack: Pack; text?: TextOverrides; capStyle: CaptionStyleId }
export type TextDrawer = (ctx: CanvasRenderingContext2D, item: Item, lt: number, W: number, H: number, o: OverlayCtx) => void;

const textStyles = new Map<string, TextDrawer>();
let driveFrame: OverlayCtx['frame'] | null = null;
/** Lane 2 registers 'kinetic'; unknown styles draw as plain text. */
export function registerTextStyle(style: string, f: TextDrawer) { textStyles.set(style, f); }
/** Lane 3 registers 'drive'; until then drive assets draw nothing. */
export function registerFrameSource(_kind: 'drive', f: OverlayCtx['frame']) { driveFrame = f; }

const num = (v: unknown, d: number) => (typeof v === 'number' ? v : d);
/** Keyed x, y (0..1 of the frame, centre), scale (1 = 100%), rotation (deg), opacity (0..1); props hold the static value. */
const kv = (it: Item, k: KeyProp, lt: number, d: number) => sampleKey(it.keys?.[k], lt, num(it.props[k], d));
const xf = (it: Item, lt: number, x0: number, y0: number) =>
  ({ x: kv(it, 'x', lt, x0), y: kv(it, 'y', lt, y0), p: { scale: kv(it, 'scale', lt, 1) * 100, rotation: kv(it, 'rotation', lt, 0), opacity: kv(it, 'opacity', lt, 1) * 100 } });

function drawMedia(ctx: CanvasRenderingContext2D, W: number, H: number, it: Item, t: number, o: OverlayCtx) {
  const a = it.asset;
  if (!a) return;
  const fr = a.kind === 'drive' ? driveFrame?.(a, localT(it, t)) ?? null : o.frame(a, localT(it, t));
  if (!fr) return;
  const pip = it.props.mode === 'pip';
  const s = pip ? (0.4 * W) / fr.w : Math.max(W / fr.w, H / fr.h);
  const w = fr.w * s, h = fr.h * s;
  const { x, y, p } = xf(it, t - it.start, pip ? 0.72 : 0.5, pip ? 0.28 : 0.5);
  placed(ctx, x * W, y * H, p, { x: -w / 2, y: -h / 2, w, h }, 'headline', undefined, () => ctx.drawImage(fr.img, -w / 2, -h / 2, w, h));
}

/** A text item's words: props.text, else the MG it was detached from (same wording as buildXml's markers), else the behind word. */
function itemText(it: Item): string {
  if (typeof it.props.text === 'string') return it.props.text;
  const mg = it.props.mg as MG | undefined;
  if (mg) return mg.kind === 'stat' ? `${mg.value} ${mg.label}` : mg.kind === 'list' ? `${mg.title}: ${mg.items.join(', ')}` : mg.kind === 'word' ? [mg.small, mg.big].filter(Boolean).join(' ') : mg.text;
  return typeof it.props.behind === 'string' ? it.props.behind : '';
}

function drawText(ctx: CanvasRenderingContext2D, W: number, H: number, it: Item, t: number, o: OverlayCtx) {
  const lt = t - it.start;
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

/** Draws the hand-made broll/media/text items playing at t. Never touches ctx when there is nothing to draw. */
export function drawOverlays(ctx: CanvasRenderingContext2D, W: number, H: number, tl: Timeline, t: number, o: OverlayCtx): void {
  for (const { track, item } of itemsAt(tl, t, ['broll', 'media', 'text'])) {
    if (item.props.auto === true) continue;
    if (track.kind === 'text') drawText(ctx, W, H, item, t, o);
    else drawMedia(ctx, W, H, item, t, o);
  }
}
