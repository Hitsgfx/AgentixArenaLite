// Drive clip references: the temporary export cache, export frames decoded from it, and the preview pool.
// Everything stays in memory: nothing goes to IndexedDB or disk. drive.ts is loaded lazily (it needs the browser).
import { Input, BlobSource, ALL_FORMATS, CanvasSink } from 'mediabunny';
import { itemsAt, localT } from './overlay.ts';
import { DRIVE_COPY, type DriveState } from './drivecore.ts';
import type { Timeline, Item } from './tracks.ts';
import type { FrameSrc } from './render.ts';

type Asset = NonNullable<Item['asset']>;
type Get = (id: string, signal?: AbortSignal) => Promise<Blob>;

const driveGet: Get = async (id, signal) => (await import('./drive.ts')).fetchAsset(id, { signal, cache: false });
const cache = new Map<string, Blob>();

/** Downloads the full Drive files for an export into memory (once per id). A cancel ends as Error('cancelled'). */
export async function fetchForExport(ids: string[], signal?: AbortSignal, get: Get = driveGet): Promise<Map<string, Blob>> {
  cache.clear();
  try {
    for (const id of new Set(ids)) {
      if (signal?.aborted) throw new Error('cancelled');
      cache.set(id, await get(id, signal));
    }
  } catch (e) {
    cache.clear();
    if (signal?.aborted || (e as Error)?.name === 'AbortError' || (e as Error)?.message === 'cancelled') throw new Error('cancelled');
    const st = (e as { state?: DriveState }).state;
    throw new Error(`Couldn't download the Drive B-roll for this export. ${(st && DRIVE_COPY[st]) || 'Try again.'}`);
  }
  return cache;
}

export function clearExportCache(): void { cache.clear(); }

/** Drive assets of hand-made items on live tracks, once each: what an export has to download. */
export const driveIds = (tl: Timeline): string[] => [...new Set(tl.tracks.filter((t) => !t.hidden && !t.muted).flatMap((t) => t.items)
  .filter((i) => i.props.auto !== true && i.asset?.kind === 'drive').map((i) => i.asset!.id))];

/** The Drive file the preview plays: the preview rendition named in previewUrl, else the clip itself. */
export const previewId = (a: Asset): string =>
  (a.kind === 'drive' && a.previewUrl ? decodeURIComponent(/\/files\/([^/?]+)/.exec(a.previewUrl)?.[1] ?? '') : '') || a.id;

/** ExportOpts.audioBlob: a drive audio item's file from the export cache. */
export const driveAudio = async (it: Item): Promise<Blob | null> => (it.asset?.kind === 'drive' ? cache.get(it.asset.id) ?? null : null);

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
  return async (frameIdx, t) => {
    const out = new Map<string, FrameSrc>();
    for (const { item: it, start, end } of itemsAt(tl, t, ['broll', 'media'])) {
      if (it.asset?.kind !== 'drive') continue;
      const id = it.asset.id;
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

async function load(a: Asset, e: Slot) {
  try {
    const blob = await (await import('./drive.ts')).fetchAsset(previewId(a), { cache: false });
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
  const now = performance.now();
  for (const [id, x] of pool) if (id !== a.id && now - x.at > 300 && x.v && !x.v.paused) x.v.pause(); // off screen now
  let e = pool.get(a.id);
  if (!e || (e.fail && now - e.fail > 15_000)) {
    if (e) drop(a.id, e);
    e = { lt, at: now };
    pool.set(a.id, e);
    if (pool.size > POOL_MAX) { const [oid, old] = [...pool].sort((x, y) => x[1].at - y[1].at)[0]; drop(oid, old); }
    void load(a, e);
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
