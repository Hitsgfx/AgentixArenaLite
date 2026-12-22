import { useEffect, useRef, useState, type RefObject } from 'react';
import { visibleRange } from '../../lib/vgrid';

export const ROW_H = 200, GAP = 12, MIN_W = 200;

/** Scroll box + window of visible cells for the library's virtual grid. `dep` re-attaches the observer when the box mounts. */
export function useGrid(n: number, dep: unknown): { box: RefObject<HTMLDivElement | null>; onScroll: (e: { currentTarget: HTMLDivElement }) => void; cols: number; r: ReturnType<typeof visibleRange> } {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, w: 900, h: 600 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const m = () => setView((v) => ({ ...v, w: el.clientWidth, h: el.clientHeight }));
    m();
    const ro = new ResizeObserver(m); ro.observe(el);
    return () => ro.disconnect();
  }, [dep]);
  const cols = Math.max(1, Math.floor((view.w + GAP) / (MIN_W + GAP)));
  return { box, // read now: React may run the updater after the event, when currentTarget is null (a fast scroll blanked the page)
    onScroll: (e) => { const top = e.currentTarget.scrollTop; setView((v) => ({ ...v, top })); }, cols, r: visibleRange(view.top, view.h, ROW_H, cols, n) };
}
