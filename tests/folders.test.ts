import { test } from 'node:test';
import assert from 'node:assert/strict';
import { purgeDue, projectTab, TRASH_DAYS_MS, forgetText, inView, mustClose } from '../src/lib/folders.ts';
import type { ProjectMeta } from '../src/lib/db.ts';

const DAY = 86_400_000;
const m = (id: string, f: Partial<ProjectMeta> = {}) => ({ id, name: id, ...f }) as ProjectMeta;
const now = 100 * DAY;

test('trash keeps items for 30 days', () => assert.equal(TRASH_DAYS_MS, 30 * 86_400_000));

test('purgeDue picks only items trashed more than 30 days ago', () => {
  const metas = [
    m('live'), m('nullTrash', { trashedAt: null }),
    m('exact', { trashedAt: now - 30 * DAY }),
    m('over', { trashedAt: now - 30 * DAY - 1 }),
    m('fresh', { trashedAt: now - DAY }),
    m('old', { trashedAt: now - 90 * DAY }),
  ];
  assert.deepEqual(purgeDue(metas, now), ['over', 'old']);
});

test('purgeDue skips projects with a queued or running render', () => {
  const metas = [m('a', { trashedAt: now - 40 * DAY }), m('b', { trashedAt: now - 40 * DAY })];
  assert.deepEqual(purgeDue(metas, now, new Set(['a'])), ['b']);
});

test('projectTab follows exported', () => {
  assert.equal(projectTab(m('x')), 'edited');
  assert.equal(projectTab(m('x', { exported: 123 })), 'exported');
});

test('delete-forever confirm text is exact', () => assert.equal(forgetText('Clip 1'), "Delete Clip 1 forever? This can't be undone."));

test('mustClose: only when the open project is one of the trashed/deleted ids', () => {
  assert.equal(mustClose('a', ['a', 'b']), true);
  assert.equal(mustClose('c', ['a', 'b']), false);
  assert.equal(mustClose(null, ['a']), false);
  assert.equal(mustClose(undefined, []), false);
});

test('inView: trash, folders and tabs', () => {
  const a = m('a'), b = m('b', { folderId: 'f1', exported: 5 }), t = m('t', { folderId: 'f1', trashedAt: 1 }), lost = m('lost', { folderId: 'gone' });
  const all = [a, b, t, lost];
  const pick = (where: string | null, tab: 'all' | 'edited' | 'exported') => all.filter((x) => inView(x, where, tab)).map((x) => x.id);
  assert.deepEqual(pick(null, 'all'), ['a', 'b', 'lost']); // All hides trash, every folder
  assert.deepEqual(pick(null, 'edited'), ['a', 'lost']);
  assert.deepEqual(pick(null, 'exported'), ['b']);
  assert.deepEqual(pick('f1', 'all'), ['b']); // trashed one stays out of its folder
  assert.deepEqual(pick('trash', 'all'), ['t']);
});

test('4.5: evictVictim frees a trashed project\'s video first (oldest first), then the oldest one; never the one saving', async () => {
  const { evictVictim } = await import('../src/lib/folders.ts');
  const m = (id: string, updated: number, f: Partial<ProjectMeta> = {}) => ({ id, name: id, updated, hasVideo: true, trashedAt: null, ...f }) as ProjectMeta;
  const list = [m('new', 50), m('t-new', 40, { trashedAt: 9 }), m('mid', 30), m('t-old', 20, { trashedAt: 8 }), m('old', 10), m('gone', 5, { hasVideo: false })];
  assert.equal(evictVictim(list, 'new')?.id, 't-old');
  assert.equal(evictVictim(list.filter((x) => !x.trashedAt), 'new')?.id, 'old');
  assert.equal(evictVictim([m('t', 1, { trashedAt: 1 })], 't'), undefined, 'never the project being saved');
  assert.equal(evictVictim([m('a', 1, { hasVideo: false })], 'x'), undefined);
});

test('4.5: skipSave: an autosave ({ existing }) of a project whose record is gone writes nothing', async () => {
  const { skipSave } = await import('../src/lib/folders.ts');
  assert.equal(skipSave({ existing: true }, undefined), true, 'deleted forever: no write');
  assert.equal(skipSave({ existing: true }, { id: 'x' }), false);
  assert.equal(skipSave({}, undefined), false, 'a first save (no option) always writes');
});

test('freeNext: a batch save never picks another project to clear; a normal save still does', async () => {
  const { freeNext } = await import('../src/lib/folders.ts');
  const list = [m('old', { updated: 1, hasVideo: true }), m('new', { updated: 2, hasVideo: true })];
  assert.equal(freeNext({ keepOthers: true }, list, 'x'), 'stop');
  assert.equal(freeNext({ keepOthers: true }, [], 'x'), 'stop', 'nothing to clear: still no save without its video');
  assert.equal((freeNext({}, list, 'x') as ProjectMeta).id, 'old');
});
