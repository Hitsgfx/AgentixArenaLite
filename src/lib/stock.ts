// Stock video search: provider JSON -> one shape. Pure, no runtime imports.
export interface StockItem { src: 'pexels' | 'pixabay'; id: string; thumb: string; dur: number; w: number; h: number; file: string; page: string; author: string }
export const STOCK_HOSTS = ['videos.pexels.com', 'cdn.pixabay.com', 'player.vimeo.com'];

const rec = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {});
const num = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0);
const str = (x: unknown) => (typeof x === 'string' ? x : '');

export function stockUrlAllowed(u: string): boolean {
  try { const x = new URL(u); return x.protocol === 'https:' && STOCK_HOSTS.includes(x.hostname); } catch { return false; }
}

export function normPexels(json: unknown): StockItem[] {
  const vs = rec(json).videos;
  if (!Array.isArray(vs)) return [];
  const out: StockItem[] = [];
  for (const v of vs) {
    const r = rec(v);
    const files = (Array.isArray(r.video_files) ? r.video_files : []).map(rec).filter((f) => str(f.link) && num(f.height) > 0);
    const short = (f: Record<string, unknown>) => Math.min(num(f.width), num(f.height));
    const big = files.filter((f) => short(f) >= 720).sort((a, b) => short(a) - short(b))[0];
    const f = big ?? files.sort((a, b) => num(b.height) - num(a.height))[0];
    if (!f || r.id == null) continue;
    out.push({ src: 'pexels', id: String(r.id), thumb: str(r.image), dur: num(r.duration), w: num(r.width), h: num(r.height), file: str(f.link), page: str(r.url), author: str(rec(r.user).name) });
  }
  return out;
}

export function normPixabay(json: unknown): StockItem[] {
  const hs = rec(json).hits;
  if (!Array.isArray(hs)) return [];
  const out: StockItem[] = [];
  for (const h of hs) {
    const r = rec(h), vs = rec(r.videos);
    const f = rec(vs.medium).url ? rec(vs.medium) : rec(vs.small);
    if (!str(f.url) || r.id == null) continue;
    out.push({ src: 'pixabay', id: String(r.id), thumb: str(f.thumbnail) || (r.picture_id ? `https://i.vimeocdn.com/video/${str(r.picture_id)}_640x360.jpg` : ''), dur: num(r.duration), w: num(f.width), h: num(f.height), file: str(f.url), page: str(r.pageURL), author: str(r.user) });
  }
  return out;
}

export function interleave(a: StockItem[], b: StockItem[]): StockItem[] {
  const out: StockItem[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) { if (i < a.length) out.push(a[i]); if (i < b.length) out.push(b[i]); }
  return out;
}

export type Orientation = 'portrait' | 'landscape' | '';
/** Validates the request: q is 1-100 chars, orientation falls back to any. */
export function parseStockQuery(q: string | null, orientation: string | null): { q: string; orientation: Orientation } | null {
  const t = (q ?? '').trim();
  if (!t || t.length > 100) return null;
  return { q: t, orientation: orientation === 'portrait' || orientation === 'landscape' ? orientation : '' };
}

/** Pixabay has no orientation filter, so shape is checked here for both sources. */
export const byOrientation = (l: StockItem[], o: Orientation): StockItem[] =>
  o === 'portrait' ? l.filter((x) => x.h > x.w) : o === 'landscape' ? l.filter((x) => x.w >= x.h) : l;

/** Cache for 24 hours (Pixabay's API terms require it) only when every keyed provider answered; a failure must not stick.
 *  Private: the CDN must not answer for signed-out visitors. */
export const cacheHeader = (ok: boolean[]): string => (ok.length > 0 && ok.every(Boolean) ? 'private, max-age=86400' : 'no-store');
