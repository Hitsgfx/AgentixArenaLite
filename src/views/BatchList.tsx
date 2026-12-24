import { useSyncExternalStore } from 'react';
import { batch } from '../lib/batchrun';
import { rowText } from '../lib/batch';

const count = (states: string[]) => batch.queue.list().filter((j) => states.includes(j.state)).length;
export const useBatching = () => useSyncExternalStore(batch.queue.subscribe, batch.queue.busy);
export const useBatchReady = () => useSyncExternalStore(batch.queue.subscribe, () => count(['done']));

/** The batch at the top of Projects: one row per video, Open as soon as one is ready. */
export default function BatchList({ onOpen }: { onOpen: (id: string) => void }) {
  const jobs = useSyncExternalStore(batch.queue.subscribe, batch.queue.list);
  const busy = useBatching(), ready = useBatchReady();
  if (!jobs.length) return null;
  return (
    <section className="page batch" aria-labelledby="batch-h">
      <div className="card">
        <div className="card-h">
          <h2 className="card-t" id="batch-h" aria-live="polite">Batch · {ready} of {jobs.length} ready</h2>
          {busy ? <button className="btn btn-g btn-sm" title="Keeps the ready ones, cancels the rest" onClick={batch.stop}>Stop</button>
            : <button className="btn btn-g btn-sm" title="Hides this list. The videos stay in Projects." onClick={batch.clear}>Hide list</button>}
        </div>
        <ul className="batch-rows">
          {jobs.map((j) => (
            <li key={j.id} className={j.state}>
              <b title={j.name}>{j.name}</b>
              <span className="note">{rowText(j)}</span>
              {j.state === 'done' && <button className="btn btn-o btn-sm" aria-label={`Open ${j.name}`} onClick={() => onOpen(j.projectId)}>Open</button>}
              {j.state === 'running' && <div className="bar o"><i style={{ width: `${j.progress * 100}%` }} /></div>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
