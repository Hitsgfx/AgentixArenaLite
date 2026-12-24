import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTranscriber } from '../src/lib/transcribe.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));
/** A worker that answers only when the test says so. */
class Fake {
  onmessage: ((e: { data: any }) => void) | null = null;
  onerror: ((e: { message?: string }) => void) | null = null;
  posted: any[] = [];
  dead = false;
  postMessage(m: any) { this.posted.push(m); }
  terminate() { this.dead = true; }
  say(data: any) { this.onmessage?.({ data }); }
}
function harness() {
  const made: Fake[] = [];
  const run = createTranscriber(() => { const w = new Fake(); made.push(w); return w as unknown as Worker; });
  return { made, run };
}
const o = { model: 'accurate' as const, language: 'en', device: 'auto' as const };
const audio = (n: number) => new Float32Array([n]);
const said = (w: string) => ({ type: 'done', words: [{ w, s: 0, e: 1 }], text: w });

test('two videos at once: the second waits, and each gets its own words', async () => {
  const h = harness();
  const a = h.run(audio(1), o), b = h.run(audio(2), { ...o, language: 'hi' });
  await tick();
  assert.equal(h.made[0].posted.length, 1);
  h.made[0].say(said('first')); await tick();
  assert.equal(h.made[0].posted[1].language, 'hi');
  h.made[0].say(said('second'));
  assert.equal((await a).text, 'first'); assert.equal((await b).text, 'second');
  assert.equal(h.made.length, 1); // the loaded caption AI is reused
});

test('a failed video never spoils the next one: a posted error and a crash both get a new worker', async () => {
  const h = harness();
  const a = h.run(audio(1), o), b = h.run(audio(2), o), c = h.run(audio(3), o);
  const bad = [assert.rejects(a, /GPU lost/), assert.rejects(b, /could not load.*reload this page/)];
  await tick(); h.made[0].say({ type: 'error', message: 'GPU lost' });
  await tick(); assert.equal(h.made[0].dead, true); h.made[1].onerror?.({});
  await tick(); h.made[2].say(said('fine'));
  await Promise.all(bad);
  assert.equal((await c).text, 'fine');
});

test('Stop: a running one ends at once and frees the line; a waiting one never starts', async () => {
  const h = harness(), ac = new AbortController();
  const a = h.run(audio(1), { ...o, signal: ac.signal }), b = h.run(audio(2), { ...o, signal: ac.signal }), c = h.run(audio(3), o);
  const bad = [assert.rejects(a), assert.rejects(b)];
  await tick(); ac.abort();
  await Promise.all(bad); await tick();
  assert.equal(h.made[0].dead, true);
  assert.equal(h.made[0].posted.length, 1);
  assert.equal(h.made[1].posted[0].audio[0], 3);
  h.made[1].say(said('third'));
  assert.equal((await c).text, 'third');
});

test('steps are told as they happen', async () => {
  const h = harness(), seen: string[] = [];
  const a = h.run(audio(1), { ...o, onStep: (k, s) => seen.push(`${k}:${s.status ?? ''}:${s.note ?? ''}`) });
  await tick();
  h.made[0].say({ type: 'download', loaded: 1048576, total: 2097152 });
  h.made[0].say({ type: 'ready', device: 'webgpu' });
  h.made[0].say({ type: 'progress', p: 0.4 });
  h.made[0].say(said('x')); await a;
  assert.deepEqual(seen, ['model:run:starting…', 'model:run:1 / 2 MB', 'model:done:GPU', 'listen:run:', 'listen:run:40%']);

  // the second video: the AI is already loaded, so the step still ends
  seen.length = 0;
  const b = h.run(audio(2), { ...o, onStep: (k, s) => seen.push(`${k}:${s.status ?? ''}:${s.note ?? ''}`) });
  await tick();
  h.made[0].say({ type: 'transcribing' }); h.made[0].say(said('y')); await b;
  assert.deepEqual(seen, ['model:run:starting…', 'model:done:', 'listen:run:']);
});
