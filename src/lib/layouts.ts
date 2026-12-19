// Card layouts (Floating card, Gallery cards, Stacked cards): pure geometry, shared by render.ts and the tests.
// Aspects follow geo()/xgeo(): wide = W > H, tall = H/W > 1.5, the rest (4:5, 1:1) use the same rules.
// 16:9 lays gallery and stacked out side by side: cards on the left, the speaker on the right (captions sit under it).

export type CardLayout = 'float' | 'gallery' | 'stacked';
export const CARD_LAYOUTS: readonly CardLayout[] = ['float', 'gallery', 'stacked'];
type Rect = { x: number; y: number; w: number; h: number };

/** True when a shot draws its B-roll clip: the B-roll layout, or a card layout with a clip attached. */
export const showsBroll = (s: { layout: string; broll?: unknown }) => s.layout === 'broll' || (!!s.broll && (CARD_LAYOUTS as readonly string[]).includes(s.layout));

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
export type PageLayout = 'page' | 'phone' | 'compare';
export const PAGE_LAYOUTS: readonly PageLayout[] = ['page', 'phone', 'compare'];
/** The layouts of the Pinterest study, drawn on a design page with the style's page effects. */
export const STUDY_LAYOUTS: readonly string[] = ['poster', ...PAGE_LAYOUTS];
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
  if (wide) return { win: { x: W * 0.45, y: H * 0.12, w: W * 0.55 - m, h: H * 0.68 }, title: { x: m, y: H * 0.24, w: W * 0.36, h: H * 0.44 }, capX: 0.45 + (0.55 - m / W) / 2, capY: 0.89 };
  const y = H * (tall ? 0.27 : 0.25);
  return { win: { x: m, y, w: W - 2 * m, h: H * (tall ? 0.52 : 0.58) }, title: { x: m, y: H * 0.06, w: W - 2 * m, h: y - H * 0.09 }, capX: 0.5, capY: tall ? 0.86 : 0.92 };
}
