// Creative subtitles: a key phrase per long shot, placed around the frame away from the face, drawn as a kinetic
// two-font lockup by the overlay pass. Importing this module registers the 'kinetic' text style (Create imports it,
// so the preview and export both have it).
import { outToSrc, rng, clean, type Edit } from './style.ts';
import type { LayoutKind } from './packs.ts';
import { registerTextStyle, sampleKey } from './overlay.ts';
import type { Item, KeyProp, Timeline } from './tracks.ts';
import { lockupFromWords, drawLockup } from './kinetic.ts';
import { groupById, type LockupFonts } from './looks.ts';
import { placed, lift } from './text.ts';
import { clamp01, outExpo } from './ease.ts';

export const CREATIVE = 'Creative';
type Pt = { x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number };

// Slot centres (0..1 of the frame): top-left, top-right, mid-left, mid-right. BOTTOM sits above the caption line (0.785 tall).
export const SLOTS: readonly Pt[] = [{ x: 0.19, y: 0.2 }, { x: 0.81, y: 0.2 }, { x: 0.19, y: 0.45 }, { x: 0.81, y: 0.45 }];
const BOTTOM: Pt = { x: 0.5, y: 0.65 };
const SLOT_W = 0.3, SLOT_H = 0.16;
export const slotBox = (x: number, y: number): Rect => ({ x: x - SLOT_W / 2, y: y - SLOT_H / 2, w: SLOT_W, h: SLOT_H });
/** A head plus margin around the framing point (tap between the eyes): 30 % of the frame each way. */
// shortcut: project.face is in source-frame coordinates, used as an output position; exact for same-aspect sources, approximate when the cover crop moves the face (landscape into 9:16).
export const faceBox = (f: Pt): Rect => ({ x: f.x - 0.15, y: f.y - 0.15, w: 0.3, h: 0.3 });
const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Slot i of the cycle, else the next one clear of the face; BOTTOM when all four touch it. */
export function pickSlot(i: number, face: Rect): Pt {
  for (let j = 0; j < SLOTS.length; j++) { const s = SLOTS[(i + j) % SLOTS.length]; if (!hit(slotBox(s.x, s.y), face)) return s; }
  return BOTTOM;
}

const FULL = new Set<LayoutKind>(['full', 'punch', 'broll']); // the speaker fills the frame: corners are free

/** Real (not auto) 'text' items: each long shot's key word plus up to 3 neighbours, anchored to their source range. */
export function creativeItems(edit: Edit, seed: number, face: Pt = { x: 0.5, y: 0.3 }): Item[] {
  const fb = faceBox(face);
  const start = Math.floor(rng(seed)() * SLOTS.length);
  const out: Item[] = [];
  for (const s of edit.shots) {
    if (s.outE - s.outS < 2 || !s.kw || s.mg || s.behind || s.card || !FULL.has(s.layout)) continue;
    const ws = edit.words.filter((w) => w.s >= s.outS && w.s < s.outE);
    if (ws.length < 2) continue;
    const k = Math.max(0, ws.findIndex((w) => clean(w.w).toLowerCase() === s.kw.toLowerCase()));
    const a = Math.max(0, Math.min(k - 2, ws.length - 4));
    const ph = ws.slice(a, a + 4), first = ph[0], last = ph[ph.length - 1];
    const p = pickSlot(start + out.length, fb);
    out.push({
      id: `creative:${s.key}`, start: first.s, end: last.e,
      // the end from the last word's start: a word end on a cut maps into the next seg
      anchor: { srcS: outToSrc(edit.segs, first.s), srcE: outToSrc(edit.segs, last.s) + (last.e - last.s) },
      props: { style: 'kinetic', text: ph.map((w) => w.w.trim()).join(' '), kw: s.kw, shotKey: s.key, x: p.x, y: p.y },
    });
  }
  return out;
}

// The Creative track is known by its id (the user may rename it); only withCreative makes it.
const CREATIVE_ID = 'creative';
const mine = (t: Timeline['tracks'][number]) => t.id === CREATIVE_ID;
export const hasCreative = (tl: Timeline | undefined): boolean => !!tl?.tracks.some(mine);

/** Add the "Creative" text track (after every other track, so the first text track stays the auto MG one) or remove it (null). Same tl when nothing changes. */
export function withCreative(tl: Timeline, items: Item[] | null): Timeline {
  const has = hasCreative(tl);
  if (items ? has : !has) return tl;
  if (!items) return { ...tl, tracks: tl.tracks.filter((t) => !mine(t)) };
  return { ...tl, tracks: [...tl.tracks, { id: CREATIVE_ID, kind: 'text', name: CREATIVE, items, muted: false, hidden: false, locked: false }] };
}

// The lockup words and fonts are built once per item / pack, not every frame (items and packs are replaced, never mutated).
const lockups = new WeakMap<Item, ReturnType<typeof lockupFromWords>>();
const fontsOf = new WeakMap<object, LockupFonts>();

registerTextStyle('kinetic', (ctx, it, lt, W, H, o) => {
  const text = String(it.props.text ?? '');
  // shortcut: the exit is timed on the phrase's source length, so a cut inside the phrase clips the exit; upgrade if the drawer gets the item's span.
  const dur = it.anchor ? it.anchor.srcE - it.anchor.srcS : it.end - it.start;
  const out = outExpo(clamp01((dur - lt) / 0.45));
  if (!text.trim() || lt <= 0 || out <= 0) return;
  const kv = (k: KeyProp, d: number) => sampleKey(it.keys?.[k], lt, typeof it.props[k] === 'number' ? (it.props[k] as number) : d);
  const u = W / 1080, maxW = SLOT_W * W, maxH = SLOT_H * H, acc = lift(o.pack.accent);
  let L = lockups.get(it);
  if (!L) lockups.set(it, (L = lockupFromWords(text.split(/\s+/), String(it.props.kw ?? ''))));
  let F = fontsOf.get(o.pack);
  if (!F) fontsOf.set(o.pack, (F = groupById(o.pack.group).lockup(o.pack)));
  const p = { scale: kv('scale', 1) * 100, rotation: kv('rotation', 0), opacity: kv('opacity', 1) * 100 };
  placed(ctx, kv('x', 0.5) * W, kv('y', 0.5) * H, p, { x: -maxW / 2, y: -maxH / 2, w: maxW, h: maxH }, 'headline', undefined, () => {
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; // readable over bright footage; placed() restores it
    ctx.shadowBlur = 16 * u;
    drawLockup(ctx, L, F, { ink: '#FFFFFF', accent: acc, smallColor: acc }, 0, 0, 'center', maxW, 150 * u, lt, out, u, maxH);
  });
});
