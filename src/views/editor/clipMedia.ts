// What the Main Video track shows of the original clip: a filmstrip of small frames and the voice waveform (CapCut style).
// Both are read from the source file in the browser; nothing is uploaded.
import { useEffect, useState } from 'react';
import { cachedPeaks } from '../../lib/waveform';

export interface Strip { frames: string[]; step: number; aspect: number }
export const WAVE_RATE = 20; // peaks per source second

/** One small JPEG frame every `step` source seconds (about 120 over the clip), filled in as they are read. */
export function useFilmstrip(url: string | undefined, h = 44): Strip | null {
  const [strip, setStrip] = useState<Strip | null>(null);
  useEffect(() => {
    if (!url) return;
    let dead = false;
    const v = document.createElement('video');
    v.muted = true; v.preload = 'auto'; v.src = url;
    const run = async () => {
      await new Promise<void>((ok, bad) => { v.onloadeddata = () => ok(); v.onerror = () => bad(new Error('no video')); });
      const aspect = v.videoWidth / Math.max(1, v.videoHeight) || 16 / 9, step = Math.max(0.5, v.duration / 120);
      const c = document.createElement('canvas'); c.height = h * 2; c.width = Math.round(c.height * aspect);
      const g = c.getContext('2d')!, frames: string[] = [];
      for (let t = 0; t < v.duration && !dead; t += step) {
        await new Promise<void>((ok) => { v.onseeked = () => ok(); v.currentTime = Math.min(v.duration - 0.05, t + step / 2); });
        g.drawImage(v, 0, 0, c.width, c.height);
        frames.push(c.toDataURL('image/jpeg', 0.6));
        if (frames.length % 10 === 1) setStrip({ frames: [...frames], step, aspect });
      }
      if (!dead) setStrip({ frames, step, aspect });
    };
    run().catch(() => { /* no frames: the track keeps its plain look */ });
    return () => { dead = true; v.removeAttribute('src'); v.load(); };
  }, [url, h]);
  return strip;
}

/** Voice loudness, WAVE_RATE values per source second, 0..1 scaled to the loudest moment. Cached per project. */
export function useVoiceWave(url: string | undefined, key: string, srcDur: number): Float32Array | null {
  const [wave, setWave] = useState<Float32Array | null>(null);
  useEffect(() => {
    if (!url || !(srcDur > 0)) return;
    let dead = false;
    // shortcut: decodes the whole file in memory; move to a streamed / worker decode if long clips crash the tab
    cachedPeaks('voice:' + key, async () => new OfflineAudioContext(1, 1, 44100).decodeAudioData(await (await fetch(url)).arrayBuffer()), Math.ceil(srcDur * WAVE_RATE))
      .then((p) => { if (dead) return; const m = Math.max(0.01, ...p); setWave(p.map((x) => x / m)); })
      .catch(() => { /* no audio track or too big to decode: no waveform */ });
    return () => { dead = true; };
  }, [url, key, srcDur]);
  return wave;
}
