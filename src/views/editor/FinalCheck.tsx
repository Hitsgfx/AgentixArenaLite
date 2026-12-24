import { useEffect, useMemo, useRef, useState } from 'react';
import type { Edit } from '../../lib/style';
import { markKey, namesIn, type Mark } from '../../lib/finalcheck';
import { runCheck, type CheckInput, type Picture } from '../../lib/storyboard';
import { fmtLen } from '../../lib/prepare';
import { openFrom } from '../../components/Morph';
import type { Word } from '../../lib/style';

interface Props {
  input: CheckInput; edit: Edit; words: Word[];
  /** "Fine" was pressed on these (markKey). */
  fine: string[]; onFine: (key: string) => void;
  onSeek: (t: number) => void; onExport: () => void; onClose: () => void;
  /** Every place this name is said, spelled right. */
  onName: (from: string, to: string) => void;
  /** Smart AI edit only: this shot back to the speaker. */
  onSpeaker?: (key: string) => void;
  /** Smart AI edit only: the graphics written again from the words. */
  onRewrite?: () => void;
}

/** Final check: a picture of every shot with likely mistakes marked, before export. It never changes the video by itself and never blocks an export. */
export default function FinalCheck({ input, edit, words, fine, onFine, onSeek, onExport, onClose, onName, onSpeaker, onRewrite }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pics, setPics] = useState<Record<number, Picture>>({});
  const [marks, setMarks] = useState<Mark[] | null>(null); // null = still checking
  const [err, setErr] = useState('');
  const [name, setName] = useState<string | null>(null); // the name being spelled right
  useEffect(() => { if (ref.current) openFrom(ref.current); }, []);
  useEffect(() => {
    const ac = new AbortController();
    setMarks(null); setErr('');
    runCheck(input, (p) => { if (!ac.signal.aborted) setPics((x) => ({ ...x, [p.shot]: p })); }, ac.signal)
      .then((m) => { if (!ac.signal.aborted) setMarks(m); }, (e) => { if (!ac.signal.aborted) { setErr(e?.message ?? String(e)); setMarks([]); } });
    return () => ac.abort();
  }, [edit]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => namesIn(words), [words]);
  const open = (marks ?? []).filter((m) => !fine.includes(markKey(m, edit)));
  const marked = new Set(open.map((m) => m.shot));
  const close = () => ref.current?.close();
  const show = (t: number) => { close(); onSeek(t); };
  const done = Object.keys(pics).length;

  return (
    <dialog ref={ref} className="start check" onClose={onClose} aria-labelledby="check-h">
      <div className="start-head">
        <div>
          <h1 className="h1" id="check-h">Final check</h1>
          <p className="note" role="status">{marks === null ? `Checking ${Math.min(done, edit.shots.length)} of ${edit.shots.length} shots…` : `${edit.shots.length} shots · ${open.length ? `${open.length} to look at` : err ? 'not finished' : 'nothing marked, so just look over the pictures'}`}</p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-g btn-sm" onClick={close}>Back to editor</button>
          <button className="btn btn-o btn-sm" onClick={() => { close(); onExport(); }}>Export MP4</button>
        </div>
      </div>
      {err && <div className="err" role="alert">The check could not finish: {err} You can still export.</div>}
      {open.length > 0 && (
        <section aria-labelledby="check-first">
          <h2 className="card-t" id="check-first">To look at first</h2>
          <ul className="check-marks">
            {open.map((m) => {
              const s = edit.shots[m.shot], k = markKey(m, edit);
              return (
                <li key={k}>
                  <span className="check-n">Shot {m.shot + 1} · {fmtLen(s.outS)}</span>
                  <b>{m.text}</b>
                  <span className="row" style={{ gap: 6 }}>
                    <button className="btn btn-o btn-sm" onClick={() => show(m.t)}>Show me</button>
                    {m.kind === 'number' && onRewrite && <button className="btn btn-g btn-sm" onClick={onRewrite} title="Writes the graphics again from the words">Fix number</button>}
                    {onSpeaker && s.scene?.on === 'page' && ['number', 'title', 'slow'].includes(m.kind) && <button className="btn btn-g btn-sm" onClick={() => onSpeaker(s.key)}>Show speaker instead</button>}
                    <button className="btn btn-g btn-sm" onClick={() => onFine(k)} aria-label={`Fine: ${m.text}`}>Fine</button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {names.length > 0 && (
        <section aria-labelledby="check-names">
          <h2 className="card-t" id="check-names">Names and codes: spelled right?</h2>
          <div className="chips">
            {names.map((n) => (name === n.name
              ? <form key={n.name} className="row" style={{ gap: 6 }} onSubmit={(e) => { e.preventDefault(); const to = String(new FormData(e.currentTarget).get('to') ?? '').trim(); setName(null); if (to && to !== n.name) onName(n.name, to); }}>
                <input className="input" name="to" autoFocus defaultValue={n.name} aria-label={`Correct spelling of ${n.name}`} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setName(null); } }} />
                <button className="btn btn-o btn-sm">Fix</button>
              </form>
              : <button key={n.name} className="chip" onClick={() => setName(n.name)} title="Click to change the spelling everywhere">{n.name}</button>))}
          </div>
        </section>
      )}
      <section aria-labelledby="check-all">
        <h2 className="card-t" id="check-all">Every shot: read the words, click a wrong one</h2>
        <div className={'check-grid' + (input.W > input.H ? ' wide' : '')}>
          {edit.shots.map((s, i) => (
            <button key={s.key} className={'check-pic' + (marked.has(i) ? ' on' : '')} onClick={() => show(pics[i]?.t ?? s.outS)} aria-label={`Shot ${i + 1} at ${fmtLen(s.outS)}${marked.has(i) ? ', marked' : ''}: open in the editor`}>
              <span className="check-img" style={{ aspectRatio: `${input.W} / ${input.H}` }}>{pics[i] && <img src={pics[i].url} alt="" />}</span>
              <span className="check-cap"><b>{i + 1}</b> {fmtLen(s.outS)}{marked.has(i) && <em>Look</em>}</span>
            </button>
          ))}
        </div>
      </section>
    </dialog>
  );
}
