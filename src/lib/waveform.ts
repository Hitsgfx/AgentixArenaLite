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
