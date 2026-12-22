import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rowsFromCsv, type LibRow } from '../src/lib/libindex.ts';
import { FOLDER_TABS, TAG_COLUMNS, tabOf, isJunk, orientationOf, subjectOf, mergeRows, toCsv, estimateBpm, colourName,
  libraryPath, dropGuard, headerProblem, nameMismatches, failGate } from '../src/lib/librefresh.ts';

const row = (o: Partial<LibRow>): LibRow => ({
  id: 'X', name: 'a.mp4', tab: 'broll', folder_path: 'B-Rolls', mime: 'video/mp4', size: null, duration_s: null,
  width: null, height: null, orientation: '', thumb_id: '', preview_id: '', subject: '', mood: '', colour: '',
  bpm: null, people: null, license: '', updated: '', ...o,
});

test('tabOf: first segment, ignores (N) count', () => {
  assert.equal(tabOf('B-Rolls (1660)/City'), 'broll');
  assert.equal(tabOf('Subtitles (625)'), null);
  assert.equal(tabOf('Video Templates'), 'templates');
  assert.equal(tabOf(''), null);
  assert.equal(tabOf('_previews'), null);
  assert.equal(tabOf('B-Rolls  [1912]/B-ROLL NOV 30 [1660]'), 'broll');
  assert.equal(tabOf('B-Rolls [1912] (3)'), 'broll');
  assert.equal(Object.keys(FOLDER_TABS).length, 6);
});
test('isJunk', () => {
  assert.equal(isJunk('._clip.mp4'), true);
  assert.equal(isJunk('render.cfa'), true);
  assert.equal(isJunk('.DS_Store'), true);
  assert.equal(isJunk('clip.mp4'), false);
});
test('orientationOf', () => {
  assert.equal(orientationOf(1080, 1920), 'portrait');
  assert.equal(orientationOf(1000, 1030), 'square');
  assert.equal(orientationOf(1080, 1080), 'square');
  assert.equal(orientationOf(1920, 1080), 'landscape');
  assert.equal(orientationOf(null, 1080), '');
});
test('subjectOf', () => {
  assert.equal(subjectOf('City_Night_4K_final.mp4', 'B-Rolls/Urban'), 'city;night;urban');
  assert.equal(subjectOf('rain-1080p-h264 copy 2.mov', 'B-Rolls (12)'), 'rain');
});
test('mergeRows keeps hand tags, follows fresh, drops gone rows', () => {
  assert.deepEqual(TAG_COLUMNS, ['subject', 'mood', 'colour', 'bpm', 'people', 'license']);
  const old = [row({ id: 'X1', mood: 'calm', subject: 'hand', preview_id: 'P1', people: false }), row({ id: 'GONE' })];
  const fresh = [row({ id: 'NEW' }), row({ id: 'X1', mood: '', subject: 'auto', bpm: 90 })];
  const m = mergeRows(old, fresh);
  assert.deepEqual(m.map((r) => r.id), ['NEW', 'X1']);
  assert.equal(m[1].mood, 'calm'); assert.equal(m[1].subject, 'hand');
  assert.equal(m[1].bpm, 90); assert.equal(m[1].people, false); assert.equal(m[1].preview_id, 'P1');
});
test('toCsv round-trips through rowsFromCsv', () => {
  const rows = [
    row({ id: 'X1', name: 'Clip, "one"\nB.mp4', size: 123, duration_s: 4.5, width: 1080, height: 1920, orientation: 'portrait', people: true, bpm: 120 }),
    row({ id: 'X2', tab: 'sfx', people: false }),
    row({ id: 'X3', tab: 'music' }),
  ];
  assert.deepEqual(rowsFromCsv(toCsv(rows)), rows);
});
test('estimateBpm: 120 BPM click track; null under 4 s', () => {
  const sr = 11025, mono = new Float32Array(sr * 10);
  for (let t = 0; t < 10; t += 0.5) {
    const s = Math.round(t * sr);
    for (let i = 0; i < 200 && s + i < mono.length; i++) mono[s + i] = Math.sin(i * 0.8) * Math.exp(-i / 40);
  }
  const b = estimateBpm(mono, sr);
  assert.ok(b !== null && Math.abs(b - 120) <= 2, `got ${b}`);
  assert.equal(estimateBpm(new Float32Array(sr * 2), sr), null);
});
test('colourName', () => {
  assert.deepEqual([[220, 30, 30], [240, 140, 20], [30, 160, 60], [30, 80, 220], [10, 10, 10], [245, 245, 245], [128, 128, 128], [100, 60, 20], [230, 100, 180]].map(([r, g, b]) => colourName(r, g, b)),
    ['red', 'orange', 'green', 'blue', 'black', 'white', 'grey', 'brown', 'pink']);
});
test('libraryPath: root or one container deep, never under an excluded folder', () => {
  assert.equal(libraryPath(['B-Rolls (10)', 'City']), 'B-Rolls (10)/City');
  assert.equal(libraryPath(['Team Folder', 'SFX', 'Hits']), 'SFX/Hits');
  assert.equal(libraryPath(['Images Ai model Training', 'Set A', 'Lower Third']), '');
  assert.equal(libraryPath(['Images Ai model Training (1024)', 'Lower Third']), '');
  assert.equal(libraryPath(['Team Folder', 'Subtitles (3)', 'B-Rolls']), '');
  assert.equal(libraryPath(['B-Rolls', 'Subtitles']), '');
  assert.equal(libraryPath(['Outer', 'Inner', 'B-Rolls']), '');
  assert.equal(libraryPath(['_previews']), '');
  assert.equal(libraryPath([]), '');
});
test('dropGuard: refuses to drop more than 20% of old rows unless forced', () => {
  assert.equal(dropGuard(0, 0, false), null);
  assert.equal(dropGuard(100, 80, false), null);
  assert.match(dropGuard(100, 79, false) ?? '', /21 of 100/);
  assert.equal(dropGuard(100, 0, true), null);
});
test('headerProblem: non-empty sheet must keep id, tab and every tag header', () => {
  const ok = 'id,name,tab,subject,mood,colour,bpm,people,license\n';
  assert.equal(headerProblem(''), null);
  assert.equal(headerProblem(ok), null);
  assert.match(headerProblem('id,tab,subject,colour,bpm,people,license\nX1,broll') ?? '', /mood/);
  assert.match(headerProblem('ID,tab,subject,mood,colour,bpm,people,license\n') ?? '', /\bid\b/);
});
test('nameMismatches counts rows whose name changed or vanished on read-back', () => {
  const w = [row({ id: 'A', name: '=sum.mp4' }), row({ id: 'B', name: 'b.mp4' }), row({ id: 'C' })];
  assert.equal(nameMismatches(w, [row({ id: 'A', name: '#ERROR!' }), row({ id: 'B', name: 'b.mp4' })]), 2);
});
test('failGate stops after 5 failures in a row and reports only the first', () => {
  const g = failGate();
  assert.equal(g.fail('boom'), true); assert.equal(g.fail('again'), false);
  g.fail('x'); g.fail('x'); g.ok();
  for (let i = 0; i < 4; i++) g.fail('x');
  assert.equal(g.stopped, false); assert.equal(g.failed, 8);
  g.fail('x');
  assert.equal(g.stopped, true); assert.equal(g.first, 'boom');
});
test('save-time merge: mergeRows(sheet, ours) keeps team edits typed mid-run and our new preview_id/colour', () => {
  const sheet = [row({ id: 'A', mood: 'calm', preview_id: '' })];
  const ours = [row({ id: 'A', mood: '', preview_id: 'P9', colour: 'blue' })];
  const [m] = mergeRows(sheet, ours);
  assert.equal(m.mood, 'calm'); assert.equal(m.preview_id, 'P9'); assert.equal(m.colour, 'blue');
});
