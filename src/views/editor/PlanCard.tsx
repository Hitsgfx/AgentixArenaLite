import { useRef, useState } from 'react';
import type { Plan } from '../../lib/director';

/** Style → Scene plan: load a plan the Director wrote for this script, or go back to the automatic shots. */
export default function PlanCard({ plan, onLoad, onRemove, onScript }: { plan?: Plan; onScript: () => void; onLoad: (files: File[]) => Promise<string>; onRemove: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const load = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true); setErr(''); setNote('');
    try { setNote(await onLoad(files)); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="card">
      <div className="card-h">
        <div className="card-t">Scene plan</div>
        <div className="row" style={{ gap: 6 }}>
        <button className="btn btn-g btn-sm" onClick={onScript} title="Every word with its time, for writing a plan">Save script</button>
        <button className="btn btn-g btn-sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Loading…' : plan ? 'Load another' : 'Load plan'}</button>
        </div>
      </div>
      <div className="note">{plan ? <><b>{plan.name}</b> · {plan.scenes.length} scenes</> : 'A plan made for this script: every scene timed to your words. Choose plan.json and its pictures together.'}</div>
      {plan && <button className="btn btn-g btn-sm" style={{ marginTop: 8 }} onClick={() => { setNote(''); onRemove(); }}>Back to automatic shots</button>}
      {note && <div className="note" style={{ marginTop: 6 }}>{note}</div>}
      {err && <div className="err" role="alert">{err}</div>}
      <input ref={input} type="file" multiple accept=".json,image/*" hidden aria-label="Scene plan files" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void load(f); }} />
    </div>
  );
}
