// Multi-track timeline editor under the player (Step 3, Part 1). Every change goes through apply(), which Create turns into
// one withTimeline commit (one undo step). Only items inside the visible range are drawn; drags move DOM nodes by transform
// and commit once on pointer up, so the per-frame playhead (Create's `now`) re-renders nothing but the playhead line.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './tl.css';
import Icon from '../../components/Icon';
import { mainTrack, timelineSegs, type Timeline, type Track, type Item, type TrackKind, type KeyProp } from '../../lib/tracks';
import { moveItem, trimItem, blade, removeItems, duplicateItem, addTrack, setTrack, moveTrack, deleteTrack, addItem, moveKey, snapTime, snapTargets, type Result } from '../../lib/tledit';
import { timeToX, xToTime, visibleRange, spansOf, nextEdit, clampTrim, boxSelect, snapMove, keyDiamonds, type Span } from '../../lib/tlview';
import { timelineBlocks, blockLabel, movedPast, shotAt, LAYOUT_NAMES, type TlBlock } from '../../lib/timeline';
import { isTypingTarget } from '../../lib/undo';
import type { Edit, MG } from '../../lib/style';
import type { BrollAsset } from '../../lib/broll';
import { useFilmstrip, useVoiceWave, WAVE_RATE, type Strip } from './clipMedia';

export type TlOp = (tl: Timeline) => Result | Timeline;
interface Props {
  /** The timeline shown: the saved one synced to the edit, or (no timeline yet) the automatic one. */
  tl: Timeline; saved: boolean; edit: Edit; now: number; srcDur: number; brolls: BrollAsset[];
  seek: (t: number) => void;
  /** Runs op on the current timeline after detaching the auto items in detachIds; false (and a toast) when refused. */
  apply: (op: TlOp, detachIds?: string[]) => boolean;
  /** The selection changed (the Inspector follows a single selected item). */
  onSelect?: (ids: string[]) => void;
  /** A click (no drag) on a Main Video shot opens it in the Shots panel (the Player's shot strip is hidden, R33). */
  onShot?: (key: string) => void;
  /** I2: false while the editor is hidden (another tab) or a dialog is open: the keys do nothing. */
  active?: boolean;
  /** The original clip (for the filmstrip and waveform) and the key its waveform is cached under. */
  url?: string; mediaKey?: string;
  /** Double-click on a caption, type, Enter: the caption that starts at `start` now says `text`. */
  onCaptionEdit?: (start: number, text: string) => void;
}

const ROW_H = 34, RULER_H = 24, FRAME = 1 / 30, ZMAX = 400;
/** Main Video: shot band, filmstrip, waveform. Captions: room for the words. Keep in step with tl.css. */
const MAIN_H = 78, CAP_H = 40, BAND_H = 16, WAVE_H = 16;
const rowH = (tr: Track, main: Track) => (tr === main ? MAIN_H : tr.kind === 'caption' ? CAP_H : ROW_H);
/** Top of each row under the ruler, plus the total height as the last entry. */
const rowTops = (tl: Timeline, main: Track) => tl.tracks.reduce<number[]>((a, t) => [...a, a[a.length - 1] + rowH(t, main)], [0]);
const ADD: [TrackKind, string][] = [['text', 'Text'], ['broll', 'B-roll'], ['media', 'Media'], ['caption', 'Captions'], ['audio', 'Audio'], ['music', 'Music'], ['sfx', 'Sound effects']];
/** Why two tracks of one kind keep their order (tledit moveTrack refuses it): auto content and its on/off live on the first one. */
const SAME_KIND: Partial<Record<TrackKind, string>> = {
  broll: 'The first B-roll track holds the automatic B-roll', text: 'The first Text track holds the automatic text',
  caption: 'The first Captions track holds the automatic captions', music: 'The first Music track holds the automatic music',
  sfx: 'The first Sound effects track holds the automatic effects',
};
const STEPS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60];
const fmt = (t: number, fine: boolean) => `${Math.floor(t / 60)}:${(t % 60).toFixed(fine ? 1 : 0).padStart(fine ? 4 : 2, '0')}`;

function mgText(mg: MG): string {
  return mg.kind === 'stat' ? `${mg.value} ${mg.label}` : mg.kind === 'list' ? mg.title : mg.kind === 'word' ? `${mg.small} ${mg.big}` : mg.text;
}
/** What an item says on the timeline: shot items reuse the shot's layout name and keyword (blockLabel). */
function itemLabel(kind: TrackKind, it: Item, edit: Edit, brolls: BrollAsset[]): string {
  const shot = typeof it.props.shotKey === 'string' ? edit.shots.find((s) => s.key === it.props.shotKey) : undefined;
  const shotL = shot ? blockLabel({ name: LAYOUT_NAMES[shot.layout] ?? shot.layout, kw: shot.kw } as TlBlock) : '';
  switch (kind) {
    case 'text': return typeof it.props.text === 'string' ? it.props.text : it.props.mg ? mgText(it.props.mg as MG) : typeof it.props.behind === 'string' ? it.props.behind : shotL || 'Text';
    case 'caption': return ((it.props.words as { w: string }[] | undefined) ?? []).map((w) => w.w.trim()).join(' ') || 'Caption';
    case 'broll': case 'media': return brolls.find((b) => it.asset && b.id === it.asset.id)?.name ?? (shotL || 'Clip');
    case 'music': return String(it.props.music ?? it.props.name ?? 'Music');
    case 'sfx': return String(it.props.name ?? it.props.sfx ?? 'Effect');
    default: return String(it.props.name ?? '');
  }
}

interface LaneProps { tl: Timeline; sp: Map<string, Span | null>; zoom: number; range: [number, number]; sel: Set<string>; edit: Edit; brolls: BrollAsset[]; width: number; strip: Strip | null; wave: Float32Array | null; cur: string }
/** Ruler plus every track row: no handlers here (the editor delegates pointer events by data-id / data-edge), and no `now`. */
const Lanes = memo(function Lanes({ tl, sp, zoom, range, sel, edit, brolls, width, strip, wave, cur }: LaneProps) {
  const main = mainTrack(tl);
  const blocks = useMemo(() => timelineBlocks(edit.shots, edit.duration, edit.duration * zoom), [edit, zoom]);
  const step = STEPS.find((s) => s * zoom >= 70) ?? 120;
  const ticks: number[] = [];
  for (let t = Math.floor(Math.max(0, range[0]) / step) * step; t <= range[1]; t += step) ticks.push(t);
  const vis = (s: Span) => s.end >= range[0] && s.start <= range[1];
  return (
    <>
      <div className="tle-ruler" data-ruler style={{ width }}>
        {ticks.map((t) => <span key={t} style={{ left: t * zoom }}>{fmt(t, step < 1)}</span>)}
      </div>
      {tl.tracks.map((tr) => (
        <div key={tr.id} className={'tle-lane' + (tr === main ? ' main' : '') + (tr.locked ? ' locked' : '') + (tr.hidden || tr.muted ? ' off' : '')} data-lane={tr.id} style={{ width, height: rowH(tr, main) }}>
          {tr.items.map((it) => {
            const live = sp.get(it.id) ?? null;
            const s = live ?? { start: it.start, end: it.end };
            if (!vis(s)) return null;
            const isMain = tr === main;
            const auto = !isMain && it.props.auto === true;
            const lay = isMain && typeof it.props.layout === 'string' ? LAYOUT_NAMES[it.props.layout] ?? it.props.layout : '';
            const label = isMain ? '' : itemLabel(tr.kind, it, edit, brolls);
            const title = !live ? 'Its speech was cut out, so this does not play. Delete removes it.'
              : lay ? `Layout ${lay} is set on this clip and overrides the Shots panel` : auto ? `${label} · automatic: editing it makes it yours` : label;
            return (
              <div key={it.id} data-id={it.id} title={title}
                className={`tle-item k-${tr.kind}` + (sel.has(it.id) ? ' sel' : '') + (it.keys ? ' keyed' : '') + (auto || (isMain && it.props.auto === true) ? ' auto' : '') + (!live ? ' dead' : '')}
                style={{ left: s.start * zoom, width: Math.max(3, (s.end - s.start) * zoom) }}>
                {isMain ? <MainClip it={it} s={s} zoom={zoom} range={range} blocks={blocks} dur={edit.duration} strip={strip} wave={wave} cur={cur} /> : <span className="tle-lbl">{label}</span>}
                {lay && <b className="tle-ov" title="Set on this clip: overrides the Shots panel">{lay} · overrides Shots</b>}
                {live && !tr.locked && <><i data-edge="start" className="tle-h l" /><i data-edge="end" className="tle-h r" /></>}
                {live && !isMain && diamonds(it).map(([t, ps]) => (
                  <i key={t} className="tle-kf" data-kt={t} data-kp={ps.join(',')} style={{ left: t * zoom }} title={`Keyframe: ${ps.join(', ')} (drag to move, click to go there)`} />
                ))}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
});

interface ClipProps { it: Item; s: Span; zoom: number; range: [number, number]; blocks: TlBlock[]; dur: number; strip: Strip | null; wave: Float32Array | null; cur: string }
/** A Main Video clip: numbered shot band on top, frames of the original clip, the voice waveform. Only the visible part is drawn. */
function MainClip({ it, s, zoom, range, blocks, dur, strip, wave, cur }: ClipProps) {
  const w = (s.end - s.start) * zoom, src0 = it.srcIn ?? 0;
  const x0 = Math.max(0, (range[0] - s.start) * zoom), x1 = Math.min(w, (range[1] - s.start) * zoom);
  const frameH = MAIN_H - 6 - BAND_H - WAVE_H, tileW = strip ? Math.max(24, frameH * strip.aspect) : 0;
  const tiles: number[] = [];
  if (strip) for (let x = Math.floor(x0 / tileW) * tileW; x < x1; x += tileW) tiles.push(x);
  const frame = (x: number) => strip!.frames[Math.min(strip!.frames.length - 1, Math.floor((src0 + (x + tileW / 2) / zoom) / strip!.step))];
  let path = '';
  if (wave) for (let x = Math.floor(x0 / 3) * 3; x < x1; x += 3) {
    const a = Math.max(0.5, (wave[Math.floor((src0 + x / zoom) * WAVE_RATE)] ?? 0) * (WAVE_H / 2 - 1));
    path += `M${x - x0} ${WAVE_H / 2 - a}V${WAVE_H / 2 + a}`;
  }
  const shots = blocks.map((b, i) => ({ b, n: i + 1, t0: (b.leftPct / 100) * dur, t1: ((b.leftPct + b.widthPct) / 100) * dur })).filter((x) => x.t0 < s.end && x.t1 > s.start);
  return <>
    <div className="tle-band">
      {shots.map(({ b, n, t0, t1 }) => (
        <span key={b.key} className={'tle-shot' + (b.key === cur ? ' now' : '')} style={{ left: (t0 - s.start) * zoom, width: (t1 - t0) * zoom, ['--c' as string]: b.color }}>
          {(t1 - t0) * zoom >= 26 ? <><b>{n}</b>{(t1 - t0) * zoom >= 70 ? blockLabel(b) : ''}</> : ''}
        </span>
      ))}
    </div>
    <div className="tle-strip">
      {tiles.map((x) => { const f = frame(x); return f ? <img key={x} src={f} alt="" style={{ left: x, width: tileW }} /> : null; })}
      {shots.map(({ b, t0 }) => t0 > s.start + 1e-3 ? <i key={b.key} className="tle-cut" style={{ left: (t0 - s.start) * zoom }} /> : null)}
    </div>
    <svg className="tle-wave" style={{ left: x0, width: Math.max(0, x1 - x0) }} height={WAVE_H} aria-hidden="true"><path d={path} /></svg>
  </>;
}

/** One diamond per keyframe time (item-local), with every prop keyed there. */
function diamonds(it: Item): [number, KeyProp[]][] {
  const at = new Map<number, KeyProp[]>();
  for (const p of Object.keys(it.keys ?? {}) as KeyProp[]) for (const t of keyDiamonds(it, p, 0)) at.set(t, [...(at.get(t) ?? []), p]);
  return [...at].sort((a, b) => a[0] - b[0]);
}

type Drag =
  | { kind: 'scrub' }
  | { kind: 'box'; x0: number; y0: number; add: boolean; moved: boolean }
  | { kind: 'move'; id: string; ids: string[]; x0: number; y0: number; row0: number; spans: Map<string, Span>; targets: number[]; els: HTMLElement[]; moved: boolean; dt: number; row: number; main: boolean }
  | { kind: 'trim'; id: string; edge: 'start' | 'end'; x0: number; s: Span; w: number; targets: number[]; el: HTMLElement; moved: boolean; to: number; bound: number }
  | { kind: 'key'; id: string; props: KeyProp[]; x0: number; t0: number; t: number; len: number; start: number; el: HTMLElement; moved: boolean };

export default function TimelineEditor({ tl, saved, edit, now, srcDur, brolls, seek, apply, onSelect, onShot, active = true, url, mediaKey = '', onCaptionEdit }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const snapLine = useRef<HTMLDivElement>(null);
  const boxEl = useRef<HTMLDivElement>(null);
  const [viewW, setViewW] = useState(800);
  const [scroll, setScroll] = useState(0);
  const [zoom, setZoomState] = useState<number | null>(null); // null = fit the whole edit
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [tool, setTool] = useState<'select' | 'blade'>('select');
  const drag = useRef<Drag | null>(null);
  const pendingScroll = useRef<number | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const strip = useFilmstrip(url);
  const wave = useVoiceWave(url, mediaKey, srcDur);

  const segs = useMemo(() => timelineSegs(tl), [tl]);
  const sp = useMemo(() => spansOf(tl, segs), [tl, segs]);
  const main = mainTrack(tl);
  const tops = useMemo(() => rowTops(tl, main), [tl, main]);
  const cur = edit.shots[shotAt(edit.shots, now)]?.key ?? '';
  const fit = Math.max(1, (viewW - 40) / Math.max(1, edit.duration));
  const z = zoom ?? fit;
  const zMin = Math.min(fit, 10);
  const end = useMemo(() => Math.max(edit.duration, ...[...sp.values()].map((s) => s?.end ?? 0)), [sp, edit.duration]);
  const width = end * z + 240;
  // Only re-render the lanes every half view of scrolling; draw one view either side.
  const half = Math.max(100, viewW / 2);
  const scrollQ = Math.floor(scroll / half) * half;
  const range = useMemo(() => visibleRange(viewW * 3, z, Math.max(0, scrollQ - viewW)), [viewW, z, scrollQ]);

  useEffect(() => { onSelect?.([...sel]); }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const ro = new ResizeObserver(([en]) => setViewW(en.contentRect.width));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (pendingScroll.current == null || !scroller.current) return;
    scroller.current.scrollLeft = pendingScroll.current; pendingScroll.current = null;
  });
  // The playhead follows playback (and seeks) out of view.
  useEffect(() => {
    const el = scroller.current; if (!el || drag.current) return;
    const x = now * z;
    if (x < el.scrollLeft || x > el.scrollLeft + viewW - 20) el.scrollLeft = Math.max(0, x - viewW * 0.1);
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Zoom keeping time `at` under view x `px`. */
  const zoomTo = (nz: number, px: number) => {
    const c = Math.min(ZMAX, Math.max(zMin, nz));
    const at = xToTime(px, z, scroller.current?.scrollLeft ?? 0);
    pendingScroll.current = Math.max(0, at * c - px);
    setZoomState(c);
  };
  // Ctrl-scroll and trackpad pinch (a wheel with ctrlKey): native listener, so preventDefault stops the page zoom.
  const zRef = useRef(zoomTo); zRef.current = zoomTo;
  const zNow = useRef(z); zNow.current = z;
  useEffect(() => {
    const el = scroller.current; if (!el) return;
    const h = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zRef.current(zNow.current * Math.exp(-e.deltaY * 0.01), e.clientX - el.getBoundingClientRect().left);
    };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  }, []);

  const trackOf = (id: string) => tl.tracks.find((t) => t.items.some((i) => i.id === id));
  const itemOf = (id: string) => trackOf(id)?.items.find((i) => i.id === id);
  /** Auto items off Main Video need a detach before they can be edited. */
  const autoIds = (ids: string[]) => ids.filter((id) => trackOf(id) !== main && itemOf(id)?.props.auto === true);
  const run = (ids: string[], f: (tl: Timeline, id: string) => Result): TlOp => (t0) => {
    let cur = t0;
    for (const id of ids) { const r = f(cur, id); if (!r.ok) return r; cur = r.tl; }
    return { ok: true, tl: cur };
  };

  const del = (ripple: boolean) => {
    const ids = [...sel];
    if (ids.length && apply((t) => removeItems(t, ids, ripple), autoIds(ids))) setSel(new Set());
  };
  const dup = () => {
    const ids = [...sel].filter((id) => trackOf(id) !== main);
    if (ids.length) apply(run(ids, duplicateItem), autoIds(ids));
  };
  const bladeAt = (t: number, trackIds?: string[], ids: string[] = []) => apply((x) => blade(x, t, trackIds), autoIds(ids));
  const points = () => snapTargets(tl, 0, [], segs);

  // Keys: B blade at the playhead, Delete / Shift+Delete, ←/→ a frame, ↑/↓ edit points, Esc clears. Space stays the Player's.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!active) return;
    const el = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(el) || el?.tagName === 'SELECT' || (el?.tagName === 'INPUT' && /^(range|checkbox|radio)$/.test((el as HTMLInputElement).type))) return;
    const k = e.key;
    // arrows seek only while focus is in the timeline; elsewhere they keep their own job (scrolling, sliders)
    if (k.startsWith('Arrow') && !root.current?.contains(document.activeElement)) return;
    if (k === 'b' || k === 'B') bladeAt(now);
    else if (k === 'Delete' || k === 'Backspace') { if (!sel.size) return; del(e.shiftKey); }
    else if (k === 'ArrowLeft' || k === 'ArrowRight') seek(now + (k === 'ArrowLeft' ? -FRAME : FRAME));
    else if (k === 'ArrowUp' || k === 'ArrowDown') { const t = nextEdit(points(), now, k === 'ArrowUp' ? -1 : 1); if (t == null) return; seek(t); }
    else if (k === 'Escape') { setSel(new Set()); setTool('select'); return; }
    else return;
    e.preventDefault();
  };
  useEffect(() => { const h = (e: KeyboardEvent) => keys.current(e); addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, []);

  // ---------- pointer: delegated from the content layer ----------
  const tAt = (clientX: number) => xToTime(clientX - scroller.current!.getBoundingClientRect().left, z, scroller.current!.scrollLeft);
  const rowAt = (clientY: number) => { const y = clientY - content.current!.getBoundingClientRect().top - RULER_H; if (y < 0) return -1; const r = tops.findIndex((t, i) => i < tops.length - 1 && y < tops[i + 1]); return r < 0 ? tl.tracks.length - 1 : r; };
  const showSnap = (at: number | null) => {
    const l = snapLine.current; if (!l) return;
    l.style.display = at == null ? 'none' : 'block';
    if (at != null) l.style.transform = `translateX(${at * z}px)`;
  };
  const targetsWithout = (drop: number[]) => snapTargets(tl, now, edit.words, segs).filter((x) => !drop.some((d) => Math.abs(d - x) < 1e-6));

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const tgt = e.target as HTMLElement;
    root.current?.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tgt.closest('[data-ruler]')) { drag.current = { kind: 'scrub' }; seek(tAt(e.clientX)); return; }
    const itEl = tgt.closest<HTMLElement>('[data-id]');
    if (!itEl) { drag.current = { kind: 'box', x0: e.clientX, y0: e.clientY, add: e.shiftKey, moved: false }; return; }
    const id = itEl.dataset.id!;
    const track = trackOf(id)!;
    const s = sp.get(id);
    if (tool === 'blade') { drag.current = null; if (track.locked) return; bladeAt(tAt(e.clientX), [track.id], [id]); return; }
    const nextSel = e.shiftKey ? new Set(sel) : sel.has(id) ? sel : new Set([id]);
    if (e.shiftKey) { if (nextSel.has(id)) nextSel.delete(id); else nextSel.add(id); }
    setSel(nextSel);
    if (!s || track.locked || e.shiftKey) { drag.current = null; return; }
    if (tgt.dataset.kt) {
      const t0 = +tgt.dataset.kt;
      drag.current = { kind: 'key', id, props: tgt.dataset.kp!.split(',') as KeyProp[], x0: e.clientX, t0, t: t0, len: s.end - s.start, start: s.start, el: tgt, moved: false };
      return;
    }
    const edge = tgt.dataset.edge as 'start' | 'end' | undefined;
    if (edge) {
      const it = itemOf(id)!;
      const clip = brolls.find((b) => it.asset && b.id === it.asset.id);
      // clampTrim is a one-sided clamp, so its limit is found once here: no track scans per move
      const bound = clampTrim(tl, sp, id, edge, edge === 'start' ? -Infinity : Infinity, srcDur, clip?.kind === 'video' && clip.dur > 0 ? clip.dur : undefined);
      drag.current = { kind: 'trim', id, edge, x0: e.clientX, s, w: itEl.offsetWidth, el: itEl, moved: false, to: s[edge], bound, targets: targetsWithout([s[edge]]) };
      return;
    }
    const isMain = track === main;
    // Main Video moves alone; overlay drags take every selected overlay item on an unlocked track.
    const ids = isMain ? [id] : [...nextSel].filter((x) => { const t = trackOf(x); return t && t !== main && !t.locked && sp.get(x); });
    const spans = new Map(ids.map((x) => [x, sp.get(x)!]));
    const els = ids.map((x) => content.current!.querySelector<HTMLElement>(`[data-id="${CSS.escape(x)}"]`)).filter((x): x is HTMLElement => !!x);
    const row0 = tl.tracks.indexOf(track);
    drag.current = { kind: 'move', id, ids, x0: e.clientX, y0: e.clientY, row0, row: row0, spans, els, moved: false, dt: 0, main: isMain, targets: isMain ? [] : targetsWithout(ids.flatMap((x) => [spans.get(x)!.start, spans.get(x)!.end])) };
  };

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; if (!d) return;
    if (d.kind === 'scrub') { seek(tAt(e.clientX)); return; }
    if (!d.moved && !movedPast(d.x0, e.clientX) && !(d.kind !== 'trim' && d.kind !== 'key' && Math.abs(e.clientY - d.y0) > 4)) return;
    d.moved = true;
    const dx = e.clientX - d.x0;
    if (d.kind === 'box') {
      const r = content.current!.getBoundingClientRect(), b = boxEl.current!;
      const x0 = Math.min(d.x0, e.clientX) - r.left, y0 = Math.min(d.y0, e.clientY) - r.top;
      Object.assign(b.style, { display: 'block', left: `${x0}px`, top: `${y0}px`, width: `${Math.abs(dx)}px`, height: `${Math.abs(e.clientY - d.y0)}px` });
      return;
    }
    if (d.kind === 'key') {
      d.t = Math.round(Math.max(0, Math.min(d.len, d.t0 + dx / z)) * 30) / 30;
      d.el.style.left = `${d.t * z}px`;
      return;
    }
    if (d.kind === 'trim') {
      let to = d.s[d.edge] + dx / z;
      let at: number | null = null;
      if (!e.altKey) { const sn = snapTime(to, d.targets, z); if (sn !== to) at = to = sn; }
      to = d.edge === 'start' ? Math.max(to, d.bound) : Math.min(to, d.bound);
      if (at != null && Math.abs(at - to) > 1e-6) at = null;
      d.to = to;
      const px = (to - d.s[d.edge]) * z;
      if (d.edge === 'start') { d.el.style.transform = `translateX(${px}px)`; d.el.style.width = `${Math.max(3, d.w - px)}px`; }
      else d.el.style.width = `${Math.max(3, d.w + px)}px`;
      showSnap(at);
      return;
    }
    // move
    const g = d.spans.get(d.id)!;
    let dt = dx / z, at: number | null = null;
    if (!d.main && !e.altKey) { const sn = snapMove(g.start + dt, g.end - g.start, d.targets, z); dt = sn.start - g.start; at = sn.at; }
    dt = Math.max(dt, -Math.min(...[...d.spans.values()].map((s) => s.start))); // nothing before 0
    d.dt = dt;
    // a single overlay item can change to another track of its kind
    let row = d.row0;
    if (!d.main && d.ids.length === 1) {
      const r = rowAt(e.clientY), t = tl.tracks[r];
      if (t && t.kind === tl.tracks[d.row0].kind && !t.locked && t !== main) row = r;
    }
    d.row = row;
    for (const el of d.els) el.style.transform = `translate(${dt * z}px, ${tops[row] - tops[d.row0]}px)`;
    showSnap(at);
  };

  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current; drag.current = null;
    showSnap(null);
    if (!d || d.kind === 'scrub') return;
    if (d.kind === 'box') {
      boxEl.current!.style.display = 'none';
      if (!d.moved) { if (!d.add) setSel(new Set()); seek(tAt(e.clientX)); return; }
      const t0 = tAt(Math.min(d.x0, e.clientX)), t1 = tAt(Math.max(d.x0, e.clientX));
      const r0 = Math.max(0, rowAt(Math.min(d.y0, e.clientY))), r1 = rowAt(Math.max(d.y0, e.clientY));
      const hit = boxSelect(tl, sp, t0, t1, r0, r1);
      setSel(d.add ? new Set([...sel, ...hit]) : new Set(hit));
      return;
    }
    if (d.kind === 'key') {
      d.el.style.left = `${d.t0 * z}px`; // a refused move must not leave the diamond where it was dropped
      if (!d.moved || Math.abs(d.t - d.t0) < 1e-6) { if (!d.moved) seek(d.start + d.t0); return; }
      apply((x) => { let cur = x; for (const p of d.props) { const r = moveKey(cur, d.id, p, d.t0, d.t); if (!r.ok) return r; cur = r.tl; } return cur; });
      return;
    }
    if (d.kind === 'trim') {
      d.el.style.transform = ''; d.el.style.width = `${Math.max(3, d.w)}px`;
      if (d.moved && Math.abs(d.to - d.s[d.edge]) > 1e-6) apply((t) => trimItem(t, d.id, d.edge, d.to), autoIds([d.id]));
      return;
    }
    for (const el of d.els) el.style.transform = '';
    if (!d.moved) {
      if (!e.shiftKey && sel.size > 1 && sel.has(d.id)) setSel(new Set([d.id]));
      if (d.main && !e.shiftKey) { const i = shotAt(edit.shots, tAt(e.clientX)); if (i >= 0) onShot?.(edit.shots[i].key); }
      return;
    }
    const dest = d.row !== d.row0 ? tl.tracks[d.row].id : undefined;
    if (Math.abs(d.dt) < 1e-6 && !dest) return;
    apply(run(d.ids, (t, id) => moveItem(t, id, d.spans.get(id)!.start + d.dt, dest)), autoIds(d.ids));
  };

  /** pointercancel / lost capture: drop the gesture and undo its inline styles (never commits; up has cleared drag by then). */
  const cancel = () => {
    const d = drag.current; drag.current = null;
    showSnap(null);
    if (boxEl.current) boxEl.current.style.display = 'none';
    if (!d) return;
    if (d.kind === 'trim') { d.el.style.transform = ''; d.el.style.width = `${Math.max(3, d.w)}px`; }
    else if (d.kind === 'move') for (const el of d.els) el.style.transform = '';
    else if (d.kind === 'key') d.el.style.left = `${d.t0 * z}px`;
  };

  // Double-click on an empty spot of a Text track adds a 2 s text item there.
  const dbl = (e: React.MouseEvent<HTMLDivElement>) => {
    // pointer capture makes the content the target, so find the item under the pointer
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-id]');
    if (hit) {
      const id = hit.dataset.id!, it = itemOf(id);
      if (onCaptionEdit && it && trackOf(id)?.kind === 'caption' && sp.get(id)) setEditing({ id, text: itemLabelText(it) });
      return;
    }
    const r = rowAt(e.clientY), t = tl.tracks[r];
    if (!t || t.kind !== 'text') return;
    const start = Math.max(0, tAt(e.clientX)), id = crypto.randomUUID();
    if (apply((x) => addItem(x, t.id, { id, start, end: start + 2, props: { text: 'New text' } }))) setSel(new Set([id]));
  };

  const itemLabelText = (it: Item) => ((it.props.words as { w: string }[] | undefined) ?? []).map((w) => w.w.trim()).join(' ');
  const edRef = useRef(editing); edRef.current = editing;
  const commitCaption = (save: boolean) => {
    const ed = edRef.current; edRef.current = null; setEditing(null); // Enter, then the blur of the closing box: one commit
    if (!ed) return;
    const it = ed && itemOf(ed.id);
    if (save && it && ed.text.trim() && ed.text.trim() !== itemLabelText(it)) onCaptionEdit?.(sp.get(ed.id)?.start ?? it.start, ed.text.trim());
    root.current?.focus({ preventScroll: true });
  };
  const edBox = editing && (() => {
    const s = sp.get(editing.id), r = tl.tracks.findIndex((t) => t.items.some((i) => i.id === editing.id));
    return s && r >= 0 ? { left: s.start * z, top: RULER_H + tops[r] + 4, width: Math.max(160, (s.end - s.start) * z) } : null;
  })();

  const rename = (t: Track, name: string) => { if (name.trim() && name !== t.name) apply((x) => setTrack(x, t.id, { name: name.trim() })); };
  const flag = (t: Track, k: 'muted' | 'hidden' | 'locked') => apply((x) => setTrack(x, t.id, { [k]: !t[k] }));
  const shift = (t: Track, by: -1 | 1) => apply((x) => moveTrack(x, t.id, x.tracks.findIndex((y) => y.id === t.id) + by));

  return (
    <div className={'tle' + (tool === 'blade' ? ' blade' : '')} ref={root} tabIndex={-1}>
      <div className="tle-bar">
        <div className="seg">
          <button className={tool === 'select' ? 'on' : ''} onClick={() => setTool('select')} title="Select and drag (Esc)"><Icon name="move" size={14} /></button>
          <button className={tool === 'blade' ? 'on' : ''} onClick={() => setTool(tool === 'blade' ? 'select' : 'blade')} title="Blade: click a clip to split it there (B splits at the playhead)"><Icon name="scissors" size={14} /></button>
        </div>
        <button className="btn btn-g btn-sm" disabled={!sel.size} onClick={() => del(false)} title="Delete (leaves a gap; Main Video closes up)"><Icon name="trash" size={14} /></button>
        <button className="btn btn-g btn-sm" disabled={!sel.size} onClick={() => del(true)} title="Ripple delete (Shift+Delete)">Ripple</button>
        <button className="btn btn-g btn-sm" disabled={![...sel].some((id) => trackOf(id) !== main)} onClick={dup} title="Duplicate"><Icon name="copy" size={14} /></button>
        <select className="tle-add" value="" onChange={(e) => { const k = e.target.value as TrackKind; if (k) apply((x) => addTrack(x, k)); }} aria-label="Add a track">
          <option value="">+ Track</option>
          {ADD.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </select>
        <span className="tle-note">{saved ? 'Double-click a caption to edit it · double-click a Text track to add text · Alt-drag: no snap' : 'Double-click a caption to edit it · your first change here saves the timeline'}</span>
        <label className="tle-zoom" title="Zoom (Ctrl-scroll or pinch)">
          <input type="range" min={Math.log2(zMin)} max={Math.log2(ZMAX)} step={0.01} value={Math.log2(z)} aria-label="Zoom"
            onChange={(e) => zoomTo(2 ** +e.target.value, now * z - (scroller.current?.scrollLeft ?? 0))} />
        </label>
      </div>
      <div className="tle-body">
        <div className="tle-heads">
          <div style={{ height: RULER_H }} />
          {tl.tracks.map((t, i) => (
            <div key={t.id} className={'tle-head' + (t === main ? ' main' : '')} style={{ height: rowH(t, main) }}>
              {t !== main && (() => {
                const same = (by: number) => tl.tracks[i + by]?.kind === t.kind;
                const why = SAME_KIND[t.kind] ?? 'Tracks of the same kind keep their order';
                return <span className="tle-ord">
                  <button disabled={i <= 1 || same(-1)} onClick={() => shift(t, -1)} title={same(-1) ? why : 'Move track up (draws under the tracks below it)'} aria-label="Move track up">▴</button>
                  <button disabled={i === tl.tracks.length - 1 || same(1)} onClick={() => shift(t, 1)} title={same(1) ? why : 'Move track down (draws over the tracks above it)'} aria-label="Move track down">▾</button>
                </span>;
              })()}
              <input defaultValue={t.name} key={t.name} aria-label="Track name" onBlur={(e) => rename(t, e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
              <button className={t.hidden ? 'on' : ''} aria-pressed={t.hidden} onClick={() => flag(t, 'hidden')} title={t.hidden ? 'Show' : 'Hide'}><Icon name={t.hidden ? 'eyeOff' : 'eye'} size={13} /></button>
              <button className={t.muted ? 'on' : ''} aria-pressed={t.muted} onClick={() => flag(t, 'muted')} title={t.muted ? 'Unmute' : 'Mute'}><Icon name="wave" size={13} /></button>
              <button className={t.locked ? 'on' : ''} aria-pressed={t.locked} onClick={() => flag(t, 'locked')} title={t.locked ? 'Unlock' : 'Lock'}><Icon name="lock" size={13} /></button>
              {t !== main && !t.items.length && <button onClick={() => apply((x) => deleteTrack(x, t.id))} title="Delete this empty track" aria-label="Delete track">×</button>}
            </div>
          ))}
        </div>
        <div className="tle-scroll" ref={scroller} onScroll={(e) => setScroll(e.currentTarget.scrollLeft)}>
          <div className="tle-content" ref={content} style={{ width, height: RULER_H + tops[tops.length - 1] }}
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel} onDoubleClick={dbl}>
            <Lanes tl={tl} sp={sp} zoom={z} range={range} sel={sel} edit={edit} brolls={brolls} width={width} strip={strip} wave={wave} cur={cur} />
            <div className="tle-ph" style={{ transform: `translateX(${timeToX(now, z, 0)}px)` }}><b /></div>
            {edBox && <input className="tle-edit" autoFocus value={editing!.text} aria-label="Caption text" style={edBox}
              onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
              onChange={(e) => setEditing({ ...editing!, text: e.target.value })} onBlur={() => commitCaption(true)}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') commitCaption(true); else if (e.key === 'Escape') commitCaption(false); }} />}
            <div className="tle-snap" ref={snapLine} />
            <div className="tle-box" ref={boxEl} />
          </div>
        </div>
      </div>
    </div>
  );
}
