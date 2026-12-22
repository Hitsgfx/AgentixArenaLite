// Integrated loudness in LUFS (ITU-R BS.1770-4: K-weighting, 400 ms blocks, two gates). Pure.
type Biquad = { b: [number, number, number]; a: [number, number] };

function kWeighting(sr: number): [Biquad, Biquad] {
  let K = Math.tan((Math.PI * 1681.974450955533) / sr), Q = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20), Vb = Vh ** 0.4996667741545416;
  let d = 1 + K / Q + K * K;
  const shelf: Biquad = { b: [(Vh + (Vb * K) / Q + K * K) / d, (2 * (K * K - Vh)) / d, (Vh - (Vb * K) / Q + K * K) / d], a: [(2 * (K * K - 1)) / d, (1 - K / Q + K * K) / d] };
  K = Math.tan((Math.PI * 38.13547087602444) / sr); Q = 0.5003270373238773; d = 1 + K / Q + K * K;
  return [shelf, { b: [1, -2, 1], a: [(2 * (K * K - 1)) / d, (1 - K / Q + K * K) / d] }];
}

/** -Infinity for silence. */
export function loudness(L: Float32Array, R: Float32Array, sr: number): number {
  const hop = Math.round(sr / 10), n = Math.floor(L.length / hop), power = new Float64Array(n); // sum of both channels per 100 ms
  for (const x of [L, R]) {
    const [p, q] = kWeighting(sr);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, z1 = 0, z2 = 0;
    for (let i = 0; i < n * hop; i++) {
      const y = p.b[0] * x[i] + p.b[1] * x1 + p.b[2] * x2 - p.a[0] * y1 - p.a[1] * y2;
      const z = q.b[0] * y + q.b[1] * y1 + q.b[2] * y2 - q.a[0] * z1 - q.a[1] * z2;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = y; z2 = z1; z1 = z;
      power[(i / hop) | 0] += (z * z) / hop;
    }
  }
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= n; i++) blocks.push((power[i] + power[i + 1] + power[i + 2] + power[i + 3]) / 4);
  if (!blocks.length && n) blocks.push(power.reduce((a, b) => a + b, 0) / n); // shorter than one block
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p), mean = (b: number[]) => b.reduce((a, c) => a + c, 0) / Math.max(1, b.length);
  const loud = blocks.filter((p) => lufs(p) > -70);
  const gate = lufs(mean(loud)) - 10;
  return lufs(mean(loud.filter((p) => lufs(p) > gate)));
}
