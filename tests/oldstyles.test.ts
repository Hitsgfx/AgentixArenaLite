import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readableName, FAMILY_GROUPS, loadOldStyles } from '../src/lib/oldstyles.ts';

test('readableName drops the family and title-cases', () => {
  assert.equal(readableName('r3-blueprint'), 'Blueprint');
  assert.equal(readableName('st-team-blue-split'), 'Team Blue Split');
  assert.equal(readableName('ac-soft-split2'), 'Soft Split 2');
});

test('every family has an Arena group', () => {
  assert.deepEqual(Object.keys(FAMILY_GROUPS).sort(), ['ac', 'r2', 'r3', 'st', 'tpl', 'tr']);
  assert.equal(FAMILY_GROUPS.r3, 'Arena · Brand themes');
});

const withFetch = async (f: typeof fetch, run: () => Promise<void>) => {
  const old = globalThis.fetch;
  globalThis.fetch = f;
  try { await run(); } finally { globalThis.fetch = old; }
};

test('loadOldStyles gives [] on a 404', () => withFetch(async () => new Response('', { status: 404 }), async () => {
  assert.deepEqual(await loadOldStyles(), []);
}));

test('loadOldStyles gives [] when the dev server falls back to index.html', () => withFetch(async () => new Response('<!doctype html><html></html>', { status: 200 }), async () => {
  assert.deepEqual(await loadOldStyles(), []);
}));

test('loadOldStyles gives [] when fetch throws', () => withFetch(async () => { throw new TypeError('offline'); }, async () => {
  assert.deepEqual(await loadOldStyles(), []);
}));

test('loadOldStyles returns the harvested list', () => withFetch(async () => Response.json([{ id: 'r3-signal', family: 'r3', name: 'Signal', group: 'Arena · Brand themes', look: { packId: 'signal' }, previews: {} }]), async () => {
  const s = await loadOldStyles();
  assert.equal(s.length, 1);
  assert.equal(s[0].look?.packId, 'signal');
}));
