// The render list: MP4 exports run here, one at a time, at module level so switching views never stops them.
// No DOM or render imports, so Node's test runner can load it directly.
import { clearExportCache } from './clipcache.ts';

export type JobState = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
export type RenderTask = (onProgress: (p: number) => void, signal: AbortSignal) => Promise<Blob>;
export interface Job {
  id: string; projectId: string; name: string; state: JobState; progress: number; blob?: Blob; error?: string; created: number;
  /** Download filename. */
  file?: string;
  /** The export itself, with everything it needs captured at enqueue time. Dropped when the job ends. */
  go?: RenderTask;
}
export const RENDER_NOTICE = 'Keep this browser tab open: renders run on this computer.';

export function createQueue(run: (job: Job, onProgress: (p: number) => void, signal: AbortSignal) => Promise<Blob>, cleanup: () => void) {
  let jobs: Job[] = [];
  let running: { id: string; ac: AbortController } | null = null;
  let n = 0;
  const subs = new Set<(jobs: Job[]) => void>();
  const set = (id: string, patch: Partial<Job>) => {
    jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
    subs.forEach((f) => f(jobs));
  };
  const pump = async () => {
    const job = running ? null : jobs.find((j) => j.state === 'queued');
    if (!job) return;
    const ac = new AbortController();
    running = { id: job.id, ac };
    set(job.id, { state: 'running', progress: 0 });
    try {
      const blob = await run(job, (p) => { if (!ac.signal.aborted) set(job.id, { progress: p }); }, ac.signal);
      if (!ac.signal.aborted) set(job.id, { state: 'done', progress: 1, blob, go: undefined });
    } catch (e: any) {
      if (!ac.signal.aborted) set(job.id, { state: 'failed', error: e?.message ?? String(e), go: undefined });
    } finally {
      // The next job starts only after this one has fully unwound (the export cache is shared).
      try { cleanup(); } catch { /* a failed cleanup must not stall the queue */ }
      running = null;
      void pump();
    }
  };
  return {
    add(j: Pick<Job, 'projectId' | 'name'> & Pick<Partial<Job>, 'file' | 'go'>): Job {
      const job: Job = { ...j, id: `r${++n}`, state: 'queued', progress: 0, created: Date.now() };
      jobs = [...jobs, job];
      subs.forEach((f) => f(jobs));
      queueMicrotask(() => void pump());
      return job;
    },
    cancel(id: string) {
      const j = jobs.find((x) => x.id === id);
      if (!j || (j.state !== 'queued' && j.state !== 'running')) return;
      if (running?.id === id) running.ac.abort();
      set(id, { state: 'cancelled', go: undefined });
    },
    /** Drops a finished job and its Blob. */
    remove(id: string) {
      const j = jobs.find((x) => x.id === id);
      if (!j || j.state === 'queued' || j.state === 'running') return;
      jobs = jobs.filter((x) => x.id !== id);
      subs.forEach((f) => f(jobs));
    },
    /** The same array until something changes (safe for useSyncExternalStore). */
    list: (): Job[] => jobs,
    subscribe(f: (jobs: Job[]) => void): () => void { subs.add(f); return () => { subs.delete(f); }; },
    busy: (): boolean => jobs.some((j) => j.state === 'queued' || j.state === 'running'),
  };
}

/** Jobs that just finished or failed between two lists, once per job (progress ticks give none). */
export function transitions(prev: Job[], next: Job[]): { job: Job; to: 'done' | 'failed' }[] {
  const was = new Map(prev.map((j) => [j.id, j.state]));
  return next.filter((j) => (j.state === 'done' || j.state === 'failed') && was.get(j.id) !== j.state).map((job) => ({ job, to: job.state as 'done' | 'failed' }));
}

/** The app's one queue. Finished Blobs live in memory only: they go when the tab closes or the job is removed. */
export const renders = createQueue((job, onProgress, signal) => {
  if (!job.go) return Promise.reject(new Error('Nothing to render.'));
  return job.go(onProgress, signal);
}, clearExportCache);
