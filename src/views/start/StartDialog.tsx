import { useEffect, useRef, useState } from 'react';
import type { Template } from '../../lib/templates';
import type { Aspect } from '../../lib/packs';
import { MAX_SEC } from '../Create';
import Gallery from './Gallery';
import { MorphGroup, openFrom } from '../../components/Morph';

export interface StartPick { file: File; template: Template | null; aspect?: Aspect }
const TABS: (Aspect | 'all')[] = ['all', '9:16', '4:5', '16:9', '1:1'];

/** "+ New video": step 1 choose a video, step 2 pick a template (optional), Confirm. Cancel changes nothing. */
export default function StartDialog({ initial, onConfirm, onClose, toast }: { initial?: Template | null; onConfirm: (s: StartPick) => void; onClose: () => void; toast: (m: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [tab, setTab] = useState<Aspect | 'all'>('all');
  const [picked, setPicked] = useState<Template | null>(initial ?? null);
  useEffect(() => { if (ref.current) openFrom(ref.current); }, []);

  return (
    <dialog ref={ref} className="start" onClose={onClose} aria-labelledby="start-h">
      <div className="start-head">
        <h1 className="h1" id="start-h">New video</h1>
        <button className="btn btn-g btn-sm" onClick={() => ref.current?.close()}>Cancel</button>
      </div>
      <section>
        <h2 className="start-step"><span>1</span>Choose a video</h2>
        <div className={'drop start-drop' + (over ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) setFile(f); }}>
          <div>
            {file ? <p><b>{file.name}</b> · {(file.size / 1048576).toFixed(1)} MB</p> : <p>Drop your raw video here, or pick it from your computer</p>}
            <button className="btn btn-g" onClick={() => input.current?.click()}>{file ? 'Choose another' : 'Choose video'}</button>
            <input ref={input} type="file" accept="video/*,.mov,.mp4,.m4v,.webm,.mkv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) setFile(f); e.target.value = ''; }} />
            <div className="specs"><span>MP4 · MOV · WebM</span><span>Up to {MAX_SEC / 60} minutes</span><span>One person speaking</span></div>
          </div>
        </div>
      </section>
      <section>
        <h2 className="start-step"><span>2</span>Pick a template (optional)</h2>
        <MorphGroup className="cats" role="tablist" aria-label="Shape" value={tab} onChange={(v) => setTab(v as Aspect | 'all')} options={TABS.map((a) => ({ id: a, label: a === 'all' ? 'All' : a }))} />
        <Gallery aspect={tab} picked={picked} onPick={setPicked} toast={toast} />
      </section>
      <div className="start-foot">
        <span className="note">{picked ? <>Template: <b>{picked.name}</b>{picked.aspects.length === 1 && <> · {picked.aspects[0]}</>}</> : 'No template: your default preset is used. If that is Auto, it picks a look from your script.'}</span>
        <button className="btn btn-o" disabled={!file} onClick={() => { if (!file) return; onConfirm({ file, template: picked, aspect: tab === 'all' ? undefined : tab }); ref.current?.close(); }}>Confirm</button>
      </div>
    </dialog>
  );
}
