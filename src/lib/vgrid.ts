// Windowing maths for the library grid. Pure, no runtime imports.
/** Item indices [from, to) to render, plus spacer heights for the rows left out. */
export function visibleRange(scrollTop: number, viewH: number, rowH: number, cols: number, n: number, overscan = 2): { from: number; to: number; padTop: number; padBottom: number } {
  const rows = Math.ceil(n / cols);
  const r0 = Math.min(rows, Math.max(0, Math.floor(scrollTop / rowH) - overscan));
  const r1 = Math.min(rows, Math.ceil((scrollTop + viewH) / rowH) + overscan);
  return { from: Math.min(n, r0 * cols), to: Math.min(n, r1 * cols), padTop: r0 * rowH, padBottom: (rows - r1) * rowH };
}
