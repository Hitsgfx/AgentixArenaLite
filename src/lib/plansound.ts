// A scene plan's sounds: each starts at its first real hit, so it lands on the word and not after the file's lead-in silence.
import type { Plan, PlanSound } from './director';

/** The sound from its first hit (12 ms before it), at most len seconds, with a soft end. */
export function fromHit(buf: AudioBuffer, len?: number): AudioBuffer {
  const sr = buf.sampleRate, chans = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  let peak = 0; for (const d of chans) for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  let hit = 0; while (hit < buf.length && chans.every((d) => Math.abs(d[hit]) < peak * 0.12)) hit++;
  const a = Math.max(0, hit - Math.round(0.012 * sr)), n = Math.max(1, Math.min(buf.length - a, Math.round((len ?? 99) * sr)));
  const out = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: sr }), fade = Math.min(n, Math.round(0.07 * sr));
  chans.forEach((d, c) => { const o = out.getChannelData(c); for (let i = 0; i < n; i++) o[i] = d[a + i] * (n - i < fade ? (n - i) / fade : 1) * (peak ? 0.5 / peak : 1); });
  return out;
}

/** Seconds from the start to the loudest point. */
export function loudest(buf: AudioBuffer): number {
  const d = buf.getChannelData(0); let at = 0;
  for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > Math.abs(d[at])) at = i;
  return at / buf.sampleRate;
}

/** The plan's sounds that can play (a library file that could not be fetched is left out). */
export const playable = (p: Plan | undefined): PlanSound[] => (p?.sounds ?? []).filter((s) => s.fx || (s.file && p!.files?.[s.file]));
