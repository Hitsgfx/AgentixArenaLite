import { useEffect, useRef, useState } from 'react';
import type { Plan } from '../../lib/director';
import { CLAUDE_SENDS, claudeState, loadKit, type ClaudeState } from '../../lib/claudeedit';
import { MorphGroup } from '../../components/Morph';

interface Props {
  plan?: Plan;
  /** Smart AI edit: the app reads the script and draws the graphics itself. Returns what to tell the user. */
  onSmart: () => Promise<string>;
  /** Claude edit, or with a wish: a change to it. */
  onClaude: (wish?: string) => Promise<string>;
  /** What Claude edit is doing; empty when it rests. */
  step: string; onStop: () => void;
  /** Remember a wish for this template. */
  onTeach: (text: string) => Promise<void>;
  onLoad: (files: File[]) => Promise<string>; onRemove: () => void; onScript: () => void;
}

/** Style → Who edits: Smart AI edit makes the scenes here and now; Claude plans them online, or, where that is not set up, writes a plan file by hand. */
export default function PlanCard({ plan, onSmart, onClaude, step, onStop, onTeach, onLoad, onRemove, onScript }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [who, setWho] = useState<'smart' | 'claude'>(plan && plan.by !== 'smart' ? 'claude' : 'smart');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [state, setState] = useState<ClaudeState | null>(null);
  const [wish, setWish] = useState('');
  const [keep, setKeep] = useState(false);
  useEffect(() => { if (who === 'claude' && !busy) void claudeState().then(setState); }, [who, busy]);
  const run = async (f: () => Promise<string>) => {
    setBusy(true); setErr(''); setNote('');
    try { setNote(await f()); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const change = () => run(async () => {
    const text = wish.trim(), said = await onClaude(text);
    if (keep) await onTeach(text);
    setWish(''); setKeep(false);
    return said + (keep ? ' Remembered for this template.' : '');
  });
  const kitInput = useRef<HTMLInputElement>(null);
  const mine = !!plan && (plan.by === 'smart') === (who === 'smart'), claude = plan?.claude, live = who === 'claude' && !!state?.ready;
  return (
    <div className="card">
      <div className="card-h"><div className="card-t">Who edits</div></div>
      <MorphGroup className="seg" value={who} onChange={(v) => { setWho(v as typeof who); setNote(''); setErr(''); }} options={[{ id: 'smart', label: 'Smart AI edit' }, { id: 'claude', label: 'Claude' }]} />
      <div className="note" style={{ marginTop: 8 }}>
        {mine ? <>In use: <b>{plan.name}</b> · {plan.scenes.length} scenes</>
          : who === 'smart' ? 'The app reads your script and draws motion graphics for it, in your template\'s colours. Works right away.'
          : live ? 'Claude reads your script and plans every scene for this template. The app checks it and sends back what is wrong.'
          : state ? <>{state.why} Until then: save the script, send it to Claude, and load the plan it writes.</>
          : 'Save the script, send it to Claude, then load the plan it writes: choose plan.json and its pictures together.'}
      </div>
      <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        {who === 'smart' ? <button className={'btn btn-sm ' + (mine ? 'btn-g' : 'btn-o')} disabled={busy} onClick={() => void run(onSmart)}>{busy ? 'Reading…' : mine ? 'Make it again' : 'Use Smart AI edit'}</button>
          : live ? <button className={'btn btn-sm ' + (claude ? 'btn-g' : 'btn-o')} disabled={busy} onClick={() => void run(() => onClaude())}>{busy ? 'Editing…' : claude ? 'Edit again' : 'Edit with Claude'}</button>
          : <>
            <button className="btn btn-g btn-sm" onClick={onScript} title="Every word with its time, for writing a plan">Save script</button>
            <button className={'btn btn-sm ' + (mine ? 'btn-g' : 'btn-o')} disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Loading…' : mine ? 'Load another' : 'Load plan'}</button>
          </>}
        {step ? <button className="btn btn-g btn-sm" onClick={onStop}>Stop</button>
          : plan && <button className="btn btn-g btn-sm" onClick={() => { setNote(''); onRemove(); }} title="The template's own layouts, without a scene plan">Back to automatic shots</button>}
      </div>
      {step && <div className="note" role="status" style={{ marginTop: 6 }}>{step}…</div>}
      {live && claude && !step && (
        <form style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); if (wish.trim()) void change(); }}>
          <input className="input" style={{ width: '100%' }} aria-label="Tell Claude what to change" placeholder="Tell Claude what to change" maxLength={300} value={wish} disabled={busy} onChange={(e) => setWish(e.target.value)} />
          {wish.trim() && (
            <div className="row" style={{ gap: 10, marginTop: 6, flexWrap: 'wrap' }}>
              <button className="btn btn-o btn-sm" disabled={busy}>Change it</button>
              <label className="note row" style={{ gap: 6 }}><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Remember this for this template</label>
            </div>
          )}
        </form>
      )}
      {note && <div className="note" style={{ marginTop: 6 }}>{note}</div>}
      {live && claude?.missing && !step && <div className="hint">Would have helped: {claude.missing}</div>}
      {live && <div className="hint">{CLAUDE_SENDS} About ${state.spent.toFixed(2)} of ${state.limit} used this month.</div>}
      {who === 'claude' && state?.kit !== undefined && !step && <button className="btn btn-g btn-sm" style={{ marginTop: 8 }} disabled={busy} onClick={() => kitInput.current?.click()}>{state.kit ? 'Update Claude\'s instructions' : 'Load Claude\'s instructions'}</button>}
      {err && <div className="err" role="alert">{err}</div>}
      <input ref={kitInput} type="file" accept=".json" hidden aria-label="Claude's instructions file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(async () => { await loadKit(f); return 'Claude\'s instructions are loaded.'; }); }} />
      <input ref={input} type="file" multiple accept=".json,image/*" hidden aria-label="Scene plan files" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void run(() => onLoad(f)); }} />
    </div>
  );
}
