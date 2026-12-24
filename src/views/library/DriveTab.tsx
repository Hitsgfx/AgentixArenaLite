import { useEffect, useMemo, useRef, useState } from 'react';
import { filterRows, facets, type LibRow, type LibTab } from '../../lib/libindex';
import { DRIVE_COPY, type DriveState } from '../../lib/drivecore';
import { thumb, fetchAsset, DriveError } from '../../lib/drive';
import type { LibRowLike } from '../../lib/libuse';
import { signOutNeedsConfirm } from '../../lib/route';
import LibraryLink from './LibraryLink';
import { libraryOn, setLibraryOn } from '../../lib/meaning';
import AssetDetail from './AssetDetail';
import { useGrid, ROW_H, GAP } from './useGrid';

/** A Drive folder name as a chip: "Beauty : fashion" reads "Beauty & fashion", "recipes" reads "Recipes". */
const pretty = (v: string) => v.replace(/\s*:\s*/g, ' & ').replace(/^\p{Ll}/u, (c) => c.toUpperCase());
const AUDIO = (t: LibTab) => t === 'music' || t === 'sfx';
const WIDE = (t: LibTab) => t === 'broll' || t === 'lower' || t === 'templates';

const lost = (e: unknown, f: (s: DriveState) => void) => { if (e instanceof DriveError && (e.state === 'expired' || e.state === 'disconnected')) f(e.state); };

export function Cell({ row, on, onOpen, onLost }: { row: LibRow; on: boolean; onOpen: () => void; onLost: (s: DriveState) => void }) {
  const [src, setSrc] = useState('');
  const [prev, setPrev] = useState('');
  const hover = useRef<{ t?: number; ac?: AbortController; a?: HTMLAudioElement; stop?: number; url?: string }>({});
  useEffect(() => {
    let url = '', dead = false;
    thumb(row.thumb_id || row.id).then((u) => { if (dead) URL.revokeObjectURL(u); else { url = u; setSrc(u); } }).catch((e) => lost(e, onLost));
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [row.id, row.thumb_id]);

  const end = () => {
    const h = hover.current;
    clearTimeout(h.t); clearTimeout(h.stop); h.ac?.abort(); h.a?.pause();
    if (h.url) URL.revokeObjectURL(h.url);
    hover.current = {}; setPrev('');
  };
  useEffect(() => end, []); // eslint-disable-line react-hooks/exhaustive-deps
  const start = () => {
    const h = hover.current;
    h.t = window.setTimeout(async () => {
      const audio = AUDIO(row.tab);
      if (!audio && !row.preview_id) return;
      const ac = h.ac = new AbortController();
      try {
        const blob = await fetchAsset(audio ? row.id : row.preview_id, { signal: ac.signal, range: audio ? 512_000 : undefined });
        if (ac.signal.aborted) return;
        const url = h.url = URL.createObjectURL(blob);
        if (audio) { const a = h.a = new Audio(url); a.play().catch(() => {}); h.stop = window.setTimeout(end, 3000); }
        else setPrev(url);
      } catch (e) { lost(e, onLost); /* other hover errors are best-effort */ }
    }, 250);
  };

  return (
    <button className={'lcell' + (on ? ' on' : '')} onMouseEnter={start} onMouseLeave={end} onClick={onOpen} title={row.name}>
      <div className="lthumb">
        {prev ? <video src={prev} muted loop autoPlay playsInline /> : src ? <img src={src} alt="" /> : null}
      </div>
      <span className="lcell-n">{row.name}</span>
    </button>
  );
}

interface Props { tab: LibTab; state: DriveState; rows: LibRow[]; loading: boolean; stage: string; exporting: boolean; pick?: { shot: string } | null; onUseAsset: (row: LibRowLike, blob: Blob, shot?: string) => void; onLost: (s: DriveState) => void; onRows: (rows: LibRow[]) => void }

export default function DriveTab({ tab, state, rows, loading, stage, exporting, pick, onUseAsset, onLost, onRows }: Props) {
  const [text, setText] = useState('');
  const [mood, setMood] = useState('');
  const [subject, setSubject] = useState('');
  const [orientation, setOrientation] = useState('');
  const [len, setLen] = useState<[string, string]>(['', '']);
  const [bpm, setBpm] = useState<[string, string]>(['', '']);
  const [sel, setSel] = useState<LibRow | null>(null);
  const [swap, setSwap] = useState(false);
  const n = (s: string) => (s.trim() === '' ? undefined : Number(s));
  const f = useMemo(() => facets(rows, tab), [rows, tab]);
  const list = useMemo(() => filterRows(rows, { tab, text, mood, subject, orientation, minS: n(len[0]), maxS: n(len[1]), minBpm: n(bpm[0]), maxBpm: n(bpm[1]) }), [rows, tab, text, mood, subject, orientation, len, bpm]);

  const { box, onScroll, cols, r } = useGrid(list.length, state);

  const [always, setAlways] = useState(libraryOn);
  const busy = signOutNeedsConfirm(stage, exporting);
  if (state !== 'ok') {
    return (
      <section className="lib-start">
        {loading && state === 'disconnected' ? <p className="note">Loading…</p> : (
          <><h2>Bring your own B-roll</h2><p className="note">{state === 'disconnected' ? 'Paste a Google Drive folder link once. Smart AI edit then picks clips that match what you say.' : DRIVE_COPY[state]}</p></>
        )}
        {(!loading || state === 'expired') && <LibraryLink busy={busy} onRows={onRows} />}
      </section>
    );
  }

  const chips = (label: string, vals: string[], cur: string, set: (v: string) => void) => vals.length > 0 && (
    <div className="cats" aria-label={label}>
      {vals.map((v) => <button key={v} className={cur === v ? 'on' : ''} onClick={() => set(cur === v ? '' : v)}>{pretty(v)}</button>)}
    </div>
  );
  const range = (label: string, v: [string, string], set: (x: [string, string]) => void) => (
    <label className="note">{label} <input className="input" style={{ width: 64, height: 32 }} inputMode="numeric" value={v[0]} onChange={(e) => set([e.target.value, v[1]])} placeholder="min" /> – <input className="input" style={{ width: 64, height: 32 }} inputMode="numeric" value={v[1]} onChange={(e) => set([v[0], e.target.value])} placeholder="max" /></label>
  );

  return (
    <div>
      <div className="row" style={{ gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <span className="note"><b>{rows.filter((x) => x.tab === tab).length.toLocaleString('en')}</b> in your connected library</span>
        <button className="btn btn-g btn-sm" onClick={() => setSwap((x) => !x)}>{swap ? 'Cancel' : 'Use another folder'}</button>
        {tab === 'broll' && <label className="row note" style={{ gap: 8, cursor: 'pointer' }}><input type="checkbox" role="switch" checked={always} onChange={(e) => { setAlways(e.target.checked); setLibraryOn(e.target.checked); }} /> Use my library in every video</label>}
      </div>
      {swap && <LibraryLink busy={busy} onRows={(r) => { setSwap(false); onRows(r); }} />}
      <input className="input" style={{ width: '100%', maxWidth: 360, marginBottom: 10 }} placeholder="Search" value={text} onChange={(e) => setText(e.target.value)} />
      {chips('Mood', f.mood, mood, setMood)}
      {chips('Subject', f.subject, subject, setSubject)}
      {chips('Orientation', f.orientation, orientation, setOrientation)}
      <div className="row" style={{ gap: 16, margin: '8px 0', flexWrap: 'wrap' }}>
        {range('Length (s)', len, setLen)}
        {tab === 'music' && range('BPM', bpm, setBpm)}
      </div>
      {sel && <AssetDetail row={sel} stage={stage} exporting={exporting} pick={pick} onUseAsset={onUseAsset} onClose={() => setSel(null)} />}
      <div className="lscroll" ref={box} onScroll={onScroll}>
        {list.length === 0 ? <div className="note">{loading ? 'Loading…' : 'Nothing matches.'}</div> : (
          <div style={{ paddingTop: r.padTop, paddingBottom: r.padBottom }}>
            <div className={'lvgrid' + (WIDE(tab) ? ' wide' : '')} style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridAutoRows: ROW_H - GAP }}>
              {list.slice(r.from, r.to).map((x) => <Cell key={x.id} row={x} on={sel?.id === x.id} onOpen={() => setSel(x)} onLost={onLost} />)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
