import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoBroll, scoreRow, stem, BETTER_PICKS_ENABLED } from '../src/lib/automatch.ts';
import { parseClipName } from '../src/lib/brollname.ts';
import type { LibRow } from '../src/lib/libindex.ts';
import type { Edit, Shot } from '../src/lib/style.ts';

const row = (id: string, name: string, orientation: LibRow['orientation'] = ''): LibRow & { fields: ReturnType<typeof parseClipName> } => ({
  id, name, tab: 'broll', folder_path: '', mime: 'video/mp4', size: null, duration_s: 5, width: null, height: null, orientation,
  thumb_id: '', preview_id: '', subject: '', mood: '', colour: '', bpm: null, people: null, license: '', updated: '',
  fields: parseClipName(name, ''),
});
const shot = (key: string, outS: number, outE: number, text: string, hook = false): Shot =>
  ({ key, outS, outE, layout: 'full', auto: 'full', zoom: 1, text, kw: '', ...(hook ? { mg: { kind: 'hook', text } } : {}) }) as unknown as Shot;
const edit = (shots: Shot[]): Edit => ({ duration: 30, segs: [], words: [], shots, caps: [], hookEnd: 2 });

const rows = [row('a', 'nature_forest_walking_01.mp4'), row('b', 'business_meeting_handshake-with-client_01.mp4')];

test('stem strips suffixes', () => {
  assert.equal(stem('Closing'), 'clos');
  assert.equal(stem('deals'), 'deal');
  assert.equal(stem('worked'), 'work');
});

test('picks the matching row', () => {
  const r = autoBroll(edit([shot('s1', 3, 6, 'we closed the deal with the client')]), rows);
  assert.equal(r.placements.length, 1);
  assert.equal(r.placements[0].rowId, 'b');
  assert.deepEqual([r.placements[0].shotKey, r.placements[0].start, r.placements[0].end], ['s1', 3, 6]);
});

test('synonyms bridge words', () => {
  assert.ok(scoreRow(['team'], row('x', 'office_room_colleagues-talking_01.mp4')) > 0);
  assert.ok(scoreRow(['money'], row('y', 'finance_bank_counting-cash_01.mp4')) > 0);
});

test('no row used twice', () => {
  const r = autoBroll(edit([shot('s1', 3, 6, 'client handshake'), shot('s2', 7, 10, 'client handshake')]), rows);
  assert.equal(r.placements.length, 1);
  assert.equal(new Set(r.placements.map((p) => p.rowId)).size, r.placements.length);
});

test('hook shot and short shots are skipped', () => {
  const r = autoBroll(edit([shot('h', 0, 4, 'client handshake', true), shot('s', 4, 5, 'client handshake')]), rows);
  assert.deepEqual(r.placements, []);
});

test('no index gives a reason, never throws', () => {
  assert.deepEqual(autoBroll(edit([shot('s1', 3, 6, 'client')]), []), { placements: [], reason: 'No B-roll index yet. Say "refresh library", or connect Drive.' });
});

test('zero score is never placed', () => {
  assert.deepEqual(autoBroll(edit([shot('s1', 3, 6, 'quantum physics')]), rows).placements, []);
});

test('deterministic ties by id; aspect only breaks ties', () => {
  const t = [row('z', 'x_y_client_01.mp4', 'landscape'), row('m', 'x_y_client_02.mp4', 'portrait')];
  const e = edit([shot('s1', 3, 6, 'client')]);
  assert.equal(autoBroll(e, t).placements[0].rowId, 'm');
  assert.equal(autoBroll(e, t, { aspect: '16:9' }).placements[0].rowId, 'z');
  assert.equal(autoBroll(e, [...t].reverse()).placements[0].rowId, 'm');
});

test('better picks stay hidden', () => assert.equal(BETTER_PICKS_ENABLED, false));
