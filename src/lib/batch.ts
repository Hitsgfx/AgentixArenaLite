// Batch drop: several raw videos prepared one after another in the background, each saved as its own project.
// The browser parts are passed in (batchrun.ts), so Node tests run this.
import { createQueue, type Job } from './renderqueue.ts';
import { runAiEdit, aiChoicesOf, type AiChoices } from './aiedit.ts';
import { canMake, type Aspect } from './packs.ts';
import { suspects } from './wordcheck.ts';
import { STORAGE_FULL } from './folders.ts';
import { NO_BROLL_INDEX } from './automatch.ts';
import type { StepKey, OnStep } from './transcribe.ts';
import type { PrepareOpts } from './prepare';
import type { NameFields } from './brollname.ts';
import type { LibRow } from './libindex.ts';
import type { ClipHit } from './smart.ts';
import type { Project } from './db';

/** What a ready row says. The project itself is in storage, not here. */
export interface BatchResult { toCheck: number; notes: string[] }
export type BatchJob = Job<BatchResult>;
export type BatchOpts = Pick<PrepareOpts, 'aspect' | 'lang' | 'acc' | 'template'>;
export interface BatchDeps {
  prepare(file: File, o: BatchOpts & { id: string; signal: AbortSignal; onStep: OnStep }): Promise<Project>;
  rows(): Promise<(LibRow & { fields: NameFields })[]>;
  /** Library clips that mean what is said. */
  hits(words: Project['words'], rows: LibRow[]): Promise<ClipHit[]>;
  /** Makes this batch's folder and returns its id; null = no folder could be made. */
  folder(): Promise<string | null>;
  /** Is there space for this file? */
  room(file: File): Promise<boolean>;
  /** Resolves once no export runs. */
  idle(signal: AbortSignal): Promise<void>;
  /** Throws STORAGE_FULL rather than touch another project. */
  save(p: Project): Promise<void>;
  drop(id: string): Promise<void>;
}

export const BATCH_NOTICE = 'Keep this browser tab open and the computer awake: your batch is prepared on this computer.';
const DOING: Record<StepKey, string> = { read: 'Reading the video', model: 'Loading caption AI', listen: 'Writing captions', design: 'Designing the edit' };

export function createBatch(d: BatchDeps) {
  const queue = createQueue<BatchResult>((job, on, signal) => job.go!(on, signal), () => {});
  const cancel = (states: Job['state'][]) => { for (const j of queue.list()) if (states.includes(j.state)) queue.cancel(j.id); };
  const clear = () => { for (const j of queue.list()) queue.remove(j.id); }; // only finished ones go
  return {
    queue, clear,
    stop: () => cancel(['queued', 'running']),
    start(files: File[], o: BatchOpts) {
      if (!queue.busy()) clear();
      let folder: Promise<string | null> | null = null;
      for (const file of files) {
        const id = crypto.randomUUID();
        queue.add({ projectId: id, name: file.name, go: async (on, signal) => {
          try {
            on(0, 'Waiting for the export to finish');
            await d.idle(signal);
            on(0, DOING.read);
            if (!(await d.room(file))) throw new Error(STORAGE_FULL);
            const made = await d.prepare(file, { ...o, id, signal, onStep: (k, s) => { if (s.status !== 'done') on(s.p ?? 0, DOING[k]); } });
            const { c, note } = batchChoices(made, o.aspect);
            const rows = c.broll ? await d.rows() : [];
            const p = runAiEdit(made, c, rows, c.director === 'smart' ? await d.hits(made.words, rows) : []);
            signal.throwIfAborted();
            p.folderId = await (folder ??= d.folder());
            await d.save(p);
            if (signal.aborted) await d.drop(id); // stopped while it was being written
            return { toCheck: suspects(p.words).length, notes: [note, c.broll && !rows.length ? NO_BROLL_INDEX : undefined].filter((x) => x != null) };
          } catch (e: any) {
            if (e?.message === STORAGE_FULL) cancel(['queued']); // the next ones would not fit either
            throw e;
          }
        } });
      }
    },
  };
}

/** The setup screen's starting choices, as if "Edit with AI" was pressed. */
export function batchChoices(p: Project, asked = p.aspect): { c: AiChoices; note?: string } {
  const c = aiChoicesOf(p), can = (a: Aspect) => canMake(a, p.srcW, p.srcH);
  if (!can(c.aspect)) c.aspect = '9:16'; // a template of one shape asks for 16:9 by itself
  return { c, ...(c.aspect === '9:16' && !(can(asked) && can(p.aspect)) && { note: 'Made 9:16, because the raw video is upright' }) };
}

export function batchFolderName(at: Date, taken: string[]): string {
  const base = `Batch ${at.getDate()} ${at.toLocaleString('en', { month: 'short' })}`;
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base} (${n})`;
  return name;
}

export const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size;

const GB = 1024 ** 3;
/**
 * Room for these files, plus the biggest one again and half a GB: the editor writes a whole project on every save, and a full disk
 * makes it remove older videos. Chrome never reports more than 10 GB free, so 10 means "at least"; the save itself is the real check.
 */
export function hasRoom(sizes: number[], info: { used: number; quota: number } | null): boolean {
  if (!info) return true;
  const free = info.quota - info.used;
  return free >= 10 * GB || free >= sizes.reduce((a, b) => a + b, 0) + Math.max(0, ...sizes) + GB / 2;
}

const s = (n: number) => (n === 1 ? '' : 's');
export function rowText(j: BatchJob): string {
  if (j.state === 'queued') return 'Waiting';
  if (j.state === 'cancelled') return 'Stopped';
  if (j.state === 'failed') return `Skipped: ${j.error}`;
  if (j.state === 'running') return `${j.note ?? DOING.read}${j.progress > 0 && j.progress < 1 ? ` · ${Math.round(j.progress * 100)}%` : ''}`;
  return ['Ready', j.blob?.toCheck && `${j.blob.toCheck} word${s(j.blob.toCheck)} to check`, ...(j.blob?.notes ?? [])].filter(Boolean).join(' · ');
}

/** The one message at the end; null when the user pressed Stop. */
export function batchSummary(jobs: BatchJob[]): string | null {
  const ready = jobs.filter((j) => j.state === 'done').length, bad = jobs.filter((j) => j.state === 'failed').length;
  if (jobs.some((j) => j.error === STORAGE_FULL)) return `Batch stopped: browser storage is full. ${ready} ready.`;
  if (jobs.some((j) => j.state === 'cancelled')) return null;
  return `Batch done: ${ready} ready${bad ? `, ${bad} skipped` : ''}.`;
}
