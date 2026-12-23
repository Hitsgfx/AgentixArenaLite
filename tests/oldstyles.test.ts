import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { readableName, FAMILY_GROUPS, loadOldStyles } from '../src/lib/oldstyles.ts';

test('readableName drops the family and title-cases', () => {
  assert.equal(readableName('r3-blueprint'), 'Blueprint');
  assert.equal(readableName('st-team-blue-split'), 'Team Blue Split');
  assert.equal(readableName('ac-soft-split2'), 'Soft Split 2');
});

test('every family has a theme name', () => {
  assert.deepEqual(Object.keys(FAMILY_GROUPS).sort(), ['ac', 'r2', 'r3', 'st', 'tpl', 'tr']);
  assert.equal(FAMILY_GROUPS.r3, 'Brand themes');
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

test('loadOldStyles returns the harvested list', () => withFetch(async () => Response.json([{ id: 'r3-signal', family: 'r3', name: 'Signal', group: 'Brand themes', look: { packId: 'signal' }, previews: {} }]), async () => {
  const s = await loadOldStyles();
  assert.equal(s.length, 1);
  assert.equal(s[0].look?.packId, 'signal');
}));
test('loadOldStyles falls back to the shipped ready set when the private file is missing', () => withFetch(async (u: RequestInfo | URL) =>
  String(u).startsWith('/local/') ? new Response('', { status: 404 }) : new Response(JSON.stringify([{ id: 'r3-x' }])), async () => {
  assert.deepEqual((await loadOldStyles()).map((x) => x.id), ['r3-x']);
}));
test('shipped looks: unique ids, and every preview file is there', () => {
  const s = JSON.parse(readFileSync('public/looks/classic/old-styles.json', 'utf8')) as { id: string; previews: Record<string, { still: string; motion: string }> }[];
  assert.equal(new Set(s.map((x) => x.id)).size, s.length);
  assert.ok(s.some((x) => x.id === 'TPL_081'));
  for (const x of s) for (const v of Object.values(x.previews)) for (const f of [v.still, v.motion]) assert.ok(existsSync('public' + f), f);
});
