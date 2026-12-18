import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPinterest } from '../src/lib/pinterest.ts';

const withFetch = async (f: typeof fetch, run: () => Promise<void>) => {
  const old = globalThis.fetch;
  globalThis.fetch = f;
  try { await run(); } finally { globalThis.fetch = old; }
};

const pin = (id: string, extra: object = {}) => ({ id, name: 'Bold Hook', group: 'Pinterest · Bold', family: 'pinterest', aspects: ['9:16'], look: { packId: 'ignite' }, previews: {}, ...extra });

test('loadPinterest gives [] on a 404', () => withFetch(async () => new Response('', { status: 404 }), async () => {
  assert.deepEqual(await loadPinterest(), []);
}));

test('loadPinterest gives [] on the index.html fallback or a throw', async () => {
  await withFetch(async () => new Response('<!doctype html><html></html>', { status: 200 }), async () => assert.deepEqual(await loadPinterest(), []));
  await withFetch(async () => { throw new TypeError('offline'); }, async () => assert.deepEqual(await loadPinterest(), []));
});

test('loadPinterest keeps valid pins, including look: null ones', () => withFetch(async () => Response.json([pin('pin-a'), pin('pin-b', { look: null, note: 'needs 3D' })]), async () => {
  const ts = await loadPinterest();
  assert.equal(ts.length, 2);
  assert.ok(ts.every((t) => t.family === 'pinterest'));
  assert.equal(ts[1].look, null);
}));

test('loadPinterest drops malformed entries', () => withFetch(async () => Response.json([
  pin('ok'), pin('bad-family', { family: 'reboot' }), pin('bad-aspect', { aspects: ['2:3'] }), pin('no-aspects', { aspects: [] }),
  pin('bad-pack', { look: { packId: 'nope' } }), { id: 'no-name' }, null, 'x',
]), async () => {
  assert.deepEqual((await loadPinterest()).map((t) => t.id), ['ok']);
}));
