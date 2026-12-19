import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, rowsFromCsv, filterRows, facets, INDEX_COLUMNS, LIB_TABS } from '../src/lib/libindex.ts';

const H = INDEX_COLUMNS.join(',');
const line = (o: Record<string, string>) => INDEX_COLUMNS.map((c) => JSON.stringify(o[c] ?? '')).join(',');
const rows = (...os: Record<string, string>[]) => rowsFromCsv([H, ...os.map(line)].join('\n'));

test('columns and tabs', () => {
  assert.equal(INDEX_COLUMNS.length, 19);
  assert.deepEqual(LIB_TABS.map((t) => t.name), ['B-roll', 'Music', 'SFX', 'Backgrounds', 'Lower thirds', 'Template files']);
});
test('parseCsv: quotes, escapes, CRLF, newline in quotes', () => {
  assert.deepEqual(parseCsv('a,"b,c","d ""q"""\r\n1,"x\ny",3'), [['a', 'b,c', 'd "q"'], ['1', 'x\ny', '3']]);
});
test('trailing empty line gives no phantom row; BOM ignored', () => {
  assert.deepEqual(parseCsv('a,b\n1,2\n'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a,b\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);
  const r = rowsFromCsv('﻿id,tab\nX1,broll\n');
  assert.equal(r.length, 1); assert.equal(r[0].id, 'X1');
});
test('rowsFromCsv maps by header, tolerates reorder/extra/missing', () => {
  const r = rowsFromCsv('name,id,tab,extra,bpm\n"Clip, one",X1,broll,zz,');
  assert.equal(r.length, 1);
  assert.equal(r[0].id, 'X1'); assert.equal(r[0].name, 'Clip, one');
  assert.equal(r[0].bpm, null); assert.equal(r[0].mood, ''); assert.equal(r[0].people, null);
});
test('headers trimmed, matched case-sensitively', () => {
  const r = rowsFromCsv(' id , tab ,Name\nX1,broll,nope');
  assert.equal(r[0].id, 'X1'); assert.equal(r[0].name, '');
});
test('unknown tab or missing id dropped', () => {
  assert.equal(rowsFromCsv('id,tab\nA,subtitles\n,broll\nB,music').length, 1);
});
test('people encoding', () => {
  const p = (v: string) => rowsFromCsv(`id,tab,people\nA,broll,${v}`)[0].people;
  for (const v of ['yes', 'TRUE', ' 1 ']) assert.equal(p(v), true);
  for (const v of ['no', 'False', '0']) assert.equal(p(v), false);
  for (const v of ['', 'maybe']) assert.equal(p(v), null);
});
test('numbers and orientation', () => {
  const r = rowsFromCsv('id,tab,size,duration_s,width,height,bpm,orientation\nA,music,10,2.5,abc,,120,diagonal')[0];
  assert.equal(r.size, 10); assert.equal(r.duration_s, 2.5); assert.equal(r.width, null);
  assert.equal(r.height, null); assert.equal(r.bpm, 120); assert.equal(r.orientation, '');
  assert.equal(rowsFromCsv('id,tab,orientation\nA,broll,portrait')[0].orientation, 'portrait');
});
test('LibRow field order = INDEX_COLUMNS', () => {
  assert.deepEqual(Object.keys(rows({ id: 'A', tab: 'broll' })[0]), [...INDEX_COLUMNS]);
});
test('filterRows text, duration, orientation, bpm, tab', () => {
  const rs = rows(
    { id: '1', name: 'Alpha', tab: 'broll', subject: 'city;night', duration_s: '5', orientation: 'portrait' },
    { id: '2', name: 'Beta', tab: 'broll', subject: 'city', duration_s: '12', orientation: 'landscape' },
    { id: '3', name: 'Gamma', tab: 'broll', folder_path: 'x/CITY', duration_s: '' },
    { id: '4', name: 'Delta', tab: 'music', bpm: '120', duration_s: '3' },
    { id: '5', name: 'Eps', tab: 'music' },
  );
  const ids = (q: Parameters<typeof filterRows>[1]) => filterRows(rs, q).map((r) => r.id);
  assert.deepEqual(ids({ tab: 'broll', text: 'city night' }), ['1']);
  assert.deepEqual(ids({ tab: 'broll', text: 'CITY' }), ['1', '2', '3']);
  assert.deepEqual(ids({ tab: 'broll', minS: 2, maxS: 10 }), ['1']); // null duration fails
  assert.deepEqual(ids({ tab: 'broll', orientation: 'portrait' }), ['1']);
  assert.deepEqual(ids({ tab: 'music', minBpm: 100 }), ['4']); // null bpm fails
  assert.deepEqual(ids({ tab: 'music', maxBpm: 130 }), ['4']);
  assert.deepEqual(ids({ tab: 'music', text: '' }), ['4', '5']);
});
test('facets: split subject, frequency order', () => {
  const rs = rows(
    { id: '1', tab: 'broll', subject: 'city;night', mood: 'calm' },
    { id: '2', tab: 'broll', subject: 'city', mood: 'calm' },
    { id: '3', tab: 'music', subject: 'zzz' },
  );
  const f = facets(rs, 'broll');
  assert.deepEqual(f.subject, ['city', 'night']);
  assert.deepEqual(f.mood, ['calm']);
  assert.deepEqual(f.orientation, []);
});
