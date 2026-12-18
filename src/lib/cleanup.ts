// Audio cleanup: a light noise gate, run on the cut voice before export's normalise (ExportOpts.audioFilter).

/**
 * Turns the room down between phrases: below thresholdDb (peak envelope, all channels) for holdMs, the gain falls over releaseMs
 * to floorDb (never silence, R37) and opens again over attackMs.
 */
export function noiseGate(buf: AudioBuffer, o: { thresholdDb?: number; attackMs?: number; releaseMs?: number; holdMs?: number; floorDb?: number } = {}): AudioBuffer {
  const sr = buf.sampleRate, n = buf.length, chs = buf.numberOfChannels;
  const thr = 10 ** ((o.thresholdDb ?? -50) / 20);
  const att = 1 - Math.exp(-1 / (sr * (o.attackMs ?? 5) / 1000));
  const rel = 1 - Math.exp(-1 / (sr * (o.releaseMs ?? 120) / 1000));
  const floor = 10 ** ((o.floorDb ?? -25) / 20), holdN = Math.round(sr * (o.holdMs ?? 50) / 1000);
  const fall = Math.exp(-1 / (sr * 0.02)); // the envelope holds a sine's peak across its zero crossings (20 ms decay)
  const src = Array.from({ length: chs }, (_, c) => buf.getChannelData(c));
  const out = new AudioBuffer({ length: n, numberOfChannels: chs, sampleRate: sr });
  const dst = Array.from({ length: chs }, (_, c) => out.getChannelData(c));
  let env = 0, g = floor, hold = 0;
  for (let i = 0; i < n; i++) {
    let a = 0;
    for (let c = 0; c < chs; c++) a = Math.max(a, Math.abs(src[c][i]));
    env = a > env ? a : env * fall;
    hold = env > thr ? holdN : Math.max(0, hold - 1);
    const open = hold > 0 ? 1 : floor;
    g += (open - g) * (open > g ? att : rel);
    for (let c = 0; c < chs; c++) dst[c][i] = src[c][i] * g;
  }
  return out;
}
