// The caption AI: one worker for the whole app, one video at a time. The worker is passed in, so Node tests run this.
import type { Word } from './style.ts';

export type StepKey = 'read' | 'model' | 'listen' | 'design';
export interface StepState { status: 'wait' | 'run' | 'done'; p: number; note: string }
export type OnStep = (k: StepKey, s: Partial<StepState>) => void;
export interface HearOpts { model: 'fast' | 'accurate'; language: string; device: 'auto' | 'wasm'; onStep?: OnStep; signal?: AbortSignal }

const mb = (b: number) => (b / 1048576).toFixed(0);

export function createTranscriber(makeWorker: () => Worker) {
  let worker: Worker | null = null;
  let line: Promise<unknown> = Promise.resolve();
  const one = (audio: Float32Array, { model, language, device, onStep, signal }: HearOpts) => new Promise<{ words: Word[]; text: string }>((resolve, reject) => {
    signal?.throwIfAborted();
    const w = (worker ??= makeWorker());
    // A failed worker can keep its broken model, and a stopped one keeps working: the next video gets a new one.
    const fail = (e: unknown) => { w.terminate(); if (worker === w) worker = null; signal?.removeEventListener('abort', stop); reject(e); };
    const stop = () => fail(signal!.reason);
    signal?.addEventListener('abort', stop);
    let fresh = false;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'download') onStep?.('model', { status: 'run', p: m.total ? m.loaded / m.total : 0, note: m.total ? `${mb(m.loaded)} / ${mb(m.total)} MB` : '' });
      else if (m.type === 'ready') { fresh = true; onStep?.('model', { status: 'done', p: 1, note: m.device === 'webgpu' ? 'GPU' : 'CPU' }); onStep?.('listen', { status: 'run', note: '' }); }
      else if (m.type === 'transcribing') { if (!fresh) { onStep?.('model', { status: 'done', p: 1, note: '' }); onStep?.('listen', { status: 'run', note: '' }); } } // already loaded: 'ready' only comes once
      else if (m.type === 'progress') onStep?.('listen', { status: 'run', p: m.p, note: `${Math.round(m.p * 100)}%` });
      else if (m.type === 'done') { signal?.removeEventListener('abort', stop); resolve({ words: m.words, text: m.text }); }
      else if (m.type === 'error') fail(new Error(m.message));
    };
    w.onerror = (e) => fail(new Error(e.message || 'The caption AI could not load. Check the connection, reload this page and try again.'));
    onStep?.('model', { status: 'run', note: 'starting…' });
    w.postMessage({ type: 'run', audio, model, language, device }, [audio.buffer]);
  });
  return (audio: Float32Array, o: HearOpts) => {
    const job = line.then(() => one(audio, o));
    line = job.catch(() => {});
    return job;
  };
}
