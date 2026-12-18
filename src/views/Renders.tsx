import { useSyncExternalStore } from 'react';
import { renders, type Job } from '../lib/renderqueue';
import { download } from '../lib/export';

export const useJobs = () => useSyncExternalStore(renders.subscribe, renders.list);
/** Queued + running, for the top-bar badge and the keep-tab-open notice. Re-renders only when the count changes. */
export const useActive = () => useSyncExternalStore(renders.subscribe, () => renders.list().filter((j) => j.state === 'queued' || j.state === 'running').length);

const LABEL: Record<Job['state'], string> = { queued: 'Waiting', running: 'Rendering', done: 'Done', failed: 'Failed', cancelled: 'Cancelled' };

export default function Renders() {
  const jobs = useJobs();
  return (
    <div className="page">
      <div className="page-head"><h1 className="h1">Renders</h1></div>
      <p className="note">Finished renders are kept until you close this tab.</p>
      {jobs.length === 0 ? <p className="lede">No renders yet. Press Export MP4 in the editor and it lands here.</p> : (
        <div className="renders">
          {[...jobs].reverse().map((j) => (
            <div key={j.id} className="card render-row">
              <div className="row" style={{ justifyContent: 'space-between', gap: 12 }}>
                <b>{j.name}</b>
                <span className="note">{LABEL[j.state]}{j.state === 'running' && ` · ${Math.round(j.progress * 100)}%`}{j.blob && ` · ${(j.blob.size / 1048576).toFixed(1)} MB`}</span>
              </div>
              {(j.state === 'running' || j.state === 'queued') && <div className="bar o" style={{ height: 8 }}><i style={{ width: `${j.progress * 100}%` }} /></div>}
              {j.error && <div className="err">{j.error}</div>}
              <div className="row" style={{ gap: 8, marginTop: 10 }}>
                {j.state === 'done' && j.blob && <button className="btn btn-o btn-sm" onClick={() => download(j.blob!, j.file ?? `${j.name}.mp4`)}>Download</button>}
                {(j.state === 'queued' || j.state === 'running') ? <button className="btn btn-g btn-sm" onClick={() => renders.cancel(j.id)}>Cancel</button>
                  : <button className="btn btn-g btn-sm" onClick={() => renders.remove(j.id)}>Remove</button>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
