import { useEffect, useRef, useState } from 'react';
import { stockUrlAllowed, type StockItem } from '../../lib/stock';
import { useBlocked, type LibRowLike } from '../../lib/libuse';
import { useGrid, ROW_H, GAP } from './useGrid';

/** First searches, for when the page is still empty. */
const IDEAS = ['Business', 'Office', 'Money', 'Phone', 'Technology', 'City', 'Home', 'Health', 'Nature', 'People'];
const SRC = { pexels: 'Pexels', pixabay: 'Pixabay' } as const;

/** Browser fetch with progress. A CORS block surfaces as a TypeError. */
async function download(url: string, signal: AbortSignal, onP: (p: number) => void): Promise<Blob> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error('http');
  const total = Number(res.headers.get('Content-Length')) || 0;
  if (!res.body || !total) return res.blob();
  const reader = res.body.getReader(), parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length; onP(Math.min(1, got / total));
  }
  return new Blob(parts as BlobPart[], { type: res.headers.get('Content-Type') || 'video/mp4' });
}

function Cell({ it, on, onOpen }: { it: StockItem; on: boolean; onOpen: () => void }) {
  const [prev, setPrev] = useState('');
  const t = useRef<number>(0);
  const vid = useRef<HTMLVideoElement>(null);
  const start = () => { t.current = window.setTimeout(() => { if (stockUrlAllowed(it.file)) setPrev(it.file); }, 250); };
  const end = () => { clearTimeout(t.current); const v = vid.current; if (v) { v.pause(); v.removeAttribute('src'); v.load(); } setPrev(''); }; // a detached <video> would keep downloading
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <button className={'lcell' + (on ? ' on' : '')} onMouseEnter={start} onMouseLeave={end} onClick={onOpen} title={it.author}>
      <div className={'lthumb' + (it.h > it.w ? ' tall' : '')}>
        {prev ? <video ref={vid} src={prev} muted loop autoPlay playsInline /> : it.thumb ? <img src={it.thumb} alt="" loading="lazy" /> : null}
      </div>
      <span className="lcell-n"><span className="tag-on">{SRC[it.src]}</span> {it.author}</span>
    </button>
  );
}

interface Props { stage: string; pick?: { shot: string } | null; onUseAsset: (row: LibRowLike, blob: Blob, shot?: string) => void }

export default function StockTab({ stage, pick, onUseAsset }: Props) {
  const [q, setQ] = useState('');
  const [orient, setOrient] = useState('');
  const [items, setItems] = useState<StockItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [sel, setSel] = useState<StockItem | null>(null);
  const [p, setP] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [cors, setCors] = useState(false);
  const search = useRef<AbortController | null>(null);
  const dl = useRef<AbortController | null>(null);
  useEffect(() => () => { search.current?.abort(); dl.current?.abort(); }, []);
  const { box, onScroll, cols, r } = useGrid(items.length, items);

  const go = async (o = orient, text = q) => {
    if (!text.trim()) return;
    search.current?.abort();
    const c = search.current = new AbortController();
    setBusy(true); setNote(''); setSel(null);
    try {
      // v: raise it when the server's answer changes, so a browser's 24 h cache of older results is not reused
      const res = await fetch(`/api/stock?${new URLSearchParams({ q: text.trim(), orientation: o, v: '2' })}`, { signal: c.signal });
      if (res.status === 401) { setItems([]); setNote('Your login has ended. Reload the page and sign in again.'); setBusy(false); return; }
      if (!res.ok) throw new Error('http');
      const { items: l, keys } = await res.json() as { items: StockItem[]; keys?: number };
      setItems(l); if (!l.length) setNote(keys === 0 ? "Stock search isn't set up yet: add a Pixabay API key to the server settings." : 'No stock clips found.');
    } catch { if (!c.signal.aborted) { setItems([]); setNote("Couldn't search stock clips. Try again."); } }
    if (!c.signal.aborted) setBusy(false);
  };
  const flip = (v: string) => { const o = orient === v ? '' : v; setOrient(o); go(o); };
  const open = (it: StockItem) => { dl.current?.abort(); setSel(it); setP(null); setErr(''); setCors(false); };

  const blocked = useBlocked(stage);
  const use = async (it: StockItem) => {
    if (!stockUrlAllowed(it.file)) { setErr("Couldn't download that file."); return; }
    setErr(''); setCors(false); setP(0);
    const c = dl.current = new AbortController();
    try {
      const blob = await download(it.file, c.signal, setP);
      setP(null);
      onUseAsset({ id: `stock:${it.src}:${it.id}`, name: `${SRC[it.src]} · ${it.author || it.id}`, tab: 'stock' }, blob, pick?.shot);
    } catch (e) {
      setP(null);
      if (c.signal.aborted) return;
      if (e instanceof TypeError) setCors(true); else setErr("Couldn't download that file. Try again.");
    }
  };

  return (
    <div>
      <form className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }} onSubmit={(e) => { e.preventDefault(); go(); }}>
        <input className="input" style={{ width: '100%', maxWidth: 360 }} placeholder="Search Pixabay stock videos" maxLength={100} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn btn-o btn-sm" disabled={busy || !q.trim()}>Search</button>
      </form>
      <div className="cats" aria-label="Orientation">
        {['portrait', 'landscape'].map((v) => <button key={v} className={orient === v ? 'on' : ''} onClick={() => flip(v)}>{v}</button>)}
      </div>
      {sel && (
        <div className="ldetail">
          <div className="ldetail-h"><b title={sel.author}>{SRC[sel.src]} · {sel.author}</b><button className="btn btn-g btn-sm" onClick={() => { dl.current?.abort(); setSel(null); }}>Close</button></div>
          <div className="note">{[`${Math.round(sel.dur)}s`, `${sel.w}×${sel.h}`].join(' · ')}</div>
          <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-o btn-sm" disabled={!!blocked || p !== null} title={blocked ?? undefined} onClick={() => use(sel)}>Use on shot</button>
            <a className="btn btn-g btn-sm" href={sel.page} target="_blank" rel="noopener noreferrer">Open on {SRC[sel.src]}</a>
          </div>
          {blocked && <div className="note">{blocked}</div>}
          {p !== null && (
            <div><div className="bar"><i style={{ width: `${Math.round(p * 100)}%` }} /></div>
              <button className="btn btn-g btn-sm" style={{ marginTop: 6 }} onClick={() => dl.current?.abort()}>Cancel</button></div>
          )}
          {err && <div className="note">{err}</div>}
          {cors && <div className="note">This clip can't be downloaded here — <a href={sel.page} target="_blank" rel="noopener noreferrer">Open on {SRC[sel.src]}</a></div>}
        </div>
      )}
      <div className="lscroll" ref={box} onScroll={onScroll}>
        {items.length === 0 ? (busy ? <div className="note">Searching…</div> : (
          <section className="lib-start">
            {note && <p className="note" role="status">{note}</p>}
            <h2>Find free clips for your video</h2>
            <p className="note">Pick a topic, or search for what you say in the video. A clip you like goes straight on a shot.</p>
            <div className="ideas">{IDEAS.map((x) => <button key={x} type="button" onClick={() => { setQ(x); void go(orient, x); }}>{x}</button>)}</div>
          </section>
        )) : (
          <div style={{ paddingTop: r.padTop, paddingBottom: r.padBottom }}>
            <div className="lvgrid wide" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridAutoRows: ROW_H - GAP }}>
              {items.slice(r.from, r.to).map((x) => <Cell key={x.src + x.id} it={x} on={sel?.id === x.id && sel.src === x.src} onOpen={() => open(x)} />)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
