import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQueue, RENDER_NOTICE, transitions, type Job } from '../src/lib/renderqueue.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));
/** A run whose jobs finish only when the test says so. */
function harness() {
  const started: string[] = [];
  const pending = new Map<string, { ok: (b: Blob) => void; fail: (e: Error) => void; signal: AbortSignal; onProgress: (p: number) => void }>();
  let cleanups = 0;
  const q = createQueue((job, onProgress, signal) => new Promise<Blob>((ok, fail) => {
    started.push(job.name);
    pending.set(job.name, { ok, fail, signal, onProgress });
  }), () => { cleanups++; });
  return { q, started, pending, cleanups: () => cleanups };
}
const state = (jobs: Job[], name: string) => jobs.find((j) => j.name === name)!.state;

test('the notice copy is exact', () => assert.equal(RENDER_NOTICE, 'Keep this browser tab open: renders run on this computer.'));

test('jobs run one at a time, in order', async () => {
  const h = harness();
  h.q.add({ projectId: 'p', name: 'a' }); h.q.add({ projectId: 'p', name: 'b' }); h.q.add({ projectId: 'q', name: 'c' });
  await tick();
  assert.deepEqual(h.started, ['a']);
  assert.deepEqual(h.q.list().map((j) => j.state), ['running', 'queued', 'queued']);
  h.pending.get('a')!.onProgress(0.5);
  assert.equal(h.q.list()[0].progress, 0.5);
  h.pending.get('a')!.ok(new Blob(['x']));
  await tick();
  assert.deepEqual(h.started, ['a', 'b']);
  const a = h.q.list()[0];
  assert.equal(a.state, 'done'); assert.equal(a.progress, 1); assert.equal(await a.blob!.text(), 'x');
  h.pending.get('b')!.ok(new Blob(['y'])); await tick();
  h.pending.get('c')!.ok(new Blob(['z'])); await tick();
  assert.deepEqual(h.started, ['a', 'b', 'c']);
  assert.equal(h.cleanups(), 3); // once per finished job
});

test('Review Focus 5: a throwing run ends failed, cleans up, and the next job still runs', async () => {
  const h = harness();
  h.q.add({ projectId: 'p', name: 'a' }); h.q.add({ projectId: 'p', name: 'b' });
  await tick();
  h.pending.get('a')!.fail(new Error('decoder broke'));
  await tick();
  const a = h.q.list()[0];
  assert.equal(a.state, 'failed'); assert.equal(a.error, 'decoder broke');
  assert.equal(h.cleanups(), 1);
  assert.deepEqual(h.started, ['a', 'b']);
});

test('Review Focus 5: cancel on a running job aborts, ends cancelled, cleans up, and the next job runs only after it settles', async () => {
  const h = harness();
  h.q.add({ projectId: 'p', name: 'a' }); h.q.add({ projectId: 'p', name: 'b' });
  await tick();
  const a = h.q.list()[0];
  h.q.cancel(a.id);
  assert.equal(h.pending.get('a')!.signal.aborted, true);
  assert.equal(state(h.q.list(), 'a'), 'cancelled');
  await tick();
  assert.deepEqual(h.started, ['a']); // still unwinding: never two exports at once
  h.pending.get('a')!.onProgress(0.9); // late progress from the dying run changes nothing
  h.pending.get('a')!.fail(new Error('cancelled'));
  await tick();
  assert.equal(state(h.q.list(), 'a'), 'cancelled'); // not overwritten with failed
  assert.equal(h.q.list()[0].error, undefined);
  assert.equal(h.cleanups(), 1);
  assert.deepEqual(h.started, ['a', 'b']);
});

test('cancel on a queued job: it never runs', async () => {
  const h = harness();
  h.q.add({ projectId: 'p', name: 'a' }); const b = h.q.add({ projectId: 'p', name: 'b' }); h.q.add({ projectId: 'p', name: 'c' });
  h.q.cancel(b.id);
  await tick();
  h.pending.get('a')!.ok(new Blob([])); await tick();
  assert.deepEqual(h.started, ['a', 'c']);
  assert.equal(state(h.q.list(), 'b'), 'cancelled');
});

test('busy() is true only while a job is queued or running', async () => {
  const h = harness();
  assert.equal(h.q.busy(), false);
  const a = h.q.add({ projectId: 'p', name: 'a' });
  assert.equal(h.q.busy(), true); // queued
  await tick();
  assert.equal(h.q.busy(), true); // running
  h.pending.get('a')!.ok(new Blob([])); await tick();
  assert.equal(h.q.busy(), false); // done
  h.q.add({ projectId: 'p', name: 'b' }); await tick();
  h.pending.get('b')!.fail(new Error('x')); await tick();
  assert.equal(h.q.busy(), false); // failed
  const c = h.q.add({ projectId: 'p', name: 'c' }); h.q.cancel(c.id);
  assert.equal(h.q.busy(), false); // cancelled while queued
  h.q.remove(a.id);
  assert.equal(h.q.list().some((j) => j.id === a.id), false);
});

test('subscribe sees every change; list() is the same array until something changes', async () => {
  const h = harness();
  const seen: string[][] = [];
  const off = h.q.subscribe((jobs) => seen.push(jobs.map((j) => j.state)));
  const l0 = h.q.list();
  assert.equal(h.q.list(), l0); // stable snapshot for useSyncExternalStore
  h.q.add({ projectId: 'p', name: 'a' });
  await tick();
  assert.notEqual(h.q.list(), l0);
  assert.deepEqual(seen, [['queued'], ['running']]);
  off();
  h.pending.get('a')!.ok(new Blob([])); await tick();
  assert.equal(seen.length, 2);
});

test('remove only drops finished jobs and frees their blob', async () => {
  const h = harness();
  const a = h.q.add({ projectId: 'p', name: 'a' });
  await tick();
  h.q.remove(a.id);
  assert.equal(h.q.list().length, 1); // running: Cancel first
  h.pending.get('a')!.ok(new Blob(['x'])); await tick();
  h.q.remove(a.id);
  assert.equal(h.q.list().length, 0);
});

test('transitions: once per job when it turns done or failed, never on progress', async () => {
  const h = harness();
  const seen: string[] = [];
  let prev = h.q.list();
  h.q.subscribe((next) => { for (const t of transitions(prev, next)) seen.push(`${t.job.name}:${t.to}`); prev = next; });
  h.q.add({ projectId: 'p', name: 'a' }); h.q.add({ projectId: 'p', name: 'b' }); const c = h.q.add({ projectId: 'p', name: 'c' });
  await tick();
  h.pending.get('a')!.onProgress(0.3); h.pending.get('a')!.onProgress(0.6);
  assert.deepEqual(seen, []);
  h.pending.get('a')!.ok(new Blob([])); await tick();
  h.pending.get('b')!.fail(new Error('x')); await tick();
  h.q.cancel(c.id); await tick(); // cancelled: the user did it, no toast
  h.q.remove(h.q.list()[0].id); // removing a done job is not a new transition
  assert.deepEqual(seen, ['a:done', 'b:failed']);
});
