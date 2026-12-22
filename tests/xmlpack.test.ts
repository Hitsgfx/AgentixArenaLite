import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { buildLayeredXml, graphicRanges, capStills, pathUrl, type PkgMedia } from '../src/lib/xmlpack.ts';
import { makeZip, crc32 } from '../src/lib/zip.ts';

const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const words = T.map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 }));
const edit = buildEdit(words, 10, PACKS[0], 1, { edits: { w12: { layout: 'broll' as const, broll: { id: 'b1', mode: 'full' as const } } } });
const m = (path: string, kind: PkgMedia['kind'], dur = 10): PkgMedia => ({ path, w: 1920, h: 1080, dur, kind });

test('pathUrl: absolute Mac path, spaces encoded; empty root = bare name', () => {
  assert.equal(pathUrl('/Users/me/Down loads/', 'My Edit/Raw/a b.mp4'), 'file://localhost/Users/me/Down%20loads/My%20Edit/Raw/a%20b.mp4');
  assert.equal(pathUrl('', 'My Edit/Raw/a b.mp4'), 'file://localhost/a%20b.mp4');
});

test('graphicRanges: merged, sorted, only non-native shots unless keyed', () => {
  const r = graphicRanges(edit);
  for (let i = 1; i < r.length; i++) assert.ok(r[i].s > r[i - 1].e, 'merged and sorted');
  const nonNative = edit.shots.filter((s) => s.mg || !['full', 'punch', 'broll'].includes(s.layout));
  for (const s of nonNative) assert.ok(r.some((x) => s.outS >= x.s - 1e-6 && s.outE <= x.e + 1e-6), `shot ${s.key} covered`);
  const all = graphicRanges(edit, { keyed: true });
  assert.equal(all.length, 1);
  assert.ok(Math.abs(all[0].s - edit.shots[0].outS) < 1e-6 && Math.abs(all[0].e - edit.duration) < 1e-6);
});

test('graphicRanges: AI-edit scenes that draw something are rendered, plain ones stay native', () => {
  const scene = (key: string, outS: number, scene: object) => ({ key, outS, outE: outS + 2, layout: 'full' as const, auto: 'full' as const, zoom: 1, text: '', kw: '', scene: { start: outS, ...scene } });
  const shots = [scene('a', 0, { on: 'face' }), scene('b', 2, { on: 'page', graphic: { kind: 'text', words: [] } }), scene('c', 4, { on: 'clip' }), scene('d', 6, { on: 'face', title: { lines: [{ text: 'HI', at: 6 }] } })];
  assert.deepEqual(graphicRanges({ ...edit, duration: 8, shots } as typeof edit), [{ s: 2, e: 4 }, { s: 6, e: 8 }]);
});

test('capStills: back to back inside each caption group, t inside [s,e)', () => {
  const st = capStills(edit);
  assert.ok(st.length >= edit.caps.length);
  for (const x of st) assert.ok(x.t >= x.s && x.t < x.e);
  for (const c of edit.caps) {
    const mine = st.filter((x) => x.s >= c.outS - 1e-6 && x.e <= c.outE + 1e-6);
    for (let i = 1; i < mine.length; i++) assert.ok(Math.abs(mine[i].s - mine[i - 1].e) < 1e-6);
  }
});

test('buildLayeredXml: 4 named video + 3 audio tracks, media linked by path', () => {
  const root = '/Users/me/Downloads';
  const xml = buildLayeredXml({
    edit, name: 'Test & Co', W: 1080, H: 1920, root,
    main: m('Test/Raw/talk.mp4', 'video'),
    brolls: new Map([['b1', m('Test/01_Assets/B-roll/city.mp4', 'video', 4)]]),
    graphics: { media: m('Test/01_Assets/Graphics/look.mp4', 'video', edit.duration), ranges: graphicRanges(edit) },
    captions: capStills(edit).map((c, i) => ({ media: { ...m(`Test/01_Assets/Captions/cap_${i}.png`, 'image'), w: 1080, h: 1920 }, s: c.s, e: c.e })),
    music: m('Test/01_Assets/Audio/music.wav', 'audio'), sfx: m('Test/01_Assets/Audio/sfx.wav', 'audio'),
  });
  const names = [...xml.matchAll(/MZ\.TrackName="([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual(names, ['V1 Main video', 'V2 B-roll', 'V3 Text + MG', 'V4 Captions', 'A1 Voice', 'A2 Music', 'A3 SFX']);
  assert.ok(/<name>Test &amp; Co<\/name>/.test(xml), String(/<name>Test &amp; Co<\/name>/));
  assert.ok(/file:\/\/localhost\/Users\/me\/Downloads\/Test\/Raw\/talk\.mp4/.test(xml), String(/file:\/\/localhost\/Users\/me\/Downloads\/Test\/Raw\/talk\.mp4/));
  assert.ok(/B-roll\/city\.mp4/.test(xml), String(/B-roll\/city\.mp4/));
  assert.ok(!/<file id="broll-b1">.*?<audio>.*?<\/file>/.test(xml.split('</file>').find((x) => x.includes('broll-b1')) + '</file>'), 'B-roll declared silent');
  assert.ok(/<alphatype>straight<\/alphatype>/.test(xml), String(/<alphatype>straight<\/alphatype>/));
  // each file is defined once, then referenced
  assert.equal((xml.match(/<file id="main">/g) ?? []).length, 1);
  // every clip's end is after its start
  for (const c of xml.matchAll(/<start>(\d+)<\/start><end>(\d+)<\/end>/g)) assert.ok(+c[2] > +c[1]);
  // tags balance
  for (const tag of ['track', 'clipitem', 'file', 'media', 'video', 'audio']) {
    const open = (xml.match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length;
    const close = (xml.match(new RegExp(`</${tag}>`, 'g')) ?? []).length;
    const selfc = (xml.match(new RegExp(`<${tag} [^>]*/>`, 'g')) ?? []).length;
    assert.equal(open - selfc, close, tag);
  }
});

test('crc32 known value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('makeZip: valid store-only archive that unzip can read', async () => {
  const zip = await makeZip([{ path: 'Pkg/Source/a.xml', data: '<x/>' }, { path: 'Pkg/Raw/b.bin', data: new Blob([new Uint8Array([1, 2, 3])]) }]);
  const { writeFileSync, mkdtempSync, readFileSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'zip-'));
  writeFileSync(join(dir, 't.zip'), new Uint8Array(await zip.arrayBuffer()));
  execFileSync('unzip', ['-q', '-t', join(dir, 't.zip')]);
  execFileSync('unzip', ['-q', join(dir, 't.zip'), '-d', join(dir, 'out')]);
  assert.equal(readFileSync(join(dir, 'out/Pkg/Source/a.xml'), 'utf8'), '<x/>');
  assert.deepEqual([...readFileSync(join(dir, 'out/Pkg/Raw/b.bin'))], [1, 2, 3]);
});
