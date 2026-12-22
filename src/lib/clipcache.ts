// Drive clip references: the temporary export cache, export frames decoded from it, and the preview pool.
// Everything stays in memory: nothing goes to IndexedDB or disk. drive.ts is loaded lazily (it needs the browser).
import { Input, BlobSource, ALL_FORMATS, CanvasSink } from 'mediabunny';
import { itemsAt, itemSpan, localT } from './overlay.ts';
import { DRIVE_COPY, type DriveState } from './drivecore.ts';
import type { Timeline, Item } from './tracks.ts';
import type { FrameSrc } from './render.ts';

type Asset = NonNullable<Item['asset']>;
type Get = (id: string, signal?: AbortSignal, onProgress?: (p: number) => void) => Promise<Blob>;
type Size = (id: string) => Promise<number | null>;

const driveGet: Get = async (id, signal, onProgress) => (await import('./drive.ts')).fetchAsset(id, { signal, onProgress, cache: false });
const driveSize: Size = async (id) => (await import('./drive.ts')).fileSize(id).catch(() => null);
const cache = new Map<string, Blob>();

/** R31: the most Drive B-roll one browser export holds in memory. */
export const EXPORT_LIMIT = 1.5e9;
/** R31: the refusal when the clips' total size (unknown sizes count 0) is over the limit, else null. */
export function overLimit(sizes: (number | null | undefined)[], limit = EXPORT_LIMIT): string | null {
  const total = sizes.reduce<number>((a, b) => a + (b ?? 0), 0);
  return total > limit ? `These B-roll clips add up to ${(total / 1e9).toFixed(1)} GB, too much to export in the browser at once. Remove some clips or use shorter ones.` : null;
}

/**
 * Downloads the full Drive files for an export into memory (once per id). A cancel ends as Error('cancelled').
 * R31: refuses before any download when the known sizes (o.sizes, else Drive's metadata) pass EXPORT_LIMIT, and
 * again mid-way when the bytes actually downloaded do (sizes Drive didn't report). onProgress: 0..1 over the files.
 */
export async function fetchForExport(ids: string[], signal?: AbortSignal, o: { sizes?: Record<string, number | null | undefined>; onProgress?: (p: number) => void; get?: Get; size?: Size } = {}): Promise<Map<string, Blob>> {
  const get = o.get ?? driveGet, size = o.size ?? driveSize;
  const list = [...new Set(ids)];
  cache.clear();
  try {
    const known = await Promise.all(list.map(async (id) => o.sizes?.[id] ?? (await size(id))));
    const pre = overLimit(known);
    if (pre) throw Object.assign(new Error(pre), { limit: true });
    const got: number[] = [];
    for (const [i, id] of list.entries()) {
      if (signal?.aborted) throw new Error('cancelled');
      const b = await get(id, signal, (p) => o.onProgress?.((i + p) / list.length));
      cache.set(id, b);
      got.push(b.size);
      const run = overLimit(got);
      if (run) throw Object.assign(new Error(run), { limit: true });
    }
    o.onProgress?.(1);
  } catch (e) {
    cache.clear();
    if (signal?.aborted || (e as Error)?.name === 'AbortError' || (e as Error)?.message === 'cancelled') throw new Error('cancelled');
    if ((e as { limit?: boolean }).limit) throw e;
    const st = (e as { state?: DriveState }).state;
    throw new Error(`Couldn't download the Drive B-roll for this export. ${(st && DRIVE_COPY[st]) || 'Try again.'}`);
  }
  return cache;
}

export function clearExportCache(): void { cache.clear(); }

/** Drive assets of hand-made items on live tracks, once each: what an export has to download. */
export const driveIds = (tl: Timeline): string[] => [...new Set(tl.tracks.filter((t) => !t.hidden && !t.muted).flatMap((t) => t.items)
  .filter((i) => i.props.auto !== true && i.asset?.kind === 'drive').map((i) => i.asset!.id))];

/** Sizes stored on the items at placement (row.size), for the R31 check. */
export const driveSizes = (tl: Timeline): Record<string, number | undefined> => Object.fromEntries(tl.tracks.flatMap((t) => t.items)
  .filter((i) => i.asset?.kind === 'drive' && typeof i.props.size === 'number').map((i) => [i.asset!.id, i.props.size as number]));

/** The preview rendition named in previewUrl; null = no preview (never the original: it can be huge). */
export const previewId = (a: Asset): string | null =>
  (a.kind === 'drive' && a.previewUrl ? decodeURIComponent(/\/files\/([^/?]+)/.exec(a.previewUrl)?.[1] ?? '') : '') || null;

/**
 * R31: the export frame after which each cached drive file is no longer needed (its last item's last frame, frames i/fps < end).
 * Files only audio items use get -1: the bed is mixed before the first frame.
 */
export function lastUse(tl: Timeline, fps = 30): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of tl.tracks) {
    if (t.hidden || t.muted) continue;
    for (const it of t.items) {
      if (it.props.auto === true || it.asset?.kind !== 'drive') continue;
      const r = t.kind === 'broll' || t.kind === 'media' ? itemSpan(tl, it) : null;
      const last = r ? Math.ceil(r.end * fps - 1e-6) - 1 : -1;
      out.set(it.asset.id, Math.max(out.get(it.asset.id) ?? -1, last));
    }
  }
  return out;
}

/** ExportOpts.audioBlob: a drive audio item's file from the export cache. */
export const driveAudio = async (it: Item): Promise<Blob | null> => (it.asset?.kind === 'drive' ? cache.get(it.asset.id) ?? null : null);

/**
 * The ExportOpts for one export's Drive clip references, with its progress: {onProgress} alone when the timeline has none.
 * R31: with Drive clips, onProgress gets 0–30 % for the downloads (1.5 GB check in fetchForExport), then 30–100 % rendering.
 * cleanup empties the shared cache, so only one export may run at a time (the render queue runs one job at a time).
 */
export function driveExport(tl: Timeline | undefined, onProgress: (p: number) => void, o: { get?: Get; size?: Size } = {}) {
  const ids = tl ? driveIds(tl) : [];
  if (!tl || !ids.length) return { onProgress };
  const DL = 0.3;
  return {
    onProgress: (p: number) => onProgress(DL + p * (1 - DL)),
    prepare: async (s?: AbortSignal) => { await fetchForExport(ids, s, { sizes: driveSizes(tl), onProgress: (p) => onProgress(p * DL), ...o }); },
    cleanup: clearExportCache, overlayFrames: driveFrames(tl), audioBlob: driveAudio,
  };
}

type Src = { img: ImageBitmap } | { sink: CanvasSink; w: number; h: number; dur: number } | null;
async function open(b?: Blob): Promise<Src> {
  if (!b) return null;
  try {
    if (b.type.startsWith('image/')) return { img: await createImageBitmap(b) };
    const input = new Input({ source: new BlobSource(b), formats: ALL_FORMATS });
    const v = await input.getPrimaryVideoTrack();
    if (!v) return null;
    const k = Math.min(1, 1920 / Math.max(v.displayWidth, v.displayHeight));
    const w = Math.round((v.displayWidth * k) / 2) * 2, h = Math.round((v.displayHeight * k) / 2) * 2;
    return { sink: new CanvasSink(v, { width: w, height: h, fit: 'fill', poolSize: 2 }), w, h, dur: await input.computeDuration() };
  } catch { return null; } // a clip this browser can't decode draws nothing, as with local B-roll
}

/**
 * ExportOpts.overlayFrames for one export: drive broll/media frames decoded from the export cache, keyed
 * `${asset.id}@${localT}` like brollExporter.items, with one sequential decoder per item over exactly the frames it shows.
 */
export function driveFrames(tl: Timeline, fps = 30): (frameIdx: number, t: number) => Promise<Map<string, FrameSrc>> {
  const srcs = new Map<string, Promise<Src>>();
  const gens = new Map<string, AsyncGenerator<unknown>>();
  const last = lastUse(tl, fps);
  return async (frameIdx, t) => {
    // R31: a file past its last frame leaves memory (the cache, its decoder and its items' frame queues)
    for (const [id, f] of last) {
      if (f >= frameIdx) continue;
      cache.delete(id);
      void srcs.get(id)?.then((s) => { if (s && 'img' in s) s.img.close(); });
      srcs.delete(id);
      for (const tr of tl.tracks) for (const it of tr.items) if (it.asset?.kind === 'drive' && it.asset.id === id) { void gens.get(it.id)?.return(undefined); gens.delete(it.id); }
      last.delete(id);
    }
    const out = new Map<string, FrameSrc>();
    for (const { item: it, start, end } of itemsAt(tl, t, ['broll', 'media'])) {
      if (it.asset?.kind !== 'drive') continue;
      const id = it.asset.id;
      if (!last.has(id)) continue; // released
      if (!srcs.has(id)) srcs.set(id, open(cache.get(id)));
      const s = await srcs.get(id)!;
      if (!s) continue;
      const key = `${id}@${localT(it, t, start)}`;
      if ('img' in s) { out.set(key, { img: s.img, w: s.img.width, h: s.img.height }); continue; }
      let gen = gens.get(it.id);
      if (!gen) {
        const times: number[] = [];
        for (let i = frameIdx; i / fps < end; i++) times.push(Math.min(Math.max(0, localT(it, i / fps, start)), Math.max(0, s.dur - 0.05)));
        gen = s.sink.canvasesAtTimestamps(times) as unknown as AsyncGenerator<unknown>;
        gens.set(it.id, gen);
      }
      const wc = (await gen.next()).value as { canvas: CanvasImageSource } | null | undefined;
      if (wc) out.set(key, { img: wc.canvas, w: s.w, h: s.h });
    }
    return out;
  };
}

// ---------- preview ----------
type Slot = { v?: HTMLVideoElement; url?: string; fail?: number; lt: number; at: number };
const pool = new Map<string, Slot>();
const POOL_MAX = 12;

/** A clip from a folder link is its own preview; a bigger original is left out of the preview (the export still has it). */
const PREVIEW_MAX = 80e6;

async function load(id: string, a: Asset, e: Slot) {
  try {
    if (id === a.id && ((await driveSize(id)) ?? 0) > PREVIEW_MAX) return;
    const blob = await (await import('./drive.ts')).fetchAsset(id, { cache: false });
    if (pool.get(a.id) !== e) return;
    e.url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.src = e.url; v.muted = true; v.playsInline = true; v.preload = 'auto';
    e.v = v;
  } catch { e.fail = performance.now(); } // no token or no network: draw nothing, retry later
}

function drop(id: string, e: Slot) {
  e.v?.pause(); e.v?.removeAttribute('src');
  if (e.url) URL.revokeObjectURL(e.url);
  pool.delete(id);
}

/**
 * registerFrameSource('drive', …): the current frame of a muted <video> playing the item's preview rendition.
 * shortcut: the source gets no play/pause flag, so a clip plays while its local time moves forward and holds (seeking) otherwise; upgrade if base passes `playing`.
 * Like BrollPreview: one element per clip, so one clip shown twice at the same moment seeks between both.
 */
export function drivePreviewFrame(a: Asset, lt: number): FrameSrc | null {
  const pid = previewId(a);
  if (!pid) return null; // R31: no preview rendition, nothing drawn
  const now = performance.now();
  for (const [id, x] of pool) if (id !== a.id && now - x.at > 300 && x.v && !x.v.paused) x.v.pause(); // off screen now
  let e = pool.get(a.id);
  if (!e || (e.fail && now - e.fail > 15_000)) {
    if (e) drop(a.id, e);
    e = { lt, at: now };
    pool.set(a.id, e);
    if (pool.size > POOL_MAX) { const [oid, old] = [...pool].sort((x, y) => x[1].at - y[1].at)[0]; drop(oid, old); }
    void load(pid, a, e);
  }
  const moving = lt > e.lt && lt - e.lt < 0.25 && now - e.at < 250;
  e.lt = lt; e.at = now;
  const v = e.v;
  if (!v) return null;
  const target = Number.isFinite(v.duration) ? Math.min(lt, Math.max(0, v.duration - 0.05)) : lt;
  if (moving) {
    if (v.paused) { v.currentTime = target; v.play().catch(() => {}); }
    else if (Math.abs(v.currentTime - target) > 0.3) v.currentTime = target;
  } else {
    if (!v.paused) v.pause();
    if (Math.abs(v.currentTime - target) > 0.04 && !v.seeking) v.currentTime = target;
  }
  return v.readyState >= 2 && v.videoWidth ? { img: v, w: v.videoWidth, h: v.videoHeight } : null;
}

/** Empties the preview pool (videos paused, src cleared, blob URLs revoked): editor unmount or another project. */
export function clearPreviewPool(): void { for (const [id, e] of [...pool]) drop(id, e); }
