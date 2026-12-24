// Card layouts (Floating card, Gallery cards, Stacked cards): pure geometry, shared by render.ts and the tests.
// Aspects follow geo()/xgeo(): wide = W > H, tall = H/W > 1.5, the rest (4:5, 1:1) use the same rules.
// 16:9 lays gallery and stacked out side by side: cards on the left, the speaker on the right (captions sit under it).

export type CardLayout = 'float' | 'gallery' | 'stacked';
export const CARD_LAYOUTS: readonly CardLayout[] = ['float', 'gallery', 'stacked'];
type Rect = { x: number; y: number; w: number; h: number };

/** True when a shot draws its B-roll clip: the B-roll layout, or a layout that can hold a clip and has one attached. */
export const showsBroll = (s: { layout: string; broll?: unknown }) => s.layout === 'broll' || (!!s.broll && CLIP_LAYOUTS.includes(s.layout));

/**
 * The speaker's zoom on full-frame shapes in render.ts winFor: punch holds its zoom, card a fixed 1.04,
 * float 1.08 pushing to 1.12, the rest a slow 4.5% push over the shot. noZoom ("Effects off", R23): no push at all.
 */
export function speakerZoom(s: { layout: string; zoom: number }, lt: number, dur: number, noZoom?: boolean): number {
  const x = lt / Math.max(dur, 0.1), push = noZoom ? 0 : x < 0 ? 0 : x > 1 ? 1 : x;
  if (s.layout === 'float') return 1.08 + 0.04 * push;
  return s.layout === 'punch' ? s.zoom : s.layout === 'card' ? 1.04 : 1 + 0.045 * push;
}

const margin = (W: number, H: number) => Math.round(Math.min(W, H) * 0.07);

/** The speaker window inside the frame. */
export function windowRect(kind: CardLayout, W: number, H: number): Rect {
  const m = margin(W, H), wide = W > H, tall = H / W > 1.5;
  if (kind === 'float') return { x: 0, y: 0, w: W, h: H };
  if (wide) return { x: W * 0.52, y: m, w: W * 0.48 - m, h: H - 2 * m };
  if (kind === 'gallery') { const y = H * 0.5; return { x: m, y, w: W - 2 * m, h: (tall ? H * 0.92 : H - m) - y }; }
  const [top, h] = stackRows(W, H);
  return { x: m, y: top + h + H * 0.02, w: W - 2 * m, h };
}

/** Stacked, portrait: [top of the first card, height of each card]. */
function stackRows(W: number, H: number): [number, number] {
  const m = margin(W, H), tall = H / W > 1.5;
  const y0 = tall ? H * 0.06 : m, y1 = H - (tall ? H * 0.06 : m);
  return [y0, (y1 - y0 - H * 0.02) / 2];
}

/** The content cards (B-roll or graphics), unrotated. */
export function cardRects(kind: CardLayout, W: number, H: number): Rect[] {
  const m = margin(W, H), wide = W > H, tall = H / W > 1.5;
  if (kind === 'float') {
    // A 16:9 inset in the top third (top-left on 16:9, clear of a centred face).
    if (wide) { const h = H * 0.32; return [{ x: m, y: m, w: h * 16 / 9, h }]; }
    const h = H * (tall ? 0.21 : 0.24), w = Math.min(W - 2 * m, h * 16 / 9);
    return [{ x: (W - w) / 2, y: tall ? H * 0.07 : m, w, h }];
  }
  if (kind === 'stacked') {
    if (wide) return [{ x: m, y: m, w: W * 0.52 - W * 0.02 - m, h: H - 2 * m }];
    const [top, h] = stackRows(W, H);
    return [{ x: m, y: top, w: W - 2 * m, h }];
  }
  // Gallery: three portrait cards in a row, across the top half (left half on 16:9).
  const g = (wide ? 0.02 : 0.03) * W;
  const area = wide ? { x: m, y: m, w: W * 0.52 - g - m, h: H - 2 * m } : { x: m, y: tall ? H * 0.1 : m, w: W - 2 * m, h: 0 };
  if (!wide) area.h = H * 0.5 - H * 0.03 - area.y;
  const cw = (area.w - 2 * g) / 3, ch = Math.min(cw * 1.4, area.h);
  const y = area.y + (area.h - ch) / 2;
  return [0, 1, 2].map((i) => ({ x: area.x + i * (cw + g), y, w: cw, h: ch }));
}

// ---- Page layouts: the speaker in a card, a phone or a before / after pair on a design page. ----
// The set pages (site to relay) put a clip, a drawing or the speaker in the window; setdraw.ts draws what is around it.
export type PageLayout = 'page' | 'phone' | 'compare' | 'site' | 'laptop' | 'markup' | 'film' | 'triptych' | 'ticket' | 'rivals' | 'climb' | 'relay';
export const PAGE_LAYOUTS: readonly PageLayout[] = ['page', 'phone', 'compare', 'site', 'laptop', 'markup', 'film', 'triptych', 'ticket', 'rivals', 'climb', 'relay'];
// ---- Stage layouts: the speaker cut out in front of a drawing, or full frame under one. ----
export type StageLayout = 'spotlight' | 'orbit' | 'halo' | 'headlines' | 'chart' | 'checklist' | 'glass' | 'takeover' | 'select';
export const STAGE_LAYOUTS: readonly StageLayout[] = ['spotlight', 'orbit', 'halo', 'headlines', 'chart', 'checklist', 'glass', 'takeover', 'select'];
/** Stage layouts where the speaker stands in front of the preset background. */
export const CUTOUT_STAGES: readonly string[] = ['spotlight', 'orbit', 'halo', 'headlines', 'chart', 'checklist'];
/** Layouts a B-roll clip can be picked for, besides the B-roll layout itself. */
export const CLIP_LAYOUTS: readonly string[] = [...CARD_LAYOUTS, 'site', 'laptop', 'markup', 'film', 'triptych', 'glass', 'takeover', 'select'];
/** The Pinterest study and the set layouts: drawn on a design page, and kept for a template's numbers, lists and call to action too. */
/** The set layouts, drawn by setdraw.ts. */
export const SET_LAYOUTS: readonly string[] = [...PAGE_LAYOUTS.filter((k) => !['page', 'phone', 'compare'].includes(k)), ...STAGE_LAYOUTS];
export const STUDY_LAYOUTS: readonly string[] = ['poster', ...PAGE_LAYOUTS, ...STAGE_LAYOUTS];
export interface PageRects { win: Rect; title: Rect; before?: Rect; capX: number; capY: number }
/** Where the tags go on a page layout (centre of the end button, top-left of the name tag) and how tall a caption may be there. */
export function pageTags(kind: PageLayout, W: number, H: number): { cta: { x: number; y: number }; name: { x: number; y: number }; capH: number } {
  const p = pageRects(kind, W, H), k = Math.min(W, H) / 1080, wide = W > H, tall = H / W > 1.5, bottom = p.win.y + p.win.h;
  const cta = wide ? { x: W * 0.24, y: H * 0.9 } : tall ? { x: W / 2, y: H * 0.955 } : { x: p.win.x + p.win.w / 2, y: bottom - 66 * k };
  const name = kind === 'phone' ? { x: W * 0.07, y: bottom - 230 * k } : { x: p.win.x + 26 * k, y: bottom - (wide || tall ? 178 : 300) * k };
  // Room around the caption line: down to the frame (or the end button on upright video), up to the card.
  const below = (tall ? H * 0.927 : H * 0.99) - p.capY * H, above = p.capX * W < p.win.x ? H * 0.16 : p.capY * H - bottom;
  return { cta, name, capH: 2 * Math.min(below, above) };
}
export function pageRects(kind: PageLayout, W: number, H: number): PageRects {
  const m = margin(W, H), wide = W > H, tall = H / W > 1.5;
  if (kind === 'phone') {
    const h = H * (wide ? 0.86 : tall ? 0.6 : 0.62), w = h / 2.05;
    if (wide) return { win: { x: W * 0.7 - w / 2, y: (H - h) / 2, w, h }, title: { x: m, y: H * 0.2, w: W * 0.44, h: H * 0.34 }, capX: m / W + 0.22, capY: 0.72 };
    const y = H * (tall ? 0.22 : 0.24);
    return { win: { x: (W - w) / 2, y, w, h }, title: { x: m, y: H * 0.05, w: W - 2 * m, h: y - H * 0.07 }, capX: 0.5, capY: tall ? 0.875 : 0.93 };
  }
  if (kind === 'compare') {
    if (wide) return { before: { x: m, y: H * 0.3, w: W * 0.3, h: H * 0.42 }, win: { x: W * 0.39, y: H * 0.14, w: W * 0.61 - m, h: H * 0.66 }, title: { x: m, y: H * 0.05, w: W * 0.3, h: H * 0.16 }, capX: 0.66, capY: 0.89 };
    return {
      before: { x: m, y: H * 0.2, w: W * 0.4, h: H * (tall ? 0.2 : 0.26) }, win: { x: W * 0.27, y: H * (tall ? 0.36 : 0.38), w: W * 0.73 - m, h: H * (tall ? 0.46 : 0.46) },
      title: { x: m, y: H * 0.04, w: W - 2 * m, h: H * 0.11 }, capX: 0.5, capY: tall ? 0.885 : 0.925,
    };
  }
  if (kind === 'laptop') {
    if (wide) return { win: { x: W * 0.43, y: H * 0.13, w: W * 0.5, h: W * 0.3125 }, title: { x: m, y: H * 0.24, w: W * 0.33, h: H * 0.44 }, capX: 0.68, capY: 0.89 };
    const w = W * 0.84, y = H * (tall ? 0.33 : 0.3);
    return { win: { x: W * 0.08, y, w, h: w * (tall ? 0.7 : 0.62) }, title: { x: m, y: H * 0.06, w: W - 2 * m, h: y - H * 0.09 }, capX: 0.5, capY: tall ? 0.79 : 0.93 };
  }
  if (kind === 'film' || kind === 'triptych') { // the middle frame of three, across the whole width (three rows on upright video for the triptych)
    const title = { x: m, y: H * 0.06, w: W - 2 * m, h: H * (tall ? 0.16 : 0.17) }, capY = wide ? 0.88 : tall ? (kind === 'film' ? 0.79 : 0.87) : 0.92;
    if (kind === 'film') { const y = H * (wide ? 0.33 : 0.32), h = H * (wide ? 0.42 : tall ? 0.33 : 0.44), w = Math.min(W * 0.58, h * 1.1); return { win: { x: (W - w) / 2, y, w, h }, title, capX: 0.5, capY }; }
    if (wide) { const w = (W - 2 * m - 0.04 * W) / 3; return { win: { x: (W - w) / 2, y: H * 0.28, w, h: H * 0.5 }, title, capX: 0.5, capY }; }
    const y0 = H * 0.25, h = (H * (tall ? 0.55 : 0.58) - 0.02 * H) / 3;
    return { win: { x: m, y: y0 + h + 0.01 * H, w: W - 2 * m, h }, title, capX: 0.5, capY };
  }
  if (wide) return { win: { x: W * 0.45, y: H * 0.12, w: W * 0.55 - m, h: H * 0.68 }, title: { x: m, y: H * 0.24, w: W * 0.36, h: H * 0.44 }, capX: 0.45 + (0.55 - m / W) / 2, capY: 0.89 };
  const y = H * (tall ? 0.27 : 0.25);
  return { win: { x: m, y, w: W - 2 * m, h: H * (tall ? 0.52 : 0.58) }, title: { x: m, y: H * 0.06, w: W - 2 * m, h: y - H * 0.09 }, capX: 0.5, capY: tall ? 0.86 : 0.92 };
}

export interface StageRects { /** Where the speaker stands (cut-out stages reach the bottom edge). */ win: Rect; title: Rect; /** The drawing. */ art: Rect; capX: number; capY: number }
export function stageRects(kind: StageLayout, W: number, H: number): StageRects {
  const m = margin(W, H), wide = W > H, tall = H / W > 1.5, full = { x: 0, y: 0, w: W, h: H }, capY = wide ? 0.86 : tall ? 0.785 : 0.86;
  const top = { x: m, y: H * 0.055, w: W - 2 * m, h: H * 0.13 };
  if (kind === 'glass') {
    const panel = wide ? { x: W * 0.05, y: H * 0.5, w: W * 0.42, h: H * 0.26 } : { x: m * 0.8, y: H * (tall ? 0.585 : 0.57), w: W - m * 1.6, h: H * (tall ? 0.145 : 0.19) };
    return { win: full, title: panel, art: panel, capX: 0.5, capY: wide ? 0.88 : capY };
  }
  if (kind === 'takeover') return { win: full, title: top, art: wide ? { x: W * 0.2, y: H * 0.22, w: W * 0.6, h: H * 0.8 } : { x: W * 0.035, y: H * 0.22, w: W * 0.93, h: H * 0.8 }, capX: 0.5, capY };
  if (kind === 'select') { const art = wide ? { x: m, y: m, w: W * 0.38, h: W * 0.38 * 0.6 } : { x: m, y: H * 0.07, w: W - 2 * m, h: H * (tall ? 0.205 : 0.25) }; return { win: full, title: art, art, capX: 0.5, capY }; }
  if (wide) {
    const win = { x: W * 0.5, y: 0, w: W * 0.5, h: H }, alone = kind === 'spotlight' || kind === 'orbit' || kind === 'halo';
    return { win, title: alone ? { x: m, y: H * 0.26, w: W * 0.42, h: H * 0.4 } : { x: m, y: H * 0.09, w: W * 0.42, h: H * 0.26 }, art: alone ? win : { x: m, y: H * 0.42, w: W * 0.42, h: H * 0.42 }, capX: 0.75, capY };
  }
  if (kind === 'spotlight') return { win: { x: 0, y: H * 0.16, w: W, h: H * 0.84 }, title: { x: m, y: H * (tall ? 0.64 : 0.62), w: W - 2 * m, h: H * (tall ? 0.11 : 0.15) }, art: full, capX: 0.5, capY: tall ? 0.81 : 0.89 };
  if (kind === 'orbit' || kind === 'halo') { const win = { x: 0, y: H * 0.2, w: W, h: H * 0.8 }; return { win, title: top, art: win, capX: 0.5, capY }; }
  return { win: { x: 0, y: H * 0.42, w: W, h: H * 0.58 }, title: { ...top, h: H * 0.115 }, art: { x: m, y: H * 0.185, w: W - 2 * m, h: H * 0.225 }, capX: 0.5, capY };
}

/** Seconds into a shot when its library clip takes the window over from the speaker (or from the drawing). */
export const CLIP_IN = 0.7;
/** The layouts whose library clip plays in a window of theirs instead of full frame. */
export const CLIP_WINS: readonly string[] = ['phone', 'site', 'laptop', 'markup', 'film', 'triptych', 'takeover', 'select'];
const ease = (p: number) => { const q = Math.min(1, Math.max(0, p)); return q * q * (3 - 2 * q); };
/** Where a layout's clip plays, lt seconds into its shot: windows with their corner radius (the triptych keeps its middle for the speaker). t, the video's clock, moves the filmstrip. */
export function clipWindows(kind: string, W: number, H: number, lt: number, t: number): (Rect & { r: number })[] {
  const k = Math.min(W, H) / 1080;
  if (kind === 'takeover' || kind === 'select') { const a = stageRects(kind, W, H).art; return [{ ...a, y: a.y + (kind === 'takeover' ? (H - a.y) * (1 - ease((lt - 0.35) / 0.6)) : 0), r: (kind === 'takeover' ? 44 : 6) * k }]; }
  if (kind === 'paper') return [{ ...(W > H ? { x: 0.05 * W, y: 0.2 * H, w: 0.43 * W, h: 0.5 * H } : { x: 0.075 * W, y: 0.07 * H, w: 0.85 * W, h: 0.3 * H }), r: 4 * k }]; // a recipe's clip, above him (skins.ts)
  const win = pageRects(kind as PageLayout, W, H).win;
  if (kind === 'film') { const step = win.w + 26 * k, off = (t * 90 * k) % step; return [-2, -1, 0, 1, 2].map((i) => ({ ...win, x: win.x + i * step + off, r: 14 * k })).filter((r) => r.x < W && r.x + r.w > 0); }
  if (kind === 'triptych') { const wide = W > H, dx = win.w + 0.02 * W, dy = win.h + 0.01 * H; return [-1, 1].map((i) => ({ ...win, x: win.x + (wide ? i * dx : 0), y: win.y + (wide ? 0 : i * dy), r: 22 * k })); }
  if (kind === 'laptop') { const p = ease((lt - 1.5) / 0.75), z = (a: number, b: number) => a + (b - a) * p; return [{ x: z(win.x, 0), y: z(win.y, 0), w: z(win.w, W), h: z(win.h, H), r: 10 * k * (1 - p) }]; }
  if (kind === 'site') { const bar = 74 * k; return [{ x: win.x, y: win.y + bar, w: win.w, h: win.h - bar, r: 0 }]; }
  return [{ ...win, r: (kind === 'phone' ? 46 : 38) * k }];
}
