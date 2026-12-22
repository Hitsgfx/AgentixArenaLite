import { useEffect, useRef, useState } from 'react';
import { CAPTION_STYLES, type CaptionStyleId, type Pack } from '../../lib/packs';
import { renderDemo } from '../../lib/render';
import { outToSrc, type Edit, type Word } from '../../lib/style';
import { anchoredTime, type Timeline } from '../../lib/tracks';
import { buildSrt, download } from '../../lib/export';
import { parseSubs, buildVtt, buildTxt, addCaptionAt, importCues, splitCaption, mergeCaptions, setCaption } from '../../lib/subs';
import { creativeItems, withCreative, hasCreative } from '../../lib/creative';

interface Props {
  /** The render edit: its caps are what's on screen (hand captions included), so exports use it. */
  edit: Edit;
  /** The synced timeline (or the default one before the first change): caption items and their ids. */
  tl: Timeline;
  /** project.capStyle: 'auto' follows the preset's own style. */
  pack: Pack; capStyle: CaptionStyleId | 'auto'; now: number; name: string;
  /** project.seed and project.face: where creative subtitles go. */
  seed: number; face: { x: number; y: number };
  onStyle: (id: CaptionStyleId | 'auto') => void;
  /** One undo step: Create runs f inside withTimeline. */
  onOp: (f: (tl: Timeline) => Timeline) => void;
  onSeek: (t: number) => void;
  toast: (m: string) => void;
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
const textOf = (ws: Word[]) => ws.map((w) => w.w.trim()).join(' ');

function StyleChip({ pack, id, on, name, onClick }: { pack: Pack; id: CaptionStyleId; on: boolean; name: string; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    document.fonts.ready.then(() => { const c = ref.current; if (live && c) renderDemo(c.getContext('2d')!, c.width, c.height, pack, 1.6, id, true); });
    return () => { live = false; };
  }, [pack, id]);
  return (
    <button className={'capchip' + (on ? ' on' : '')} onClick={onClick} title={name}>
      <canvas ref={ref} width={120} height={150} style={{ width: '100%', borderRadius: 6 }} />
      <b>{name}</b>
    </button>
  );
}

export default function SubtitlesPanel({ edit, tl, pack, capStyle, now, name, seed, face, onStyle, onOp, onSeek, toast }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const capTracks = tl.tracks.filter((t) => t.kind === 'caption');
  const rows = capTracks.filter((t) => !t.hidden && !t.muted).flatMap((t) => t.items).flatMap((it) => {
    const r = it.anchor ? anchoredTime(tl, it.anchor) : { start: it.start, end: it.end };
    return r ? [{ it, ...r, words: (it.props.words as Word[] | undefined) ?? [] }] : [];
  }).sort((a, b) => a.start - b.start);
  // The clicked caption, else the latest one under the playhead (a caption just added there wins).
  const cur = rows.find((r) => r.it.id === selId) ?? [...rows].reverse().find((r) => now >= r.start && now < r.end);
  const next = cur && rows[rows.indexOf(cur) + 1];
  const set = (patch: { text?: string; start?: number; end?: number }) => {
    if (!cur) return;
    if ((patch.end ?? cur.end) - (patch.start ?? cur.start) < 1 / 30) { toast('End must be after Start.'); return; }
    if (patch.text != null && !patch.text.trim()) { toast('A caption needs some text.'); return; }
    onOp((t) => setCaption(t, cur.it.id, patch, edit.segs));
  };
  const splitAt = () => {
    if (!cur) return;
    const src = outToSrc(edit.segs, now), k = cur.words.findIndex((w) => w.s >= src - 1e-6);
    onOp((t) => splitCaption(t, cur.it.id, k > 0 ? k : Math.floor(cur.words.length / 2)));
  };
  const onFile = async (f: File) => {
    const cues = parseSubs(await f.text());
    if (!cues.length) { toast('No captions found in that file. Use an SRT or VTT file.'); return; }
    if (!cues.some((c) => c.start < edit.duration)) { toast('Every caption in that file starts after the video ends.'); return; }
    onOp((t) => importCues(t, cues, edit.segs));
    setSelId(null);
    toast(`Imported ${cues.length} captions. Your other caption tracks are hidden: turn them back on below.`);
  };
  const creativeOn = hasCreative(tl);
  const setCreative = (on: boolean) => {
    if (!on) { onOp((t) => withCreative(t, null)); return; }
    const items = creativeItems(edit, seed, face);
    if (!items.length) { toast('No shot is long enough for creative subtitles: they need 2 s or more with the speaker full frame.'); return; }
    onOp((t) => withCreative(t, items));
  };
  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); };

  return (
    <>
      <div className="card">
        <div className="card-h"><div className="card-t">Caption style</div></div>
        <div className="capgrid">
          <StyleChip pack={pack} id={pack.capStyle} name="Preset" on={capStyle === 'auto'} onClick={() => onStyle('auto')} />
          {CAPTION_STYLES.map((c) => <StyleChip key={c.id} pack={pack} id={c.id} name={c.name} on={capStyle === c.id} onClick={() => onStyle(c.id)} />)}
        </div>
      </div>

      <div className="card">
        <div className="card-h"><div className="card-t">Subtitles</div><div className="card-n">{edit.caps.length} lines</div></div>
        <button className="btn btn-o btn-sm w100" onClick={() => { setSelId(null); onOp((t) => addCaptionAt(t, now, 'New caption', edit.segs)); }}>Add caption at playhead</button>
        <div className="grid2" style={{ marginTop: 8 }}>
          <button className="btn btn-g btn-sm" onClick={() => download(buildSrt(edit), `${name}.srt`, 'text/plain')}>Export SRT</button>
          <button className="btn btn-g btn-sm" onClick={() => download(buildVtt(edit), `${name}.vtt`, 'text/vtt')}>Export VTT</button>
          <button className="btn btn-g btn-sm" onClick={() => download(buildTxt(edit), `${name}.txt`, 'text/plain')}>Export TXT</button>
          <button className="btn btn-g btn-sm" onClick={() => fileRef.current?.click()}>Import SRT or VTT</button>
        </div>
        <label className="row" style={{ gap: 6, marginTop: 8 }}>
          <input type="checkbox" checked={creativeOn} onChange={(e) => setCreative(e.target.checked)} />
          Creative subtitles
        </label>
        <div className="hint" style={{ marginTop: 2 }}>Key phrases placed around the frame, away from the face, on a "Creative" text track.</div>
        <input ref={fileRef} type="file" accept=".srt,.vtt,text/vtt,application/x-subrip" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
        {capTracks.length > 1 && (
          <div className="hint">
            {capTracks.map((t, i) => (
              <label key={i} className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={!t.hidden} onChange={() => onOp((x) => {
                  let n = -1; // caption tracks by position: the default timeline's track ids are new each time
                  return { ...x, tracks: x.tracks.map((y) => (y.kind === 'caption' && ++n === i ? { ...y, hidden: !y.hidden } : y)) };
                })} />
                {t.name}
              </label>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-h"><div className="card-t">Edit caption</div>{cur && <div className="card-n">{fmt(cur.start)}–{fmt(cur.end)}</div>}</div>
        {cur ? (
          <>
            <input key={cur.it.id} className="input" style={{ width: '100%', height: 36 }} defaultValue={textOf(cur.words)} aria-label="Caption text"
              onBlur={(e) => { if (e.target.value !== e.target.defaultValue) set({ text: e.target.value }); }} onKeyDown={blurOnEnter} />
            <div className="grid2" style={{ marginTop: 8 }}>
              {(['start', 'end'] as const).map((k) => (
                <label key={k} className="hint" style={{ marginTop: 0 }}>{k === 'start' ? 'Start (s)' : 'End (s)'}
                  <input key={cur.it.id + cur[k]} className="input" style={{ width: '100%', height: 32 }} type="number" step={0.05} min={0} max={edit.duration} defaultValue={cur[k].toFixed(2)}
                    onBlur={(e) => { const v = +e.target.value; if (Number.isFinite(v) && Math.abs(v - cur[k]) > 1e-3) set({ [k]: v }); }} onKeyDown={blurOnEnter} />
                </label>
              ))}
            </div>
            <div className="grid2" style={{ marginTop: 8 }}>
              <button className="btn btn-g btn-sm" disabled={cur.words.length < 2} onClick={splitAt} title="Split at the word under the playhead">Split at playhead</button>
              <button className="btn btn-g btn-sm" disabled={!next} onClick={() => next && onOp((t) => mergeCaptions(t, cur.it.id, next.it.id))}>Merge with next</button>
            </div>
          </>
        ) : <div className="hint">Play to a caption or pick one below to edit its text and timing.</div>}
        <div className="caps" style={{ marginTop: 10 }}>
          {rows.map((r) => (
            <div key={r.it.id} className={'cap' + (r === cur ? ' now' : '')} onClick={() => { setSelId(r.it.id); onSeek(r.start + 0.01); }} style={{ cursor: 'pointer' }}>
              <span>{fmt(r.start)}</span><span style={{ color: 'var(--ink)' }}>{textOf(r.words)}</span>
            </div>
          ))}
        </div>
        <div className="hint">Adding, editing or importing here makes the captions hand-made: from then on, fix them here (the Captions tab edits the transcript).</div>
      </div>
    </>
  );
}
