import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBatch, batchChoices, batchFolderName, hasRoom, batchSummary, rowText, sameFile, type BatchDeps } from '../src/lib/batch.ts';
import { STORAGE_FULL } from '../src/lib/folders.ts';
import { PACKS } from '../src/lib/packs.ts';
import type { Project } from '../src/lib/db.ts';

const tick = () => new Promise((r) => setTimeout(r, 0));
const until = async (f: () => boolean) => { for (let i = 0; i < 200 && !f(); i++) await tick(); assert.ok(f(), 'never happened'); };
const GB = 1024 ** 3;
const words = 'Most people waste money. Save ten percent monthly. Then invest it wisely.'.split(' ').map((w, i) => ({ w, s: i * 0.6, e: i * 0.6 + 0.45 }));
const proj = (o: Partial<Project> = {}) => ({
  id: 'x', name: 'x', srcDur: 9, srcW: 1080, srcH: 1920, words, seed: 1, packId: PACKS[0].id, autoPackId: PACKS[0].id, capStyle: 'auto',
  aspect: '9:16', face: { x: 0.5, y: 0.3 }, captions: true, cutout: true, shotEdits: {}, brolls: [], userSfx: [], ...o,
}) as Project;
const file = (name: string, size = 1) => ({ name, size }) as File;
const opts = { aspect: '9:16' as const, lang: 'en', acc: 'accurate' as const, template: null };

function harness(o: Partial<BatchDeps> = {}) {
  const saved: Project[] = [], dropped: string[] = [], seen: string[] = [];
  let folders = 0;
  const b = createBatch({
    prepare: async (f, p) => { seen.push(f.name); if (f.name.startsWith('bad')) throw new Error('No speech was detected.'); return proj({ id: p.id, name: f.name }); },
    rows: async () => [], hits: async () => [], folder: async () => `f${++folders}`, room: async () => true, idle: async () => {},
    save: async (p) => { saved.push(p); }, drop: async (id) => { dropped.push(id); }, ...o,
  });
  return { b, saved, dropped, seen, folders: () => folders, states: () => b.queue.list().map((j) => j.state) };
}

test('one bad video never stops the others; all land in one folder', async () => {
  const h = harness();
  h.b.start([file('a'), file('bad'), file('c')], opts);
  await until(() => !h.b.queue.busy());
  assert.deepEqual(h.states(), ['done', 'failed', 'done']);
  assert.deepEqual(h.saved.map((p) => p.name), ['a', 'c']);
  assert.deepEqual(h.saved.map((p) => p.folderId), ['f1', 'f1']);
  assert.ok(h.saved.every((p) => p.timeline), 'the AI edit has run');
  assert.deepEqual(h.saved.map((p) => p.id), h.b.queue.list().filter((j) => j.state === 'done').map((j) => j.projectId));
});

test('nothing saved: no empty folder is made', async () => {
  const h = harness();
  h.b.start([file('bad1'), file('bad2')], opts);
  await until(() => !h.b.queue.busy());
  assert.equal(h.folders(), 0);
});

test('Stop keeps what is ready, saves nothing half-made and starts nothing new', async () => {
  let release = () => {};
  const h = harness({ prepare: async (f, p) => { if (f.name === 'b') await new Promise<void>((r) => { release = r; }); return proj({ id: p.id, name: f.name }); } });
  h.b.start([file('a'), file('b'), file('c')], opts);
  await until(() => h.states()[1] === 'running');
  h.b.stop(); release(); await tick(); await tick();
  assert.deepEqual(h.states(), ['done', 'cancelled', 'cancelled']);
  assert.deepEqual(h.saved.map((p) => p.name), ['a']);
});

test('Stop during a save takes that project out again', async () => {
  let release = () => {};
  const h = harness({ save: async () => { await new Promise<void>((r) => { release = r; }); } });
  h.b.start([file('a')], opts);
  await until(() => h.folders() === 1); await tick();
  h.b.stop(); release(); await tick(); await tick();
  assert.deepEqual(h.dropped, [h.b.queue.list()[0].projectId]);
});

test('storage full ends the batch: ready ones stay, waiting ones do not start', async () => {
  let n = 0;
  const h = harness({ save: async () => { if (++n === 2) throw new Error(STORAGE_FULL); } });
  h.b.start([file('a'), file('b'), file('c')], opts);
  await until(() => !h.b.queue.busy());
  assert.deepEqual(h.states(), ['done', 'failed', 'cancelled']);
  assert.deepEqual(h.seen, ['a', 'b']);
  assert.equal(batchSummary(h.b.queue.list()), 'Batch stopped: browser storage is full. 1 ready.');
});

test('no room left before a video: it stops before the slow part', async () => {
  const h = harness({ room: async () => false });
  h.b.start([file('a'), file('b')], opts);
  await until(() => !h.b.queue.busy());
  assert.deepEqual(h.seen, []);
  assert.deepEqual(h.states(), ['failed', 'cancelled']);
});

test('a second batch joins the line with its own settings and folder; a new one after the end clears old rows', async () => {
  const langs: string[] = [];
  const h = harness({ prepare: async (f, p) => { langs.push(`${f.name}:${p.lang}`); return proj({ id: p.id, name: f.name }); } });
  h.b.start([file('a')], opts); h.b.start([file('b')], { ...opts, lang: 'hi' });
  assert.equal(h.b.queue.list().length, 2);
  await until(() => !h.b.queue.busy());
  assert.deepEqual(langs, ['a:en', 'b:hi']);
  assert.deepEqual(h.saved.map((p) => p.folderId), ['f1', 'f2']);
  h.b.start([file('c')], opts);
  assert.deepEqual(h.b.queue.list().map((j) => j.name), ['c']);
  await until(() => !h.b.queue.busy());
});

test('it waits while an export runs', async () => {
  let free = () => {};
  const h = harness({ idle: () => new Promise<void>((r) => { free = r; }) });
  h.b.start([file('a')], opts); await tick(); await tick();
  assert.deepEqual(h.seen, []);
  assert.equal(rowText(h.b.queue.list()[0]), 'Waiting for the export to finish');
  free(); await until(() => !h.b.queue.busy());
  assert.deepEqual(h.seen, ['a']);
});

test('16:9 for an upright raw video becomes 9:16 and says so, also when the template asks for it', async () => {
  const wide = { ...proj({ srcW: 1920, srcH: 1080, aspect: '16:9' }) };
  assert.deepEqual([batchChoices(wide).c.aspect, batchChoices(wide).note], ['16:9', undefined]);
  const up = batchChoices(proj({ aspect: '16:9' }));
  assert.equal(up.c.aspect, '9:16'); assert.match(up.note!, /9:16/);
  assert.match(batchChoices(proj({ aspect: '9:16' }), '16:9').note!, /9:16/); // already turned upright while preparing
  assert.equal(batchChoices(proj({ aspect: '1:1' }), '16:9').note, undefined); // the template's own shape
  assert.equal(batchChoices(proj()).note, undefined);
});

test('a look with no zoom keeps no zoom', () => {
  assert.equal(batchChoices(proj({ noZoom: true })).c.effects, false);
  assert.equal(batchChoices(proj()).c.effects, true);
});

test('folder names never clash', () => {
  const d = new Date(2026, 11, 24);
  assert.equal(batchFolderName(d, []), 'Batch 24 Dec');
  assert.equal(batchFolderName(d, ['Batch 24 Dec']), 'Batch 24 Dec (2)');
  assert.equal(batchFolderName(d, ['Batch 24 Dec', 'Batch 24 Dec (2)']), 'Batch 24 Dec (3)');
});

test('hasRoom keeps space for the biggest file again; Chrome never reports more than 10 GB free, so that means enough', () => {
  assert.equal(hasRoom([GB], { used: 0, quota: 3 * GB }), true);
  assert.equal(hasRoom([GB, GB], { used: 0, quota: 3 * GB }), false);
  assert.equal(hasRoom([GB], { used: 2 * GB, quota: 3 * GB }), false);
  assert.equal(hasRoom([20 * GB], { used: 5 * GB, quota: 15 * GB }), true);
  assert.equal(hasRoom([GB], null), true);
});

test('row and end texts', async () => {
  const h = harness({ prepare: async (f, p) => { if (f.name === 'bad') throw new Error('No sound.'); return proj({ id: p.id, words: f.name === 'twice' ? [{ w: 'save', s: 0, e: 0.4 }, { w: 'save', s: 0.5, e: 0.9 }, ...words.map((w) => ({ ...w, s: w.s + 1, e: w.e + 1 }))] : words }); }, rows: async () => [{ id: 'r', name: 'zz', tab: 'broll', folder_path: '', fields: {} }] as any });
  h.b.start([file('ok'), file('twice'), file('bad')], opts);
  await until(() => !h.b.queue.busy());
  assert.deepEqual(h.b.queue.list().map((j) => rowText(j)), ['Ready', 'Ready · 1 word to check', 'Skipped: No sound.']);
  assert.equal(batchSummary(h.b.queue.list()), 'Batch done: 2 ready, 1 skipped.');
});

test('the same file twice is the same name and size', () => {
  assert.equal(sameFile(file('a', 5), file('a', 5)), true);
  assert.equal(sameFile(file('a', 5), file('a', 6)), false);
});
