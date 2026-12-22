import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { buildLayeredXml, graphicStills, capStills, pathUrl, uncut, layers, type PkgMedia, type PkgXmlOpts, clipRange, coverPlace } from '../src/lib/xmlpack.ts';
import { buildPrproj, captionText } from '../src/lib/prproj.ts';
import { readFileSync } from 'node:fs';
import { makeZip, crc32 } from '../src/lib/zip.ts';

const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const words = T.map((w, i) => ({ w, s: i * 0.5, e: i * 0.5 + 0.4 }));
const edit = buildEdit(words, 10, PACKS[0], 1, { edits: { w12: { layout: 'broll' as const, broll: { id: 'b1', mode: 'full' as const } } } });
const m = (path: string, kind: PkgMedia['kind'], dur = 10): PkgMedia => ({ path, w: 1920, h: 1080, dur, kind });

test('pathUrl: absolute Mac path, spaces encoded; empty root = bare name', () => {
  assert.equal(pathUrl('/Users/me/Down loads/', 'My Edit/Raw/a b.mp4'), 'file://localhost/Users/me/Down%20loads/My%20Edit/Raw/a%20b.mp4');
  assert.equal(pathUrl('', 'My Edit/Raw/a b.mp4'), 'file://localhost/a%20b.mp4');
});

test('uncut: every shot and word goes back to where it was spoken, with no gap between shots', () => {
  const cut = { ...edit, segs: [{ srcS: 1, srcE: 4, outS: 0, outE: 3 }, { srcS: 6, srcE: 6 + edit.duration - 3, outS: 3, outE: edit.duration }] };
  const u = uncut(cut, 20);
  assert.deepEqual([u.segs.length, u.duration, u.shots[0].outS, u.shots.at(-1)!.outE], [1, 20, 0, 20]);
  for (let i = 1; i < u.shots.length; i++) assert.equal(u.shots[i].outS, u.shots[i - 1].outE);
  cut.words.forEach((w, i) => assert.ok(Math.abs(u.words[i].s - (w.s < 3 ? w.s + 1 : w.s + 3)) < 1e-6));
});

test('graphicStills: a new still when a card comes in, none skipped, one for a counter', () => {
  const scene = (key: string, outS: number, scene: object) => ({ key, outS, outE: outS + 4, layout: 'full' as const, auto: 'full' as const, zoom: 1, text: '', kw: '', scene: { start: outS, on: 'page', ...scene } });
  const shots = [scene('a', 0, { graphic: { kind: 'tiles', head: '', items: [{ text: 'A', at: 0.1 }, { text: 'B', at: 2 }] } }), scene('b', 4, { graphic: { kind: 'count', value: 5, label: 'X', at: 5, to: 6 } })];
  const st = graphicStills({ ...edit, duration: 8, shots } as unknown as typeof edit);
  assert.deepEqual(st.map((x) => [x.s, x.e, x.first]), [[0, 2, true], [2, 4, false], [4, 8, true]]);
  for (const x of st) assert.ok(x.t > x.s && x.t < x.e);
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

const sampleText = /<FormattedTextData[^>]*>([^<]*)/.exec(JSON.parse(readFileSync(new URL('../src/lib/prproj.template.json', import.meta.url), 'utf8')).xml)![1].trim();
const opts = (root: string): PkgXmlOpts => {
  const whole = uncut(edit, 10), pic = (n: string) => ({ ...m(`Test/01_Assets/${n}.png`, 'image', 1), w: 1080, h: 1920 }), place = { scale: 180, x: 600, y: 960 };
  return {
    edit: whole, name: 'Test & Co', W: 1080, H: 1920, root, main: { ...m('Test/Raw/talk.mp4', 'video'), channels: 1 },
    places: whole.shots.map(() => ({ from: place, to: { ...place, scale: 190 } })), brolls: [{ media: m('Test/01_Assets/B-roll/city.mp4', 'video', 4), s: 2, e: 4, in: 0 }],
    backgrounds: [{ media: pic('bg'), s: 0, e: 2 }], graphics: [{ media: pic('t1'), s: 0, e: 1, enter: 'pop' }, { media: pic('t2'), s: 1, e: 2 }],
    captions: capStills(edit).map((c, i) => ({ media: pic(`cap_${i}`), s: c.s, e: c.e })), music: m('Test/01_Assets/Audio/music.wav', 'audio'), sfx: m('Test/01_Assets/Audio/sfx.wav', 'audio'),
    srt: { path: 'Test/Source/Test.srt', help: pic('help'), cues: [{ s: 0, e: 1, text: 'Hi & bye' }, { s: 1, e: 2.5, text: 'Déjà vu' }] },
  };
};

test('buildLayeredXml: 5 named video + 3 stereo audio layers, the main video cut at shots and its voice whole', () => {
  const o = opts('/Users/me/Downloads'), xml = buildLayeredXml(o), L = layers(o);
  const names = [...xml.matchAll(/MZ\.TrackName="([^"]+)"/g)].map((x) => x[1]);
  assert.deepEqual([...new Set(names)], ['V1 Main video', 'V2 B-roll', 'V3 Background', 'V4 Text + graphics', 'V5 Captions', 'A1 Voice', 'A2 Music', 'A3 SFX']);
  assert.equal(L.video[0].clips.length, o.edit.shots.length);
  L.video[0].clips.forEach((c) => assert.equal(c.in, c.start)); // nothing cut out: source time = timeline time
  assert.deepEqual(L.audio[0].clips.map((c) => [c.start, c.end]), [[0, 300]]);
  assert.ok(xml.includes('file://localhost/Users/me/Downloads/Test/Raw/talk.mp4') && xml.includes('<name>Test &amp; Co</name>'));
  assert.ok(xml.includes('<horiz>0.031250</horiz>')); // 60 px right of the middle, in source widths
  for (const c of xml.matchAll(/<start>(\d+)<\/start><end>(\d+)<\/end>/g)) assert.ok(+c[2] > +c[1]);
  for (const tag of ['track', 'clipitem', 'file', 'media', 'video', 'audio']) {
    const n = (r: string) => (xml.match(new RegExp(r, 'g')) ?? []).length;
    assert.equal(n(`<${tag}[ >]`) - n(`<${tag} [^>]*/>`), n(`</${tag}>`), tag);
  }
});

test('buildPrproj: every clip and file is written once, every reference lands, and nothing of the sample is left', () => {
  const o = opts(''), x = buildPrproj(o, JSON.parse(readFileSync(new URL('../src/lib/prproj.template.json', import.meta.url), 'utf8')).xml), L = layers(o);
  const body = x.slice(x.search(/^\t<RootProjectItem Object/m)), ids = [...body.matchAll(/^\t<\w+ Object(?:U?)ID="([^"]+)"/gm)].map((k) => k[1]), all = new Set([...x.matchAll(/Object(?:U?)ID="([^"]+)"/g)].map((k) => k[1]));
  assert.equal(new Set(ids).size, ids.length);
  for (const r of x.matchAll(/Object(?:U?)Ref="([^"]+)"/g)) assert.ok(all.has(r[1]), r[1]);
  const n = (t: string) => (x.match(new RegExp(`^\\t<${t} Object`, 'gm')) ?? []).length;
  assert.equal(n('VideoClipTrackItem'), L.video.flatMap((t) => t.clips).length);
  assert.equal(n('AudioClipTrackItem'), 3);
  assert.ok(!/PSRT|PSTEREO|PSILENT|PIMG|PWAV|TPLSEQ|\/Users\/(?!Shared\/)|\/private\//.test(x));
  const bins = [...x.matchAll(/^\t<BinProjectItem [^]*?^\t<\/BinProjectItem>/gm)].map((b) => [/<Name>([^<]*)/.exec(b[0])![1], b[0].match(/<Item Index/g)!.length]);
  assert.deepEqual(bins, [['01 Main video', 1], ['02 B-roll', 1], ['03 Background', 1], ['04 Text + graphics', 2], ['05 Captions', o.captions.length], ['06 Music', 1], ['07 SFX', 1], ['08 Text edit', 2]]);
  assert.equal(/<RootProjectItem Object[^]*?<\/RootProjectItem>/.exec(x)![0].match(/<Item Index/g)!.length, 9); // the sequence, alone, and the bins
  const said = [...x.matchAll(/<FormattedTextData[^>]*>([^<]*)/g)].map((k) => new TextDecoder().decode(Uint8Array.from(atob(k[1].trim()), (c) => c.charCodeAt(0))));
  assert.ok(said.length === 2 && said[0].includes('Hi & bye\0') && said[1].includes('Déjà vu\0'));
  assert.equal(captionText(sampleText, 'Hello two').length % 8, atob(sampleText).length % 8); // the block grows in eights, so what is inside stays aligned
  const again = buildPrproj(o, JSON.parse(readFileSync(new URL('../src/lib/prproj.template.json', import.meta.url), 'utf8')).xml), uids = (t: string) => [...t.matchAll(/ObjectUID="([^"]+)"/g)].map((k) => k[1]);
  assert.deepEqual(uids(x).filter((i) => uids(again).includes(i)), []); // two projects open together never share an id
  assert.ok(x.includes('<Name>Test &amp; Co</Name>') && x.includes('<RelativePath>./Raw/talk.mp4</RelativePath>'));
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

test('a placed clip stops at its own last frame, and a picture lasts as long as it is asked to', () => {
  assert.deepEqual(clipRange(10, 18, 1, { kind: 'video', dur: 5 }), { s: 10, e: 14 });
  assert.deepEqual(clipRange(10, 12, 0, { kind: 'video', dur: 5 }), { s: 10, e: 12 });
  assert.deepEqual(clipRange(10, 18, 0, { kind: 'image', dur: 0 }), { s: 10, e: 18 });
});
test('a clip in a window covers it and sits on its centre, live in both files', () => {
  const p = coverPlace({ x: 100, y: 200, w: 800, h: 450 }, { w: 1920, h: 1080 });
  assert.deepEqual([+p.scale.toFixed(3), p.x, p.y], [41.667, 500, 425]);
  const o = opts('/Users/me/Downloads'), v2 = (b: object) => layers({ ...o, brolls: [{ ...o.brolls[0], ...b }] }).video[1].clips[0];
  assert.deepEqual(v2({ place: p }).pos, [{ f: 0, x: 500, y: 425 }]);
  assert.equal(v2({ place: p }).scale![0].v, p.scale);
  assert.equal(v2({}).pos, undefined); // full frame: centred
});
