import { useEffect, useRef, useState } from 'react';
import type { Edit } from '../lib/style';
import { outToSrc, usesCutout } from '../lib/style';
import type { Pack } from '../lib/packs';
import { renderFrame, type Face, type RenderOpts } from '../lib/render';
import { sharedKeyer } from '../lib/keyer';
import { resolveText, type Hit, type LayerId } from '../lib/text';
import { loadSegmenter } from '../lib/segment';
import { load3D } from '../lib/three3d';
import { BrollPreview, type BrollAsset } from '../lib/broll';
import { drawOverlays, itemsAt, type OverlayCtx } from '../lib/overlay';
import type { Timeline } from '../lib/tracks';
import { showsBroll } from '../lib/layouts';
import { audioCtx } from '../lib/sound';
import { LAYOUT_NAMES, LAYOUT_COLORS, timelineBlocks, shotAt, movedPast, blockLabel } from '../lib/timeline';

export { LAYOUT_NAMES, LAYOUT_COLORS };

type Look = Pick<RenderOpts, 'capStyle' | 'key' | 'bg' | 'photo' | 'text' | 'cutout' | 'motion' | 'textLayer' | 'fx' | 'fxText'>;
interface Props {
  url: string; edit: Edit; pack: Pack; W: number; H: number; face: Face; captions: boolean; look: Look;
  brolls: BrollAsset[]; timeline?: Timeline; sel: LayerId | null; onSelect: (l: LayerId | null) => void; onMove: (l: LayerId, x: number, y: number) => void;
  onTime?: (t: number) => void; seekRef?: React.MutableRefObject<((t: number) => void) | null>;
  /** Music + effects in output time; gain matches the export's voice normalization. */
  bed?: { buf: AudioBuffer; gain: number } | null;
  /** A click (not a drag) on the timeline opens that shot. */
  onShot?: (key: string) => void;
  /** The timeline editor is mounted below: hide the named shot strip (R33). */
  hideShotStrip?: boolean;
  /** Space plays only while the Editor tab is in front and no dialog is open (the hidden editor stays mounted). */
  active?: boolean;
  /** Final check is open over it: stop playing and drawing, so the two don't pull one clip to two places. */
  hold?: boolean;
}

const fmt = (t: number) => { const s = Math.round(t); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }; // rounds like the Export card

export default function Player({ url, edit, pack, W, H, face, captions, look, brolls, timeline, sel, onSelect, onMove, onTime, seekRef, bed, onShot, hideShotStrip, active = true, hold = false }: Props) {
  const cv = useRef<HTMLCanvasElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(0);
  const [hover, setHover] = useState(false);
  const st = useRef({ t: 0, seg: 0, playing: false, frame: 0 });
  const props = useRef({ edit, pack, W, H, face, captions, look, sel, timeline, hold });
  props.current = { edit, pack, W, H, face, captions, look, sel, timeline, hold };
  const hits = useRef<Hit[]>([]);
  const bp = useRef<BrollPreview | null>(null);
  const drag = useRef<{ id: LayerId; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const PS = 0.5;

  // ---- music + effects bed, played in output time next to the video's own audio
  const bedRef = useRef(bed);
  bedRef.current = bed;
  const au = useRef<{ src: AudioBufferSourceNode | null; g: GainNode | null; c0: number; t0: number }>({ src: null, g: null, c0: 0, t0: 0 });
  const stopBed = () => {
    const { src, g } = au.current;
    if (src && g) {
      const ac = audioCtx();
      g.gain.setTargetAtTime(0, ac.currentTime, 0.015);
      try { src.stop(ac.currentTime + 0.08); } catch { /* already stopped */ }
    }
    au.current = { src: null, g: null, c0: 0, t0: 0 };
  };
  const startBed = (tt: number) => {
    stopBed();
    const b = bedRef.current;
    if (!b || tt >= b.buf.duration - 0.05) return;
    const ac = audioCtx();
    if (ac.state !== 'running') ac.resume();
    const src = ac.createBufferSource();
    src.buffer = b.buf;
    const g = ac.createGain();
    const at = ac.currentTime + 0.03;
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(b.gain, at + 0.03);
    src.connect(g).connect(ac.destination);
    src.start(at, Math.max(0, tt));
    au.current = { src, g, c0: at, t0: Math.max(0, tt) };
  };
  useEffect(() => () => stopBed(), []); // eslint-disable-line react-hooks/exhaustive-deps
  // New mix (settings or edit changed) while playing: swap it in at the current time.
  useEffect(() => { if (st.current.playing) startBed(st.current.t); else stopBed(); }, [bed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { bp.current = new BrollPreview(); return () => bp.current?.dispose(); }, []);
  useEffect(() => { bp.current?.sync(brolls); }, [brolls]);
  useEffect(() => {
    if (look.cutout && !look.key && usesCutout(edit)) loadSegmenter();
    if (edit.shots.some((s) => s.layout === 'poster' || (s.layout === 'card' && s.card === 'object3d'))) load3D();
  }, [edit, look.cutout, look.key]);

  const draw = () => {
    const c = cv.current, v = vid.current;
    if (!c || !v) return;
    const p = props.current;
    const ctx = c.getContext('2d', { alpha: false })!;
    const ready = v.readyState >= 2 && v.videoWidth > 0;
    const cw = Math.round(p.W * PS), ch = Math.round(p.H * PS);
    const hs: Hit[] = [];
    const s = st.current;
    const si = p.edit.shots.findIndex((x) => s.t >= x.outS && s.t < x.outE);
    const sh = p.edit.shots[si];
    // hand-made timeline clips playing now keep playing too
    const live = p.timeline ? itemsAt(p.timeline, s.t, ['broll', 'media']).flatMap(({ item }) => (item.asset?.kind === 'local' ? [item.asset.id] : [])) : [];
    bp.current?.pauseExcept(sh && showsBroll(sh) ? sh.broll?.id ?? null : null, ...live);
    // drive assets go to the registered source inside drawOverlays
    const tl = p.timeline, oc: OverlayCtx = { frame: (a, lt) => (a.kind === 'local' ? bp.current?.frame(a.id, lt, s.playing) ?? null : null), pack: p.pack, text: p.look.text, capStyle: p.look.capStyle };
    renderFrame(ctx, cw, ch, ready ? { img: v, w: v.videoWidth, h: v.videoHeight } : null, p.edit, p.pack, {
      ...p.look, keyer: p.look.key ? sharedKeyer() : null, face: p.face, captions: p.captions, t: s.t, frameIdx: s.frame++,
      srcT: v.currentTime, hits: hs, sel: p.sel, broll: (id, lt) => bp.current?.frame(id, lt, s.playing) ?? null,
      ...(tl && { under: (c: CanvasRenderingContext2D) => drawOverlays(c, cw, ch, tl, s.t, oc, ['broll', 'media']) }),
    });
    if (tl) drawOverlays(ctx, cw, ch, tl, s.t, oc, ['text']);
    hits.current = hs;
  };

  const segAt = (tt: number) => { const sg = props.current.edit.segs; let i = sg.findIndex((g) => tt < g.outE); if (i < 0) i = sg.length - 1; return Math.max(0, i); };

  const seek = (tt: number) => {
    const v = vid.current; if (!v) return;
    tt = Math.max(0, Math.min(props.current.edit.duration - 0.01, tt));
    st.current.t = tt; st.current.seg = segAt(tt);
    setT(tt); onTime?.(tt);
    v.currentTime = outToSrc(props.current.edit.segs, tt);
    if (st.current.playing) startBed(tt);
  };
  if (seekRef) seekRef.current = seek;

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const v = vid.current; const s = st.current; const segs = props.current.edit.segs;
      if (v && s.playing && segs.length) {
        let g = segs[s.seg];
        if (v.currentTime >= g.srcE - 0.03) {
          if (s.seg + 1 < segs.length) { s.seg++; g = segs[s.seg]; v.currentTime = g.srcS; }
          else { s.playing = false; v.pause(); setPlaying(false); stopBed(); }
        }
        const nt = g.outS + Math.max(0, Math.min(g.srcE, v.currentTime) - g.srcS);
        if (!v.seeking) {
          s.t = Math.min(nt, props.current.edit.duration); setT(s.t); onTime?.(s.t);
          // keep the bed locked to the picture: re-sync if it drifts (segment jumps, slow seeks)
          const a = au.current;
          if (s.playing && bedRef.current && audioCtx().state === 'running') {
            const pos = a.src ? a.t0 + (audioCtx().currentTime - a.c0) : -1;
            if (!a.src || Math.abs(pos - s.t) > 0.2) startBed(s.t);
          }
        }
      }
      if (!props.current.hold) draw();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { st.current.seg = segAt(st.current.t); if (!st.current.playing) seek(Math.min(st.current.t, edit.duration - 0.01)); }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = async () => {
    const v = vid.current; if (!v) return;
    const s = st.current;
    if (s.playing) { s.playing = false; v.pause(); setPlaying(false); stopBed(); return; }
    if (s.t >= edit.duration - 0.05) seek(0);
    s.seg = segAt(s.t);
    v.currentTime = outToSrc(edit.segs, s.t);
    s.playing = true; setPlaying(true);
    if (bedRef.current) audioCtx().resume();
    try { await v.play(); startBed(s.t); } catch { s.playing = false; setPlaying(false); stopBed(); }
  };

  useEffect(() => { if (hold && st.current.playing) void toggle(); }, [hold]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (active && e.code === 'Space' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') { e.preventDefault(); toggle(); }
      if (e.code === 'Escape') onSelect(null);
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });

  const tAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * edit.duration;
  };
  const scrubTo = (e: React.PointerEvent<HTMLDivElement>) => seek(tAt(e));
  const downX = useRef(0);
  const moved = useRef(false);
  const tl = useRef<HTMLDivElement>(null);
  const [trackPx, setTrackPx] = useState(600);
  useEffect(() => {
    const el = tl.current; if (!el) return;
    const ro = new ResizeObserver(([en]) => setTrackPx(en.contentRect.width));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const blocks = timelineBlocks(edit.shots, edit.duration, trackPx);

  // Canvas coordinates of a pointer event.
  const at = (e: React.PointerEvent) => {
    const c = cv.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height, cw: c.width, ch: c.height };
  };
  const hitAt = (x: number, y: number) => [...hits.current].reverse().find((h) => x >= h.x - 10 && x <= h.x + h.w + 10 && y >= h.y - 10 && y <= h.y + h.h + 10);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = at(e);
    const h = hitAt(p.x, p.y);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!h) { drag.current = null; return; }
    const tp = resolveText(h.id, pack, W, H, look.capStyle, look.text);
    const oy = h.id === 'behind' && tp.y < 0 ? (h.y + h.h / 2) / p.ch : h.ay != null ? h.ay / p.ch : tp.y;
    const ox = h.ax != null ? h.ax / p.cw : tp.x;
    drag.current = { id: h.id, sx: p.x, sy: p.y, ox, oy, moved: false };
    onSelect(h.id);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = at(e);
    if (!drag.current) { setHover(!!hitAt(p.x, p.y)); return; }
    const d = drag.current;
    const dx = (p.x - d.sx) / p.cw, dy = (p.y - d.sy) / p.ch;
    if (!d.moved && Math.hypot(p.x - d.sx, p.y - d.sy) < 3) return;
    d.moved = true;
    const snap = (v: number, to: number) => (Math.abs(v - to) < 0.012 ? to : v);
    onMove(d.id, Math.min(0.98, Math.max(0.02, snap(d.ox + dx, 0.5))), Math.min(0.98, Math.max(0.02, d.oy + dy)));
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) { onSelect(null); toggle(); }
  };

  // with the timeline under it (hideShotStrip), both must fit on one screen
  const docked = hideShotStrip && window.innerWidth > 1100; // tl.css docks the player over the timeline above 1100 px
  const maxH = typeof window !== 'undefined' ? Math.max(220, Math.min(window.innerHeight - (docked ? 600 : 230), 760)) : 700;
  const dispH = W > H ? Math.min(maxH, 560 * H / W) : maxH;
  const dispW = dispH * W / H;

  return (
    <div className="stage">
      <div className="screen" style={{ width: dispW, height: dispH, cursor: hover ? 'move' : 'pointer' }} onPointerDown={down} onPointerMove={move} onPointerUp={up}>
        <canvas ref={cv} width={Math.round(W * PS)} height={Math.round(H * PS)} />
      </div>
      <video ref={vid} src={url} playsInline preload="auto" style={{ display: 'none' }} onLoadedData={() => seek(st.current.t)} onSeeked={draw} />
      <div className="tport">
        <button className="play" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? <svg width="16" height="16" viewBox="0 0 16 16"><rect x="3" y="2" width="4" height="12" rx="1" fill="currentColor" /><rect x="9" y="2" width="4" height="12" rx="1" fill="currentColor" /></svg>
            : <svg width="16" height="16" viewBox="0 0 16 16"><path d="M4 2.5v11l9.5-5.5z" fill="currentColor" /></svg>}
        </button>
        <div className={'scrub' + (hideShotStrip ? ' thin' : '')} ref={tl}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); downX.current = e.clientX; moved.current = false; scrubTo(e); }}
          onPointerMove={(e) => { if (e.buttons) { if (movedPast(downX.current, e.clientX)) moved.current = true; scrubTo(e); } }}
          onPointerUp={(e) => { if (moved.current || hideShotStrip) return; const i = shotAt(edit.shots, tAt(e)); if (i >= 0) onShot?.(edit.shots[i].key); }}>
          {!hideShotStrip && <>
          <div className="tl-kw">
            {blocks.map((b) => <span key={b.key} style={{ left: `${b.leftPct}%`, width: `${b.widthPct}%` }} title={blockLabel(b)}>{b.showLabel ? b.kw : ''}</span>)}
          </div>
          <div className="tl-blk">
            {blocks.map((b) => (
              <button type="button" key={b.key} style={{ left: `${b.leftPct}%`, width: `${b.widthPct}%`, background: b.color }} aria-label={blockLabel(b)} title={blockLabel(b)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onShot?.(b.key); } }}>{b.showLabel ? b.name : ''}</button>
            ))}
          </div>
          </>}
          <div className="scrub-head" style={{ left: `${(t / Math.max(0.01, edit.duration)) * 100}%` }} />
        </div>
        <div className="time">{fmt(t)} / {fmt(edit.duration)}</div>
      </div>
      <div className="hint" style={{ marginTop: 0 }}>Click any text on the video to select it, drag to move it.</div>
    </div>
  );
}
