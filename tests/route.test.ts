import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, routeHash, signOutNeedsConfirm } from '../src/lib/route.ts';

test('empty → projects', () => assert.deepEqual(parseRoute(''), { tab: 'projects', sub: 'new' }));
test('#create → projects', () => assert.deepEqual(parseRoute('#create'), { tab: 'projects', sub: 'new' }));
test('#editor', () => assert.equal(parseRoute('#editor').tab, 'editor'));
test('#library', () => assert.equal(parseRoute('#library').tab, 'library'));
test('#more/status', () => assert.deepEqual(parseRoute('#more/status'), { tab: 'more', sub: 'status' }));
test("#more alone → what's new", () => assert.deepEqual(parseRoute('#more'), { tab: 'more', sub: 'new' }));
test('#pro → what\'s new (Plan Doc hidden)', () => assert.deepEqual(parseRoute('#pro'), { tab: 'more', sub: 'new' }));
test('#pro/trainer and #more/plan → what\'s new (hidden)', () => { assert.deepEqual(parseRoute('#pro/trainer'), { tab: 'more', sub: 'new' }); assert.deepEqual(parseRoute('#more/plan'), { tab: 'more', sub: 'new' }); });
test('junk → projects', () => assert.equal(parseRoute('#zzz/9').tab, 'projects'));
test('round trip', () => assert.deepEqual(parseRoute(routeHash('more', 'help')), { tab: 'more', sub: 'help' }));

import { stageTab, newVideoBlocked, readyNotice, canonicalHash, leaveNeedsConfirm } from '../src/lib/route.ts';
test('stageTab: processing finished while on Library stays on Library', () => {
  assert.equal(stageTab('editor', 'library'), null);
  assert.equal(stageTab('editor', 'more'), null);
  assert.equal(stageTab('editor', 'renders'), null);
  assert.equal(stageTab('working', 'projects'), 'editor');
  assert.equal(stageTab('drop', 'editor'), 'projects');
  assert.equal(stageTab('drop', 'library'), null);
});
test('readyNotice only on working → editor away from the editor', () => {
  assert.equal(readyNotice('working', 'editor', 'library'), true);
  assert.equal(readyNotice('working', 'editor', 'editor'), false);
  assert.equal(readyNotice('drop', 'editor', 'library'), false);
  assert.equal(readyNotice('working', 'setup', 'library'), true);
  assert.equal(readyNotice('setup', 'editor', 'library'), false);
});
test('canonicalHash rewrites legacy and unknown hashes', () => {
  assert.equal(canonicalHash('#create'), '#projects');
  assert.equal(canonicalHash('#pro'), '#more/new');
  assert.equal(canonicalHash('#more/help'), '#more/help');
});
test('newVideoBlocked only while working', () => {
  assert.equal(newVideoBlocked('working'), true); assert.equal(newVideoBlocked('editor'), false); assert.equal(newVideoBlocked('drop'), false);
});

test('sign-out confirms while working or exporting', () => {
  assert.equal(signOutNeedsConfirm('working', false), true);
  assert.equal(signOutNeedsConfirm('editor', true), true);
  assert.equal(signOutNeedsConfirm('editor', false), false);
  assert.equal(signOutNeedsConfirm('setup', false), true);
  assert.equal(leaveNeedsConfirm('setup'), true);
  assert.equal(leaveNeedsConfirm('editor'), false);
  assert.equal(leaveNeedsConfirm('working'), false);
  assert.equal(stageTab('setup', 'projects'), 'editor');
});
test('#renders', () => assert.deepEqual(parseRoute('#renders'), { tab: 'renders', sub: 'new' }));

test('I2: editor hotkeys only on the Editor tab with no dialog open', async () => {
  const { editorKeysOn } = await import('../src/lib/route.ts');
  assert.equal(editorKeysOn('editor', false), true);
  assert.equal(editorKeysOn('projects', false), false, 'Projects tab: the hidden editor ignores B / Delete');
  assert.equal(editorKeysOn('library', false), false);
  assert.equal(editorKeysOn('editor', true), false, 'a dialog (New video, template picker) is open');
});
