import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folderIdOf, handleDrive, parseFolder } from '../src/lib/drivefolder.ts';
import { linkRow, skipFolder } from '../src/lib/librefresh.ts';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const entry = (id: string, href: string, name: string) => `<div class="flip-entry" id="entry-${id}" tabindex="0"><div><a href="${href}" target="_blank"><img src="x"/><div class="flip-entry-title">${name}</div></a></div></div>`;
const PAGE = `<div class="flip-entries">${entry('f1', 'https://drive.google.com/drive/folders/f1', 'Food &amp; drinks [2]')}${entry('v1', 'https://drive.google.com/file/d/v1/view', 'chef-plating-9x16.mp4')}</div>`;
const get = (body: string, status = 200) => (async (u: string) => { seen.push(String(u)); return new Response(body, { status }); }) as unknown as typeof fetch;
let seen: string[] = [];

test('folder links in every form Drive gives; anything else is refused', () => {
  for (const l of [ID, ` https://drive.google.com/drive/folders/${ID}?usp=sharing `, `https://drive.google.com/drive/u/1/folders/${ID}`, `https://drive.google.com/open?id=${ID}`]) assert.equal(folderIdOf(l), ID, l);
  for (const l of ['', null, 'hello', `https://evil.example/drive/folders/${ID}`, 'https://drive.google.com/drive/my-drive', `https://drive.google.com/drive/folders/${ID}%2F..`]) assert.equal(folderIdOf(l), null, String(l));
});
test('a listing gives its folders and files, names decoded', () => {
  assert.deepEqual(parseFolder(ID, PAGE), { id: ID, folders: [{ id: 'f1', name: 'Food & drinks [2]' }], files: [{ id: 'v1', name: 'chef-plating-9x16.mp4' }] });
});
test('the server lists the asked folder, else its own, and only ever calls Google', async () => {
  seen = [];
  assert.equal((await (await handleDrive(`/?folder=${ID}`, {}, null, get(PAGE))).json()).files.length, 1);
  assert.equal((await (await handleDrive('/', { LIBRARY_FOLDER: `https://drive.google.com/drive/folders/${ID}` }, null, get(PAGE))).json()).id, ID);
  assert.deepEqual(seen, Array(2).fill(`https://drive.google.com/embeddedfolderview?id=${ID}`));
  assert.equal((await handleDrive('/?folder=http://127.0.0.1/', {}, null, get(PAGE))).status, 400);
  assert.equal((await (await handleDrive('/', {}, null, get(PAGE))).json()).id, null);
});
test('a private folder says how to share it', async () => {
  const r = await handleDrive(`/?folder=${ID}`, {}, null, get('<html>Sign in</html>'));
  assert.equal(r.status, 404);
  assert.match((await r.json()).error, /Anyone with the link/);
});
test('clips become library rows: shape from the name, junk and documents left out', () => {
  const r = linkRow({ id: 'v1', name: 'chef-plating-9x16.mp4' }, 'P2_Food-Hospitality [68]')!;
  assert.deepEqual([r.tab, r.orientation, r.subject, r.preview_id], ['broll', 'portrait', 'Food Hospitality', 'v1']);
  for (const n of ['notes.pdf', '._clip.mp4', 'README']) assert.equal(linkRow({ id: 'x', name: n }, ''), null, n);
});
test('a clip is streamed with its size; a page in its place, a bad id or an outside address is refused', async () => {
  const clip = (type: string) => (async (u: string, o: RequestInit) => { seen.push(String(u) + JSON.stringify(o.headers)); return new Response('abc', { status: 206, headers: { 'content-type': type, 'content-range': 'bytes 0-2/99', 'set-cookie': 'x=1' } }); }) as unknown as typeof fetch;
  seen = [];
  const r = await handleDrive(`/?file=${ID}`, {}, 'bytes=0-2', clip('video/mp4'));
  assert.deepEqual([r.status, await r.text(), r.headers.get('content-range'), r.headers.get('set-cookie')], [206, 'abc', 'bytes 0-2/99', null]);
  assert.deepEqual(seen, [`https://drive.usercontent.google.com/download?id=${ID}&export=download&confirm=t{"Range":"bytes=0-2"}`]);
  assert.equal((await handleDrive(`/?file=${ID}`, {}, null, clip('text/html; charset=utf-8'))).status, 404);
  for (const bad of ['', 'x', 'http://127.0.0.1/secret']) assert.equal((await handleDrive(`/?file=${encodeURIComponent(bad)}`, {}, null, clip('video/mp4'))).status, 400);
});
test('the library\'s own folder names pick the tab, and a file of the wrong kind is left out', () => {
  const tab = (name: string, path: string) => linkRow({ id: 'x', name }, path)?.tab ?? null;
  assert.deepEqual([tab('boing.wav', 'SFX [3797]/Comedy (2000)'), tab('a.m4a', 'Background Audio [22]'), tab('b.mp4', 'B-Rolls /Food'), tab('c.mp4', 'Lower Third [144]'), tab('d.png', 'Static Images for Green Screen swap [125]/Vertical (14)')], ['sfx', 'music', 'broll', 'lower', 'backgrounds']);
  assert.deepEqual([tab('d.png', 'B-Rolls '), tab('d.png', 'Holiday'), tab('e.mp4', 'SFX'), tab('e.mp4', 'Anything')], [null, null, null, 'broll']);
  assert.equal(linkRow({ id: 'x', name: 'd.png' }, 'Static Images for Green Screen swap [125]/Vertical (14)')!.orientation, 'portrait');
  assert.deepEqual(['Video Templates [115]', 'Subtitles [625]', 'B-Rolls '].map(skipFolder), [true, true, false]);
});
