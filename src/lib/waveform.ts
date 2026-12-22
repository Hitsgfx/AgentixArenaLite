// Waveform peaks for the music panel: pure peaks(), plus a per-asset cache in IndexedDB ('wf:'+key).
import { get as idbGet, set as idbSet } from 'idb-keyval';

/** max |x| per bucket, clamped to 0..1 (not normalised, so silence stays 0). */
export function peaks(mono: Float32Array, buckets: number): Float32Array {
  const out = new Float32Array(buckets), n = mono.length;
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    for (let i = Math.floor((b * n) / buckets), e = Math.floor(((b + 1) * n) / buckets); i < e; i++) m = Math.max(m, Math.abs(mono[i]));
    out[b] = Math.min(1, m);
  }
  return out;
}

/**
 * The stretches (seconds) where nobody speaks, 0.1 s and longer. Quiet is measured against the clip itself: its own room noise and its own
 * voice level, so a noisy room works too. A click of one or two hundredths of a second does not end a pause.
 */
export function quietRanges(mono: Float32Array, sr: number): [number, number][] {
  const h = Math.round(sr / 100), n = Math.floor(mono.length / h); if (!n) return [];
  const db = Array.from({ length: n }, (_, k) => { let q = 0; for (let i = k * h; i < (k + 1) * h; i++) q += mono[i] ** 2; return 10 * Math.log10(q / h + 1e-12); });
  const by = [...db].sort((a, b) => a - b), room = Math.max(-60, by[Math.floor(n * 0.05)]), loud = by[Math.floor(n * 0.95)], limit = Math.min(room + 0.3 * (loud - room), loud - 20);
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    if (db[k] >= limit) continue;
    let e = k; while (e < n && db[e] < limit) e++;
    const last = out.at(-1);
    if (last && k - last[1] <= 2) last[1] = e; else out.push([k, e]);
    k = e;
  }
  const end = mono.length / sr;
  return out.filter(([a, b]) => b - a >= 10).map(([a, b]) => [a / 100, b === n ? end : b / 100]);
}

type Store = { get: (k: string) => Promise<unknown>; set: (k: string, v: unknown) => Promise<void> };
const idb: Store = { get: idbGet, set: idbSet };

/** Peaks of the buffer get() makes, worked out once per key and kept in IndexedDB; a broken store just recomputes. */
export async function cachedPeaks(key: string, get: () => Promise<AudioBuffer>, buckets = 64, store: Store = idb): Promise<Float32Array> {
  const k = 'wf:' + key;
  let hit: unknown = null;
  try { hit = await store.get(k); } catch { /* no IndexedDB here */ }
  if (hit instanceof Float32Array && hit.length === buckets) return hit;
  const buf = await get();
  const out = new Float32Array(buckets);
  for (let c = 0; c < buf.numberOfChannels; c++) peaks(buf.getChannelData(c), buckets).forEach((v, i) => { out[i] = Math.max(out[i], v); });
  try { await store.set(k, out); } catch { /* quota or no IndexedDB */ }
  return out;
}
