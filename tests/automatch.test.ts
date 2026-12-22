import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoBroll, placeAuto, placeClip, NO_BROLL_INDEX, scoreRow, stem, BETTER_PICKS_ENABLED } from '../src/lib/automatch.ts';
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
  assert.equal(scoreRow(['team'], row('x', 'office_room_colleagues-talking_01.mp4')), 0); // synonym only
  assert.ok(scoreRow(['team', 'talking'], row('x', 'office_room_colleagues-talking_01.mp4')) > 1);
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
  assert.deepEqual(autoBroll(edit([shot('s1', 3, 6, 'client')]), []), { placements: [], reason: NO_BROLL_INDEX });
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

test('synonym-only and stopword-only beats are not placed', () => {
  assert.deepEqual(autoBroll(edit([shot('s', 3, 6, 'money team')]), [row('y', 'finance_bank_counting-cash_01.mp4'), row('x', 'office_room_colleagues_01.mp4')]).placements, []);
  assert.deepEqual(autoBroll(edit([shot('s', 3, 6, 'people really know')]), [row('p', 'x_y_people-really_01.mp4')]).placements, []);
});

test('prototype-named words never throw', () => {
  const r = autoBroll(edit([shot('s', 3, 6, 'constructor toString __proto__ hasOwnProperty client')]), rows);
  assert.equal(r.placements[0].rowId, 'b');
});

test('R46: a shot carrying an MG (stat/list/word lockup) gets no auto B-roll; a plain shot does', () => {
  const mgShot = { ...shot('m', 4, 8, 'client handshake'), mg: { kind: 'stat', text: '10%' } } as unknown as Shot;
  const r = autoBroll(edit([mgShot, shot('p', 9, 12, 'client handshake')]), rows);
  assert.deepEqual(r.placements.map((p) => p.shotKey), ['p']);
});

test('a B-roll spot with no matching words takes a clip on the video\'s subject; other shots stay on the speaker', () => {
  const lib = [{ ...row('tech', 'hands-on-screen-01.mp4'), folder_path: 'P2_AI-SaaS-Technology [52]' }, { ...row('food', 'chef-plating-01.mp4'), folder_path: 'Food [138]' }];
  const spot = { ...shot('p', 3, 6, 'so this saves hours'), hint: { query: '', prompt: '', pick: true } } as unknown as Shot;
  const e = edit([shot('h', 0, 3, 'chatgpt prompts', true), spot, shot('n', 6, 9, 'and that is all')]);
  assert.deepEqual(autoBroll(e, lib).placements.map((p) => [p.shotKey, p.rowId]), [['p', 'tech']]);
});

test('a clip over a big-word shot drops that word (captions wait while it is up); inside a phone it keeps the title', () => {
  const tl = { version: 1 as const, tracks: [{ id: 'v', kind: 'video' as const, name: '', items: [{ id: 'm', start: 0, end: 30, srcIn: 0, srcOut: 30, props: {} }], muted: false, hidden: false, locked: false }], shotEdits: {} };
  const lib = [row('b', 'business_meeting_handshake-with-client_01.mp4')];
  const word = { ...shot('w', 3, 6, 'client handshake'), mg: { kind: 'word', small: '', big: 'client', order: 'sb' }, hint: { query: '', prompt: '', pick: true } } as unknown as Shot;
  const phone = { ...shot('f', 3, 6, 'client handshake'), layout: 'phone', mg: { kind: 'keyword', text: 'client', icon: 'x' } } as unknown as Shot;
  const a = placeAuto(tl, autoBroll(edit([word]), lib).placements, lib), b = placeAuto(tl, autoBroll(edit([phone]), lib).placements, lib);
  assert.deepEqual(a.shotEdits, { w: { mg: null } });
  assert.deepEqual(b.shotEdits, {});
  const clip = b.tracks.find((t) => t.kind === 'broll')!.items[0];
  assert.equal(clip.props.win, 'phone');
  assert.ok(clip.start > 3);
});

test('placeClip puts a picked clip on a new B-roll track over the shot, anchored to its speech', () => {
  const tl = { version: 1 as const, tracks: [{ id: 'v', kind: 'video' as const, name: '', items: [{ id: 'm', start: 0, end: 30, srcIn: 2, srcOut: 32, props: {} }], muted: false, hidden: false, locked: false }], shotEdits: {} };
  const out = placeClip(tl, 's1', 3, 6, { kind: 'local', id: 'a1' }, 'office.mp4');
  const br = out.tracks.find((t) => t.kind === 'broll')!;
  assert.equal(br.items.length, 1);
  const it = br.items[0];
  assert.deepEqual([it.start, it.end, it.anchor, it.asset, it.props.shotKey, it.props.name], [3, 6, { srcS: 5, srcE: 8 }, { kind: 'local', id: 'a1' }, 's1', 'office.mp4']);
});
