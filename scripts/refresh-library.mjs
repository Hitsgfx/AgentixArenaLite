// Indexes the team Shared Drive into the "Agentix Library Index" sheet, keeping hand-edited tags.
// Runs locally as the user's own Google account. Never prints asset names: counts only.
import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, createWriteStream, mkdtempSync, rmSync, statSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { rowsFromCsv, parseCsv, LIB_TABS } from '../src/lib/libindex.ts';
import { tabOf, isJunk, orientationOf, subjectOf, mergeRows, toCsv, estimateBpm, colourName, TAG_COLUMNS,
  libraryPath, dropGuard, headerProblem, nameMismatches, failGate } from '../src/lib/librefresh.ts';

const HELP = `Usage: node scripts/refresh-library.mjs [--drive <id>] [modes]

Every run lists the Shared Drive and merges it into the "Agentix Library Index" sheet
(kept: any non-empty subject/mood/colour/bpm/people/license cell). Extra modes:
  --previews             make 3 s 360p hover MP4s for B-roll, Lower thirds, Template MP4s (into _previews)
  --colour               fill empty colour cells from each thumbnail's average colour
  --bpm                  fill empty bpm cells for Music rows
  --export-thumbs <dir>  write <id>.jpg for rows with empty mood or people
  --apply-tags <file>    CSV with columns id,mood,people; fills only empty cells
  --force                save even if over 20% of the sheet's rows are gone from Drive
  --help                 this text
Drive id: --drive <id>, or VITE_LIBRARY_DRIVE_ID in .env.local.
Setup: .agentix/oauth-client.json (desktop OAuth client); the token is cached in .agentix/token.json.`;

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i < 0 ? null : argv[i + 1] ?? ''; };
if (argv.includes('--help') || argv.includes('-h')) { console.log(HELP); process.exit(0); }

const envLocal = () => {
  if (!existsSync('.env.local')) return {};
  return Object.fromEntries(readFileSync('.env.local', 'utf8').split('\n')
    .map((l) => l.match(/^\s*([\w.]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^(['"])(.*)\1$/, '$2')]));
};
const DRIVE = opt('--drive') || envLocal().VITE_LIBRARY_DRIVE_ID;
if (!DRIVE) { console.error('No drive id: pass --drive <id> or set VITE_LIBRARY_DRIVE_ID in .env.local'); process.exit(1); }

const SHEET_NAME = 'Agentix Library Index';
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
const ALL = `supportsAllDrives=true`;
const FOLDER = 'application/vnd.google-apps.folder';

// ---------- auth: desktop client, loopback + PKCE, cached refresh token ----------
const DIR = '.agentix', CLIENT = `${DIR}/oauth-client.json`, TOKEN = `${DIR}/token.json`;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
if (!existsSync(CLIENT)) { console.error(`Missing ${CLIENT}. See scripts/README-library.md.`); process.exit(1); }
const cj = JSON.parse(readFileSync(CLIENT, 'utf8')), client = cj.installed ?? cj.web ?? cj;
let access = '', expires = 0;

async function tokenCall(params) {
  const res = await fetch(TOKEN_URL, { method: 'POST', body: new URLSearchParams({ client_id: client.client_id, client_secret: client.client_secret, ...params }) });
  const j = await res.json();
  if (!res.ok) throw new Error(`token ${res.status} ${j.error ?? ''}`);
  access = j.access_token; expires = Date.now() + (j.expires_in ?? 3600) * 1000;
  if (j.refresh_token) { mkdirSync(DIR, { recursive: true }); writeFileSync(TOKEN, JSON.stringify({ refresh_token: j.refresh_token }), { mode: 0o600 }); chmodSync(TOKEN, 0o600); }
}

async function signIn() {
  const b64 = (b) => b.toString('base64url');
  const verifier = b64(randomBytes(32)), state = b64(randomBytes(16));
  const challenge = b64(createHash('sha256').update(verifier).digest());
  let redirect = '';
  const code = await new Promise((resolve, reject) => {
    const srv = createServer((req, res) => {
      const u = new URL(req.url, redirect);
      if (u.pathname !== '/') { res.writeHead(404).end(); return; }
      const ok = u.searchParams.get('state') === state && u.searchParams.get('code');
      res.writeHead(ok ? 200 : 400, { 'content-type': 'text/plain' }).end(ok ? 'Signed in. You can close this tab.' : 'Sign-in failed.');
      srv.close();
      ok ? resolve(ok) : reject(new Error(`sign-in failed: ${u.searchParams.get('error') ?? 'bad state'}`));
    }).listen(0, '127.0.0.1', () => {
      redirect = `http://127.0.0.1:${srv.address().port}`;
      const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: client.client_id, redirect_uri: redirect, response_type: 'code', scope: 'https://www.googleapis.com/auth/drive',
        code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent',
      });
      console.log(`Open this link to sign in:\n${url}`);
      if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore' }).on('error', () => {});
    });
  });
  await tokenCall({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect });
}

async function token() {
  if (access && Date.now() < expires - 60_000) return access;
  const saved = existsSync(TOKEN) ? JSON.parse(readFileSync(TOKEN, 'utf8')).refresh_token : null;
  if (saved) { try { await tokenCall({ grant_type: 'refresh_token', refresh_token: saved }); return access; } catch { /* revoked: sign in again */ } }
  await signIn();
  return access;
}

// ---------- Drive REST with retry (429/5xx/network: exponential backoff, 5 tries) ----------
async function api(url, init = {}) {
  for (let n = 1; ; n++) {
    let res;
    try { res = await fetch(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${await token()}` } }); }
    catch (e) { if (n >= 5) throw e; }
    if (res?.status === 401 && n < 5) { expires = 0; continue; }
    if (res && res.ok) return res;
    if (res && res.status !== 429 && res.status < 500) throw new Error(`Drive ${res.status}: ${(await res.text()).slice(0, 300)}`);
    if (n >= 5) throw new Error(`Drive ${res?.status ?? 'network'} after 5 tries`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** (n - 1) * (1 + Math.random())));
  }
}
const json = async (url, init) => (await api(url, init)).json();

async function listAll(q, fields, orderBy) {
  const out = [];
  let page = '';
  do {
    const j = await json(`${API}/files?` + new URLSearchParams({
      corpora: 'drive', driveId: DRIVE, includeItemsFromAllDrives: 'true', supportsAllDrives: 'true',
      pageSize: '1000', q, fields: `nextPageToken,files(${fields})`, ...(orderBy && { orderBy }), ...(page && { pageToken: page }),
    }));
    out.push(...j.files); page = j.nextPageToken ?? '';
  } while (page);
  return out;
}

function multipart(meta, type, body) {
  const b = `agentix${randomBytes(8).toString('hex')}`;
  return {
    headers: { 'content-type': `multipart/related; boundary=${b}` },
    body: Buffer.concat([
      Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${type}\r\n\r\n`),
      Buffer.from(body), Buffer.from(`\r\n--${b}--`),
    ]),
  };
}
const create = async (meta, type, body) => (await json(`${UP}/files?uploadType=multipart&${ALL}&fields=id`, { method: 'POST', ...multipart(meta, type, body) })).id;

async function download(id, path) {
  const res = await api(`${API}/files/${id}?alt=media&${ALL}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(path));
}

function ffmpeg(args, input) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const out = [], err = [];
    p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => err.push(d));
    p.on('error', reject);
    p.on('close', (c) => (c === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg ${c}: ${Buffer.concat(err).toString().slice(0, 200)}`))));
    if (input) p.stdin.end(input);
  });
}

async function pool(items, n, fn, stop) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length && !stop()) await fn(items[i++]); }));
}
// Per-file errors: print the first one (ids only, never names); stop a pass after 5 failures in a row.
const report = (label, g, e) => { if (g.fail(String(e?.message ?? e).slice(0, 200))) console.error(`\n${label}: first error: ${g.first}`); };
const stopIf = (label, g) => { if (g.stopped) throw new Error(`${label}: stopped after 5 failures in a row. First error: ${g.first}`); };

if (['--colour', '--bpm', '--previews'].some((f) => argv.includes(f))) {
  await ffmpeg(['-version']).catch((e) => { throw new Error(`ffmpeg is needed for --colour/--bpm/--previews: ${e.message}`); });
}
const progress = (label, done, total) => process.stdout.write(`\r${label} ${done}/${total}${done === total ? '\n' : ''}`);

// ---------- 1. list the drive, build fresh rows ----------
const files = await listAll('trashed=false', 'id,name,mimeType,size,parents,modifiedTime,videoMediaMetadata,imageMediaMetadata,thumbnailLink');
const folders = new Map(files.filter((f) => f.mimeType === FOLDER).map((f) => [f.id, f]));
const pathOf = (id) => {
  const segs = [];
  for (let f = folders.get(id); f; f = folders.get(f.parents?.[0])) segs.unshift(f.name);
  return libraryPath(segs);
};
const thumbs = new Map();
const fresh = [];
for (const f of files) {
  if (f.mimeType.startsWith('application/vnd.google-apps.') || isJunk(f.name)) continue;
  const folder_path = pathOf(f.parents?.[0]), tab = tabOf(folder_path);
  if (!tab) continue;
  const m = f.videoMediaMetadata ?? f.imageMediaMetadata ?? {};
  const width = m.width ?? null, height = m.height ?? null;
  if (f.thumbnailLink) thumbs.set(f.id, f.thumbnailLink);
  fresh.push({
    id: f.id, name: f.name, tab, folder_path, mime: f.mimeType, size: f.size ? Number(f.size) : null,
    duration_s: f.videoMediaMetadata?.durationMillis ? Math.round(Number(f.videoMediaMetadata.durationMillis) / 100) / 10 : null,
    width, height, orientation: orientationOf(width, height), thumb_id: f.id, preview_id: '',
    subject: subjectOf(f.name, folder_path), mood: '', colour: '', bpm: null, people: null, license: '', updated: f.modifiedTime ?? '',
  });
}
if (!fresh.length) throw new Error('No assets found under the library folders: check the drive id and access.');

// ---------- 2. find the sheet, merge with what the team already tagged ----------
const q = `name='${SHEET_NAME}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
let sheetId = (await listAll(q, 'id', 'modifiedTime desc'))[0]?.id ?? null; // newest wins if a duplicate exists
const exportCsv = async () => (await api(`${API}/files/${sheetId}/export?mimeType=text/csv&${ALL}`)).text();
async function readSheet() {
  if (!sheetId) return [];
  const csv = await exportCsv();
  const problem = headerProblem(csv);
  if (problem) throw new Error(problem);
  const got = rowsFromCsv(csv);
  // headers intact but no row parses (e.g. every tab value rewritten): saving would wipe every hand tag
  if (!got.length && parseCsv(csv).length > 1) throw new Error('Refusing to save: the sheet has rows but none parse.');
  return got;
}
const old = await readSheet();
const rows = mergeRows(old, fresh);
let kept = 0;
rows.forEach((r, i) => { kept += TAG_COLUMNS.filter((c) => r[c] !== fresh[i][c]).length; });
const freshIds = new Set(fresh.map((r) => r.id)), dropped = old.filter((o) => !freshIds.has(o.id)).length;
const refuse = dropGuard(old.length, old.length - dropped, argv.includes('--force'));
if (refuse) throw new Error(refuse);

// Re-reads the sheet first, so tags the team typed during a long run win; our preview_id and Drive fields stay.
async function save() {
  if (sheetId) mergeRows(await readSheet(), rows).forEach((m, i) => Object.assign(rows[i], m));
  const csv = toCsv(rows);
  if (sheetId) await api(`${UP}/files/${sheetId}?uploadType=media&${ALL}`, { method: 'PATCH', headers: { 'content-type': 'text/csv' }, body: csv });
  else sheetId = await create({ name: SHEET_NAME, mimeType: 'application/vnd.google-apps.spreadsheet', parents: [DRIVE] }, 'text/csv', csv);
  const changed = nameMismatches(rows, rowsFromCsv(await exportCsv()));
  if (changed) console.warn(`\nWarning: ${changed} names read back differently after the Sheets import (formula or date conversion?).`);
}
await save();
console.log(`Indexed ${rows.length} assets: ${LIB_TABS.map((t) => `${t.name} ${rows.filter((r) => r.tab === t.id).length}`).join(', ')}`);
console.log(`Kept ${kept} tag cells from the sheet; dropped ${dropped} rows gone from Drive.`);
const byId = new Map(rows.map((r) => [r.id, r]));

// ---------- 3. optional passes ----------
const tagsFile = opt('--apply-tags');
if (tagsFile !== null) {
  const [head, ...body] = parseCsv(readFileSync(tagsFile, 'utf8').replace(/^﻿/, ''));
  const col = (k) => head.findIndex((h) => h.trim() === k);
  const [ci, cm, cp] = ['id', 'mood', 'people'].map(col);
  if (ci < 0) throw new Error('--apply-tags file needs an id column');
  let n = 0;
  for (const c of body) {
    const r = byId.get(c[ci]?.trim());
    if (!r) continue;
    const mood = cm < 0 ? '' : (c[cm] ?? '').trim(), ppl = cp < 0 ? '' : (c[cp] ?? '').trim().toLowerCase();
    if (!r.mood.trim() && mood) { r.mood = mood; n++; }
    if (r.people === null && ['yes', 'no', 'true', 'false'].includes(ppl)) { r.people = ppl === 'yes' || ppl === 'true'; n++; }
  }
  await save();
  console.log(`Applied ${n} tag cells.`);
}

const thumbBytes = async (id) => Buffer.from(await (await api(thumbs.get(id))).arrayBuffer());

if (argv.includes('--colour')) {
  const todo = rows.filter((r) => !r.colour.trim() && thumbs.has(r.id));
  const g = failGate();
  let done = 0;
  await pool(todo, 6, async (r) => {
    try {
      const px = await ffmpeg(['-i', 'pipe:0', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], await thumbBytes(r.id));
      r.colour = colourName(px[0], px[1], px[2]); g.ok();
    } catch (e) { report('colour', g, e); }
    progress('colour', ++done, todo.length);
  }, () => g.stopped);
  await save();
  stopIf('colour', g);
  console.log(`Colour: ${done - g.failed} set, ${g.failed} failed.`);
}

const work = mkdtempSync(join(tmpdir(), 'agentix-lib-'));
process.on('exit', () => rmSync(work, { recursive: true, force: true }));

if (argv.includes('--bpm')) {
  const todo = rows.filter((r) => r.tab === 'music' && r.bpm === null);
  const g = failGate();
  let done = 0, short = 0;
  for (const r of todo) {
    if (g.stopped) break;
    const src = join(work, r.id);
    try {
      await download(r.id, src);
      const raw = await ffmpeg(['-t', '60', '-i', src, '-ac', '1', '-ar', '11025', '-f', 'f32le', '-']);
      const pcm = new Float32Array(new Uint8Array(raw).buffer, 0, raw.length >> 2);
      r.bpm = estimateBpm(pcm, 11025); g.ok();
      if (r.bpm === null) short++;
    } catch (e) { report('bpm', g, e); } finally { rmSync(src, { force: true }); }
    progress('bpm', ++done, todo.length);
  }
  await save();
  stopIf('bpm', g);
  console.log(`BPM: ${done - g.failed - short} set, ${short} too short, ${g.failed} failed.`);
}

if (argv.includes('--previews')) {
  const todo = rows.filter((r) => ['broll', 'lower', 'templates'].includes(r.tab) && r.mime.startsWith('video/') && !r.preview_id);
  const pq = `name='_previews' and mimeType='${FOLDER}' and '${DRIVE}' in parents and trashed=false`;
  const previews = (await listAll(pq, 'id'))[0]?.id ?? (await json(`${API}/files?${ALL}&fields=id`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '_previews', mimeType: FOLDER, parents: [DRIVE] }),
  })).id;
  const g = failGate();
  let done = 0;
  for (const r of todo) {
    if (g.stopped) break;
    const src = join(work, r.id), out = join(work, `${r.id}.mp4`);
    try {
      await download(r.id, src);
      await ffmpeg(['-ss', '1', '-t', '3', '-i', src, '-an', '-vf', 'scale=-2:360', '-c:v', 'libx264', '-crf', '30', '-preset', 'veryfast', '-movflags', '+faststart', out]);
      if (!statSync(out).size) throw new Error('empty preview');
      r.preview_id = await create({ name: `${r.id}.mp4`, parents: [previews] }, 'video/mp4', readFileSync(out)); g.ok();
    } catch (e) { report('previews', g, e); } finally { rmSync(src, { force: true }); rmSync(out, { force: true }); }
    progress('previews', ++done, todo.length);
    if (done % 50 === 0) await save(); // resumable: a re-run skips rows that already have preview_id
  }
  await save();
  stopIf('previews', g);
  console.log(`Previews: ${done - g.failed} made, ${g.failed} failed.`);
}

const thumbDir = opt('--export-thumbs');
if (thumbDir !== null) {
  if (!thumbDir || thumbDir.startsWith('--')) throw new Error('--export-thumbs needs a directory');
  mkdirSync(thumbDir, { recursive: true });
  const todo = rows.filter((r) => (!r.mood.trim() || r.people === null) && thumbs.has(r.id) && !existsSync(join(thumbDir, `${r.id}.jpg`)));
  const g = failGate();
  let done = 0;
  await pool(todo, 6, async (r) => {
    try { writeFileSync(join(thumbDir, `${r.id}.jpg`), await thumbBytes(r.id)); g.ok(); } catch (e) { report('thumbs', g, e); }
    progress('thumbs', ++done, todo.length);
  }, () => g.stopped);
  stopIf('thumbs', g);
  console.log(`Thumbnails: ${done - g.failed} written to ${thumbDir}, ${g.failed} failed.`);
}
