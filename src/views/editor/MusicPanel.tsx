import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../../components/Icon';
import { MUSIC_CATS, TRACKS, SFX, renderLoop, renderSfx, playPreview, stopPreview, decodeMusic, normalize, type SfxId, type Track } from '../../lib/sound';
import { loadIndex, cachedIndex, fetchAsset } from '../../lib/drive';
import { facets, type LibRow } from '../../lib/libindex';
import { cachedPeaks } from '../../lib/waveform';
import { tooBig } from '../../lib/musicadd';
import type { Item } from '../../lib/tracks';

type Asset = NonNullable<Item['asset']>;
interface Props {
  onAddMusic: (asset: Asset, name: string, size?: number) => void;
  onAddSfx: (asset: Asset, name: string, len: number, size?: number) => void;
  toast: (m: string) => void;
}
interface Row { key: string; name: string; note: string; meta: string; mood: string; hay: string; gen?: Track; fx?: SfxId; drive?: LibRow }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const mmss = (s: number | null) => (s == null ? '' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
const BIG = 'That file is over 50 MB. Pick a smaller one.';

// One peak job at a time, so opening the tab doesn't start every render or download at once.
let queue: Promise<unknown> = Promise.resolve();
const serial = <T,>(f: () => Promise<T>): Promise<T> => { const r = queue.then(f); queue = r.catch(() => {}); return r; };

/** A row's waveform, worked out when the row scrolls into view (cached in IndexedDB by cachedPeaks). */
function Wave({ k, get }: { k: string; get: () => Promise<AudioBuffer> }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    let dead = false;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      serial(() => (dead ? Promise.resolve(null) : cachedPeaks(k, get))).then((p) => {
        const g = c.getContext('2d');
        if (dead || !p || !g) return;
        const W = c.width, H = c.height, top = Math.max(...p) || 1, w = W / p.length;
        g.clearRect(0, 0, W, H);
        g.fillStyle = getComputedStyle(c).color;
        p.forEach((v, i) => { const h = Math.max(1, (v / top) * H); g.fillRect(i * w, (H - h) / 2, Math.max(1, w - 1), h); });
      }).catch(() => {});
    });
    io.observe(c);
    return () => { dead = true; io.disconnect(); };
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={128} height={24} style={{ width: 64, height: 24, flex: 'none', color: 'var(--mute)' }} aria-hidden="true" />;
}

// The waveform path passes cache false: its peaks are cached, the file need not be (playback keeps the library cache).
const driveBuf = async (r: LibRow, sr: number, cache?: false) => decodeMusic(await fetchAsset(r.id, { cache }), sr);

/** Music + SFX library: generated tracks and effects, plus Drive rows when Drive is connected. "+" puts a real item on the timeline. */
export default function MusicPanel({ onAddMusic, onAddSfx, toast }: Props) {
  const [tab, setTab] = useState<'music' | 'sfx'>('music');
  const [text, setText] = useState('');
  const [mood, setMood] = useState('');
  const [rows, setRows] = useState<LibRow[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  // No keys / not connected: loadIndex gives no rows, so only the generated tracks and effects show.
  useEffect(() => { let dead = false; cachedIndex().then((c) => { if (c && !dead) setRows(c); }); loadIndex().then((r) => { if (!dead && r.state === 'ok') setRows(r.rows); }).catch(() => {}); return () => { dead = true; }; }, []);
  useEffect(() => () => stopPreview(), []);

  const all = useMemo<Row[]>(() => {
    const d = (r: LibRow): Row => ({ key: 'd:' + r.id, name: r.name, note: [r.mood, r.subject.split(';')[0]].filter(Boolean).join(' · ') || 'Team Drive', meta: mmss(r.duration_s), mood: norm(r.mood), hay: `${r.name} ${r.subject} ${r.mood} ${r.folder_path}`, drive: r });
    return tab === 'music'
      ? [...TRACKS.map((t) => ({ key: 'g:' + t.id, name: t.name, note: t.note, meta: `${t.bpm} BPM`, mood: norm(t.cat), hay: `${t.name} ${t.note} ${t.cat}`, gen: t })), ...rows.filter((r) => r.tab === 'music').map(d)]
      : [...SFX.map((x) => ({ key: 'x:' + x.id, name: x.name, note: x.note, meta: '', mood: '', hay: `${x.name} ${x.note}`, fx: x.id })), ...rows.filter((r) => r.tab === 'sfx').map(d)];
  }, [tab, rows]);
  const moods = useMemo(() => {
    const out = MUSIC_CATS.map((c) => ({ key: norm(c.id), name: c.name }));
    for (const m of facets(rows, 'music').mood) if (!out.some((o) => o.key === norm(m))) out.push({ key: norm(m), name: m });
    return out;
  }, [rows]);
  const list = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((r) => (tab === 'sfx' || !mood || r.mood === mood) && words.every((w) => r.hay.toLowerCase().includes(w)));
  }, [all, text, mood, tab]);

  const play = async (r: Row) => {
    if (playing === r.key) { stopPreview(); setPlaying(null); return; }
    if (r.drive && tooBig(r.drive.size)) { toast(BIG); return; }
    stopPreview();
    setLoading(r.key);
    try {
      const make = async (): Promise<[AudioBuffer, number, number]> => {
        if (r.gen) return [(await renderLoop(r.gen, 48000)).buf, 15, 1.7];
        if (r.fx) return [(await renderSfx(r.fx, 48000)).buf, 1.2, 1.4];
        const b = await driveBuf(r.drive!, 48000);
        if (tab === 'sfx') return [b, 10, 1];
        normalize(b, b.length, -20); // the level the timeline bed gives Drive music
        return [b, 30, 1.7];
      };
      const [buf, secs, level] = await make();
      setLoading(null);
      setPlaying(r.key);
      await playPreview(buf, secs, level, () => setPlaying((p) => (p === r.key ? null : p)));
    } catch { setLoading(null); setPlaying(null); toast('Could not play that file.'); }
  };
  const add = (r: Row) => {
    const d = r.drive;
    if (d && tooBig(d.size)) { toast(BIG); return; }
    const size = d?.size ?? undefined;
    if (r.gen) onAddMusic({ kind: 'gen', id: r.gen.id }, r.name);
    else if (r.fx) onAddSfx({ kind: 'gen', id: r.fx }, r.name, 0.5);
    else if (tab === 'music') onAddMusic({ kind: 'drive', id: d!.id }, r.name, size);
    else onAddSfx({ kind: 'drive', id: d!.id }, r.name, d!.duration_s ?? 1, size);
  };
  const waveOf = (r: Row) => (r.gen
    ? <Wave k={`gen:${r.gen.id}@48000`} get={() => renderLoop(r.gen!, 48000).then((l) => l.buf)} />
    : r.drive && r.drive.size != null && !tooBig(r.drive.size) && tab === 'music' ? <Wave k={`${r.drive.id}:${r.drive.size}`} get={() => driveBuf(r.drive!, 8000, false)} /> : null); // unknown size: no download just for peaks

  return (
    <div className="card">
      <div className="card-h">
        <div className="card-t row"><Icon name="music" size={16} /> Add to the timeline</div>
        <div className="seg small">
          <button className={tab === 'music' ? 'on' : ''} onClick={() => setTab('music')}>Music</button>
          <button className={tab === 'sfx' ? 'on' : ''} onClick={() => setTab('sfx')}>SFX</button>
        </div>
      </div>
      <input className="input" style={{ width: '100%', marginBottom: 8 }} placeholder="Search" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search music and effects" />
      {tab === 'music' && (
        <div className="cats" aria-label="Mood">
          {moods.map((m) => <button key={m.key} className={mood === m.key ? 'on' : ''} onClick={() => setMood((x) => (x === m.key ? '' : m.key))}>{m.name}</button>)}
        </div>
      )}
      <div className="trks" style={{ maxHeight: 360, overflowY: 'auto' }}>
        {list.length === 0 ? <div className="note">Nothing matches.</div> : list.map((r) => (
          <div key={r.key} className="trk" style={{ cursor: 'default' }}>
            <button className="trk-p" onClick={() => play(r)} aria-label={`Preview ${r.name}`}>{loading === r.key ? <span className="spin sm" /> : <Icon name={playing === r.key ? 'pause' : 'playTri'} size={13} />}</button>
            <div className="trk-b"><b>{r.name}</b><span>{r.note}</span></div>
            {waveOf(r)}
            {r.meta && <span className="trk-m">{r.meta}</span>}
            <button className="trk-x" onClick={() => add(r)} aria-label={`Add ${r.name} to the timeline`} title={tab === 'music' ? 'Add as the music, from the start' : 'Add at the playhead'} style={{ fontSize: 18, fontWeight: 600 }}>+</button>
          </div>
        ))}
      </div>
      <div className="hint">{tab === 'music' ? '+ puts the track under the whole video, in place of the automatic music and any earlier + track.' : '+ drops the effect at the playhead.'}</div>
    </div>
  );
}
