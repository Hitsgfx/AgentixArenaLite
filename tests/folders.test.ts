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
