import { useMemo, useState } from 'react';
import type { Word } from '../lib/style';
import { compareScript, replaceWords, suspects, type Suspect } from '../lib/wordcheck';

interface Props {
  words: Word[];
  /** The corrected words. The caller refreshes captions and graphics. */
  onWords: (words: Word[]) => void;
  /** Jump to a word, to listen to it. */
  onSeek?: (srcT: number) => void;
}
const keyOf = (s: Suspect, words: Word[]) => `${words[s.i]?.s}:${s.heard}`;

/** Check words: what the transcription may have misheard. One fix here changes the captions and the graphics. */
export default function CheckWords({ words, onWords, onSeek }: Props) {
  const [script, setScript] = useState('');
  const [used, setUsed] = useState(''); // the script being compared
  const [ok, setOk] = useState<Set<string>>(new Set()); // "Keep" pressed
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<number | null>(null); // a word being changed by hand
  const diff = useMemo(() => (used ? compareScript(words, used) : []), [words, used]);
  const list = useMemo(() => {
    const own = diff ?? [], rest = suspects(words).filter((s) => !own.some((d) => d.i < s.i + s.n && s.i < d.i + d.n)); // the real script knows better
    return [...own, ...(used && diff ? [] : rest)].filter((s) => !ok.has(keyOf(s, words))).sort((a, b) => a.i - b.i);
  }, [words, diff, used, ok]);
  const flagged = new Set(list.flatMap((s) => Array.from({ length: s.n }, (_, k) => s.i + k)));
  const fix = (s: Suspect, to: string) => { setEdit(null); onWords(replaceWords(words, s.i, s.n, to)); };
  const fixAll = () => { let w = words; for (const s of [...list].reverse()) w = replaceWords(w, s.i, s.n, typed[keyOf(s, words)] ?? s.guess); onWords(w); };
  return (
    <div className="card">
      <div className="card-h"><div className="card-t">Check words</div><div className="card-n">{list.length ? `${list.length} to check` : 'Nothing to check'}</div></div>
      {list.map((s) => {
        const k = keyOf(s, words), to = typed[k] ?? s.guess;
        return (
          <form key={k} className="wfix" onSubmit={(e) => { e.preventDefault(); fix(s, to); }}>
            <div><button type="button" className="linkbtn" disabled={!onSeek} onClick={() => onSeek?.(words[s.i].s)} title={onSeek ? 'Hear it' : undefined}>{s.heard}</button> → <input value={to} placeholder="nothing (take it out)" aria-label={`Correct word for ${s.heard}`} onChange={(e) => setTyped((t) => ({ ...t, [k]: e.target.value }))} /></div>
            <div className="note">{s.why}</div>
            <div className="row" style={{ gap: 6 }}><button className="btn btn-o btn-sm">Fix</button><button type="button" className="btn btn-g btn-sm" onClick={() => setOk((o) => new Set(o).add(k))}>Keep “{s.heard}”</button></div>
          </form>
        );
      })}
      {list.length > 1 && <button className="btn btn-g btn-sm" onClick={fixAll}>Fix all {list.length}</button>}
      <details className="wmore">
        <summary>Compare with your script (catches the most)</summary>
        <textarea rows={4} value={script} placeholder="Paste the real script here" aria-label="Your script" onChange={(e) => setScript(e.target.value)} />
        <div className="row" style={{ gap: 6 }}><button className="btn btn-o btn-sm" disabled={!script.trim()} onClick={() => { setOk(new Set()); setUsed(script); }}>Compare</button>{used && <button className="btn btn-g btn-sm" onClick={() => setUsed('')}>Stop comparing</button>}</div>
        {used && diff === null && <div className="err" role="alert">This script is for another video: most of its words are not in this one.</div>}
        {used && diff?.length === 0 && <div className="note">Every word matches your script.</div>}
      </details>
      <details className="wmore">
        <summary>All words (click one to change it)</summary>
        <div className="wall">
          {words.map((w, i) => (edit === i
            ? <input key={i} autoFocus defaultValue={w.w.trim()} aria-label={`Change ${w.w.trim()}`} style={{ width: `${Math.max(6, w.w.length + 2)}ch` }}
                onBlur={() => setEdit(null)} onKeyDown={(e) => { if (e.key === 'Escape') setEdit(null); if (e.key === 'Enter') { e.preventDefault(); fix({ i, n: 1, heard: w.w, guess: '', why: '' }, e.currentTarget.value); } }} />
            : <button key={i} type="button" className={flagged.has(i) ? 'on' : ''} onClick={() => { setEdit(i); onSeek?.(w.s); }}>{w.w.trim()}</button>))}
        </div>
      </details>
      <div className="hint">Rules find the common mistakes, not every one. Captions and graphics both follow your fix.</div>
    </div>
  );
}
