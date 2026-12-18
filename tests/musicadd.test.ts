import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMusic, addSfx, tooBig, MAX_AUDIO } from '../src/lib/musicadd.ts';
import type { Timeline, Item } from '../src/lib/tracks.ts';
import type { Project } from '../src/lib/db.ts';

const tr = (kind: string, items: Item[], extra = {}) => ({ id: kind, kind, name: kind, items, muted: false, hidden: false, locked: false, ...extra }) as Timeline['tracks'][number];
const tl = (music: Item[] | null, sfx: Item[] = []): Timeline => ({
  version: 1, shotEdits: {},
  tracks: [tr('video', [{ id: 'v', start: 0, end: 10, srcIn: 0, srcOut: 10, props: { auto: true } }]), ...(music ? [tr('music', music)] : []), tr('sfx', sfx)],
});
const p = { sound: { music: 'auto', musicVol: 0.5, duck: true, sfx: ['whoosh'], sfxVol: 0.5 } } as unknown as Project;
const autoMusic = (id = 'auto:music'): Item => ({ id, start: 0, end: 10, props: { auto: true, music: 'auto' } });

test('addMusic: auto music detached and removed, one music item with the new asset, auto music off', () => {
  const r = addMusic(tl([autoMusic()]), p, 'bold', { kind: 'drive', id: 'd1' }, 9.5, { name: 'song.mp3', size: 3e6 });
  const items = r.tl.tracks.filter((t) => t.kind === 'music').flatMap((t) => t.items);
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].asset, { kind: 'drive', id: 'd1' });
  assert.equal(items[0].start, 0);
  assert.equal(items[0].end, 9.5);
  assert.deepEqual(items[0].props, { auto: false, name: 'song.mp3', size: 3e6 });
  assert.equal(r.p.sound!.music, 'off');
  assert.deepEqual(r.p.sound!.sfx, ['whoosh']);
});

test('addMusic: finds a renamed auto item (~auto) and replaces an earlier hand item, so one bed plays', () => {
  const hand: Item = { id: 'h', start: 0, end: 10, asset: { kind: 'gen', id: 'keys' }, props: { auto: false } };
  const r = addMusic(tl([hand, autoMusic('auto:music~auto')]), p, 'bold', { kind: 'gen', id: 'rise' }, 10, { name: 'Slow rise' });
  const items = r.tl.tracks.find((t) => t.kind === 'music')!.items;
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].asset, { kind: 'gen', id: 'rise' });
  assert.equal(r.p.sound!.music, 'off');
});

test('addMusic: no auto music leaves the project alone; no music track makes one', () => {
  const r = addMusic(tl(null), p, 'bold', { kind: 'gen', id: 'keys' }, 10, {});
  const m = r.tl.tracks.filter((t) => t.kind === 'music');
  assert.equal(m.length, 1);
  assert.equal(m[0].items.length, 1);
  assert.equal(r.p, p);
});

test('addSfx: at the given time, the clip length (clipped to the video), other items kept', () => {
  const old: Item = { id: 'o', start: 1, end: 1.5, asset: { kind: 'gen', id: 'pop' }, props: { auto: false } };
  const out = addSfx(tl([], [old]), { kind: 'drive', id: 's1' }, 2, 2.4, 10, { name: 'boom.wav', size: 1e5 });
  const items = out.tracks.find((t) => t.kind === 'sfx')!.items;
  assert.equal(items.length, 2);
  assert.equal(items[1].start, 2);
  assert.ok(Math.abs(items[1].end - 4.4) < 1e-9);
  assert.equal(addSfx(tl([]), { kind: 'gen', id: 'pop' }, 9.95, 0.5, 10, {}).tracks.find((t) => t.kind === 'sfx')!.items[0].end, 10);
});

test('tooBig: over 50 MB refused, unknown size allowed', () => {
  assert.equal(tooBig(MAX_AUDIO + 1), true);
  assert.equal(tooBig(MAX_AUDIO), false);
  assert.equal(tooBig(null), false);
});
