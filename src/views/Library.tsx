import { useEffect, useRef, useState } from 'react';
import { FONT_LOADS, packById, type CaptionStyleId, type LayoutKind } from '../lib/packs';
import { playDemoSpeakers, renderDemo } from '../lib/render';
import { withPalette, type Palette } from '../lib/basebg';
import { withFonts } from '../lib/theme';
import type { FxId } from '../lib/fx';
import type { MotifId } from '../lib/looks';
import DeviceNote from '../components/DeviceNote';
import { MorphGroup } from '../components/Morph';
import DriveTab from './library/DriveTab';
import StockTab from './library/StockTab';
import MyThemes from './library/MyThemes';
import { LIB_TABS, type LibRow, type LibTab } from '../lib/libindex';
import { loadIndex, cachedIndex, type DriveState } from '../lib/drive';
import type { LibRowLike } from '../lib/libuse';
import type { Template } from '../lib/templates';
import Gallery from './start/Gallery';

type Demo = { el: HTMLCanvasElement; packId: string; cap?: CaptionStyleId; layout?: LayoutKind; palette?: Palette; fonts?: { display?: string; caption?: string }; fx?: FxId[]; motif?: MotifId; /** Which speaker (outfit) it shows. */ who?: number };

const demoPackOf = (d: Demo) => { const p = withFonts(withPalette(packById(d.packId), d.palette), d.fonts); return d.motif ? { ...p, motif: d.motif } : p; };

/** Animates only the canvases on screen, at ~24 fps, to keep the page light. */
export function useDemoLoop() {
  const demos = useRef(new Map<string, Demo>());
  const visible = useRef(new Set<string>());
  const io = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))).catch(() => {});
    io.current = new IntersectionObserver((es) => es.forEach((e) => { const k = (e.target as HTMLElement).dataset.k!; if (e.isIntersecting) visible.current.add(k); else visible.current.delete(k); }));
    demos.current.forEach((d) => io.current!.observe(d.el));
    playDemoSpeakers(true);
    let raf = 0, last = 0;
    const t0 = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 40) return;
      last = now;
      const t = (now - t0) / 1000;
      let i = 0;
      demos.current.forEach((d, k) => {
        i++;
        if (!visible.current.has(k)) return;
        renderDemo(d.el.getContext('2d')!, d.el.width, d.el.height, demoPackOf(d), t + i * 0.37, d.cap, false, d.layout, d.fx, d.who);
      });
    };
    raf = requestAnimationFrame(loop);
    return () => { playDemoSpeakers(false); cancelAnimationFrame(raf); io.current?.disconnect(); };
  }, []);
  return (k: string, d: Omit<Demo, 'el'>) => (el: HTMLCanvasElement | null) => {
    if (!el) { demos.current.delete(k); return; }
    el.dataset.k = k;
    demos.current.set(k, { el, ...d });
    io.current?.observe(el);
  };
}

interface Props { onUseTemplate: (t: Template) => void; toast: (m: string) => void; stage: string; exporting: boolean; pick?: { shot: string } | null; onUseAsset: (row: LibRowLike, blob: Blob, shot?: string) => void }

export default function Library({ onUseTemplate, toast, stage, exporting, pick, onUseAsset }: Props) {
  const [tab, setTab] = useState<'looks' | 'mine' | 'stock' | LibTab>(pick ? 'broll' : 'looks');
  const [idx, setIdx] = useState<{ state: DriveState; rows: LibRow[]; loading: boolean }>({ state: 'disconnected', rows: [], loading: true });
  useEffect(() => { let dead = false; cachedIndex().then((c) => { if (c && !dead) setIdx((x) => (x.loading ? { state: 'ok', rows: c, loading: true } : x)); }); loadIndex().then((r) => { if (!dead) setIdx({ ...r, loading: false }); }).catch(() => { if (!dead) setIdx({ state: 'error', rows: [], loading: false }); }); return () => { dead = true; }; }, []);

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="h1">Library</h1>
        <DeviceNote />
      </div>
      <p className="lede">Every template, plus your own B-roll, music and effects.</p>
      <MorphGroup className="cats" role="tablist" aria-label="Library" style={{ marginBottom: 18 }} value={tab} onChange={(v) => setTab(v as typeof tab)}
        options={[{ id: 'looks', label: 'All templates' }, { id: 'mine', label: 'My themes' }, ...LIB_TABS.filter((t) => t.id === 'broll' || idx.rows.some((r) => r.tab === t.id)).map((t) => ({ id: t.id, label: t.name })), { id: 'stock', label: 'Stock' }]} />

      {tab === 'looks' ? (
        <>
          <p className="note">Click a template to start a video with it. Make default starts every new video with that look; with no default, Auto picks one that fits the script.</p>
          <Gallery library aspect="all" picked={null} onPick={(t) => t && onUseTemplate(t)} toast={toast} />
        </>
      )
      : tab === 'mine' ? <MyThemes onUseTemplate={onUseTemplate} toast={toast} />
      : tab === 'stock' ? <StockTab stage={stage} pick={pick} onUseAsset={onUseAsset} />
      : <DriveTab key={tab} tab={tab} {...idx} stage={stage} exporting={exporting} pick={pick} onUseAsset={onUseAsset} onLost={(state) => setIdx((x) => ({ ...x, state }))} onRows={(rows) => setIdx({ state: 'ok', rows, loading: false })} />}
    </div>
  );
}
