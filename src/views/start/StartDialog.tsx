import { useEffect, useRef, useState } from 'react';
import type { Template } from '../../lib/templates';
import type { Aspect } from '../../lib/packs';
import { MAX_SEC, checkVideo } from '../../lib/prepare';
import { hasRoom, sameFile } from '../../lib/batch';
import { storageInfo } from '../../lib/db';
import Gallery from './Gallery';
import { MorphGroup, openFrom } from '../../components/Morph';

export interface StartPick { file: File; template: Template | null; aspect?: Aspect }
export interface BatchPick { files: File[]; template: Template | null; aspect?: Aspect }
const TABS: (Aspect | 'all')[] = ['all', '9:16', '4:5', '16:9', '1:1'];
const mb = (f: File) => `${(f.size / 1048576).toFixed(1)} MB`;
/** Same name and size = the same video, kept once. */
const unique = (fs: File[]) => fs.filter((f, i) => fs.findIndex((x) => sameFile(x, f)) === i);

/** "+ New video": step 1 choose one or more videos, step 2 pick a template (optional), Confirm. Cancel changes nothing. */
export default function StartDialog({ initial, dropped, onConfirm, onBatch, onClose, toast }: { initial?: Template | null; /** Several videos dropped on the upload page. */ dropped?: File[]; onConfirm: (s: StartPick) => void; onBatch: (s: BatchPick) => void; onClose: () => void; toast: (m: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>(() => unique(dropped ?? []));
  /** Why a video of a batch can't be used; '' = fine, missing = still being checked. */
  const [bad, setBad] = useState(() => new Map<File, string>());
  const [room, setRoom] = useState(true);
  const [over, setOver] = useState(false);
  const [tab, setTab] = useState<Aspect | 'all'>('all');
  const [picked, setPicked] = useState<Template | null>(initial ?? null);
  useEffect(() => { if (ref.current) openFrom(ref.current); }, []);

  const many = files.length > 1;
  // A drop adds to a list of several; one video is replaced, as before.
  const add = (l: FileList | null) => { const got = [...(l ?? [])]; if (got.length) setFiles((cur) => unique(cur.length > 1 ? [...cur, ...got] : got)); };
  useEffect(() => {
    if (!many) return; // one video is checked while it is read, as before
    let dead = false;
    (async () => {
      for (const f of files) {
        if (dead) return;
        if (bad.has(f)) continue;
        const why = await checkVideo(f).then(() => '', (e) => e?.message ?? 'This file could not be read.');
        if (!dead) setBad((m) => new Map(m).set(f, why));
      }
    })();
    return () => { dead = true; };
  }, [files]); // eslint-disable-line react-hooks/exhaustive-deps
  const good = files.filter((f) => bad.get(f) === ''), checking = many && files.some((f) => !bad.has(f));
  useEffect(() => {
    let dead = false;
    if (many) storageInfo().then((i) => { if (!dead) setRoom(hasRoom(good.map((f) => f.size), i)); });
    return () => { dead = true; };
  }, [files, bad]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = () => {
    const pick = { template: picked, aspect: tab === 'all' ? undefined : tab };
    if (many) onBatch({ ...pick, files: good }); else onConfirm({ ...pick, file: files[0] });
    ref.current?.close();
  };

  return (
    <dialog ref={ref} className="start" onClose={onClose} aria-labelledby="start-h">
      <div className="start-head">
        <h1 className="h1" id="start-h">New video</h1>
        <button className="btn btn-g btn-sm" onClick={() => ref.current?.close()}>Cancel</button>
      </div>
      <section>
        <h2 className="start-step"><span>1</span>Choose one or more videos</h2>
        <div className={'drop start-drop' + (over ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
          <div>
            {many ? (
              <ul className="batch-rows">
                {files.map((f) => {
                  const why = bad.get(f);
                  return (
                    <li key={`${f.name}:${f.size}`} className={why ? 'failed' : ''}>
                      <b title={f.name}>{f.name}</b>
                      <span className="note">{why === undefined ? 'Checking…' : why || mb(f)}</span>
                      <button className="btn btn-g btn-sm" aria-label={`Remove ${f.name}`} onClick={() => setFiles((cur) => cur.filter((x) => x !== f))}>Remove</button>
                    </li>
                  );
                })}
              </ul>
            ) : files[0] ? <p><b>{files[0].name}</b> · {mb(files[0])}</p> : <p>Drop your raw videos here, or pick them from your computer</p>}
            <button className="btn btn-g" onClick={() => input.current?.click()}>{many ? 'Add more' : files[0] ? 'Choose again' : 'Choose videos'}</button>
            <input ref={input} type="file" multiple accept="video/*,.mov,.mp4,.m4v,.webm,.mkv" hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
            <div className="specs"><span>MP4 · MOV · WebM</span><span>Up to {MAX_SEC / 60} minutes each</span><span>One person speaking</span></div>
            {many && !room && <div className="err" role="alert">Not enough browser storage for all of these. Remove some, or free up space in Projects first. Your older videos are never removed for a batch.</div>}
          </div>
        </div>
      </section>
      <section>
        <h2 className="start-step"><span>2</span>Pick a template (optional)</h2>
        <MorphGroup className="cats" role="tablist" aria-label="Shape" value={tab} onChange={(v) => setTab(v as Aspect | 'all')} options={TABS.map((a) => ({ id: a, label: a === 'all' ? 'All' : a }))} />
        <Gallery aspect={tab} picked={picked} onPick={setPicked} toast={toast} />
      </section>
      <div className="start-foot">
        <span className="note">{many && !checking && good.length < files.length && <b>{files.length - good.length} can't be used and will be left out. </b>}{picked ? <>Template: <b>{picked.name}</b>{picked.aspects.length === 1 && <> · {picked.aspects[0]}</>}{many && ' · for every video'}</> : many ? 'No template: your default look is used. With no default, Auto picks one for each video from its script.' : 'No template: your default look is used. With no default, Auto picks one from your script.'}</span>
        <button className="btn btn-o" disabled={many ? checking || !good.length || !room : !files.length} onClick={go}>{!many ? 'Confirm' : checking ? 'Checking…' : `Start ${good.length} video${good.length === 1 ? '' : 's'}`}</button>
      </div>
    </dialog>
  );
}
