import { useRef, useState } from 'react';
import type { Plan } from '../../lib/director';
import { MorphGroup } from '../../components/Morph';

interface Props {
  plan?: Plan;
  /** Smart AI edit: the app reads the script and draws the graphics itself. Returns what to tell the user. */
  onSmart: () => Promise<string>;
  onLoad: (files: File[]) => Promise<string>; onRemove: () => void; onScript: () => void;
}

/** Style → Who edits: Smart AI edit makes the scenes here and now; Claude writes a plan from the script file, which is then loaded. */
export default function PlanCard({ plan, onSmart, onLoad, onRemove, onScript }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [who, setWho] = useState<'smart' | 'claude'>(plan && plan.by !== 'smart' ? 'claude' : 'smart');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const run = async (f: () => Promise<string>) => {
    setBusy(true); setErr(''); setNote('');
    try { setNote(await f()); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const mine = !!plan && (plan.by === 'smart') === (who === 'smart');
  return (
    <div className="card">
      <div className="card-h"><div className="card-t">Who edits</div></div>
      <MorphGroup className="seg" value={who} onChange={(v) => { setWho(v as typeof who); setNote(''); setErr(''); }} options={[{ id: 'smart', label: 'Smart AI edit' }, { id: 'claude', label: 'Claude' }]} />
      <div className="note" style={{ marginTop: 8 }}>
        {mine ? <>In use: <b>{plan.name}</b> · {plan.scenes.length} scenes</>
          : who === 'smart' ? 'The app reads your script and draws motion graphics for it, in your template\'s colours. Works right away.'
          : 'Save the script, send it to Claude, then load the plan it writes: choose plan.json and its pictures together.'}
      </div>
      <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        {who === 'smart' ? <button className={'btn btn-sm ' + (mine ? 'btn-g' : 'btn-o')} disabled={busy} onClick={() => void run(onSmart)}>{busy ? 'Reading…' : mine ? 'Make it again' : 'Use Smart AI edit'}</button> : <>
          <button className="btn btn-g btn-sm" onClick={onScript} title="Every word with its time, for writing a plan">Save script</button>
          <button className={'btn btn-sm ' + (mine ? 'btn-g' : 'btn-o')} disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Loading…' : mine ? 'Load another' : 'Load plan'}</button>
        </>}
        {plan && <button className="btn btn-g btn-sm" onClick={() => { setNote(''); onRemove(); }} title="The template's own layouts, without a scene plan">Back to automatic shots</button>}
      </div>
      {note && <div className="note" style={{ marginTop: 6 }}>{note}</div>}
      {err && <div className="err" role="alert">{err}</div>}
      <input ref={input} type="file" multiple accept=".json,image/*" hidden aria-label="Scene plan files" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; if (f.length) void run(() => onLoad(f)); }} />
    </div>
  );
}
