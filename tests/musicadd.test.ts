import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addMusic, addSfx, tooBig, musicReplaced, MAX_AUDIO } from '../src/lib/musicadd.ts';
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
  assert.deepEqual(items[0].props, { auto: false, bed: true, name: 'song.mp3', size: 3e6 });
  assert.equal(r.p.sound!.music, 'off');
  assert.deepEqual(r.p.sound!.sfx, ['whoosh']);
});

test('addMusic (R35): finds a renamed auto item (~auto), replaces an earlier + bed, keeps a hand stinger at 12 s', () => {
  const bed: Item = { id: 'b', start: 0, end: 20, asset: { kind: 'gen', id: 'keys' }, props: { auto: false, bed: true, name: 'Soft keys' } };
  const sting: Item = { id: 's', start: 12, end: 14, asset: { kind: 'gen', id: 'rise' }, props: { auto: false, name: 'Sting' } };
  const t0 = tl([bed, sting, autoMusic('auto:music~auto')]);
  assert.deepEqual(musicReplaced(t0, p, 'bold'), ['Bright idea', 'Soft keys']); // bold's auto track, then the old bed
  const r = addMusic(t0, p, 'bold', { kind: 'gen', id: 'rise' }, 20, { name: 'Slow rise' });
  const items = r.tl.tracks.find((t) => t.kind === 'music')!.items;
  assert.deepEqual(items.map((i) => i.id === 's' ? 's' : i.asset), ['s', { kind: 'gen', id: 'rise' }]);
  assert.equal(r.p.sound!.music, 'off');
  assert.deepEqual(musicReplaced(tl([sting]), { sound: { music: 'off' } } as unknown as Project, 'bold'), []); // nothing to replace
});

test('a muted or locked first track is skipped: the item lands on the next live track, or a new one', () => {
  const t0: Timeline = { ...tl([autoMusic()]), tracks: [...tl([autoMusic()]).tracks.map((t) => (t.kind === 'music' ? { ...t, muted: true } : t)), tr('music', [], { id: 'm2' })] };
  const r = addMusic(t0, p, 'bold', { kind: 'gen', id: 'keys' }, 10, {});
  const [m1, m2] = r.tl.tracks.filter((t) => t.kind === 'music');
  assert.equal(m1.items.length, 0); // the auto item went (detached), nothing new on the muted track
  assert.equal(m2.items.length, 1);
  const locked: Timeline = { ...tl(null), tracks: tl(null).tracks.map((t) => (t.kind === 'sfx' ? { ...t, locked: true } : t)) };
  const sfx = addSfx(locked, { kind: 'gen', id: 'pop' }, 1, 0.5, 10, {}).tracks.filter((t) => t.kind === 'sfx');
  assert.equal(sfx.length, 2);
  assert.equal(sfx[0].items.length, 0);
  assert.equal(sfx[1].items.length, 1);
  assert.equal(sfx[1].muted, false);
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
