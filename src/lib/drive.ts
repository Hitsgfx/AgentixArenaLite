// Google Drive (read-only) client: a pasted folder link or Connect Drive, cached index, asset + thumbnail blobs.
// Never log tokens, file names or ids.
import { get, set, keys, delMany, clear, createStore } from 'idb-keyval';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { rowsFromCsv, type LibRow } from './libindex';
import { linkRow, skipFolder } from './librefresh';
import { folderIdOf, type FolderList } from './drivefolder';
import { stateFromStatus, cacheFresh, cachedFor, shouldCache, tokenValid, type DriveState } from './drivecore';

export type { DriveState };

// Supabase only carries the Google consent for Drive. It never signs anyone into the app (that is src/lib/auth.ts).
const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
/** Connect Drive needs Google sign-in keys on this site; a folder link works without them. */
export const googleReady = !!(URL_ && KEY);
let client: SupabaseClient | null = null;
function sb(): SupabaseClient | null {
  if (!URL_ || !KEY) return null;
  return client ??= createClient(URL_, KEY, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
}

const API = 'https://www.googleapis.com/drive/v3';
const TOKEN_KEY = 'aal.drive';
const SHEET_NAME = 'Agentix Library Index';
const DRIVE_ID = import.meta.env.VITE_LIBRARY_DRIVE_ID as string | undefined;
// Library cache (index, thumbnails, assets) lives in its own store, apart from projects, so it can be wiped whole.
const lib = createStore('aal-lib', 'cache');
export async function clearLibraryCache() { try { await clear(lib); } catch { /* idb unavailable */ } }
// One-time cleanup: older builds kept lib.* in the projects store.
void keys().then((ks) => { const old = ks.filter((k) => String(k).startsWith('lib.')); return old.length ? delMany(old) : undefined; }).catch(() => {});

export class DriveError extends Error {
  state: DriveState;
  constructor(state: DriveState, message?: string) {
    super(message || state);
    this.name = 'DriveError';
    this.state = state;
  }
}

const PENDING_KEY = 'aal.drive.pending';
function stored(): { token: string; exp: number } | null {
  try { const r = sessionStorage.getItem(TOKEN_KEY); return r ? JSON.parse(r) : null; } catch { return null; }
}
function clearToken() { try { sessionStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(PENDING_KEY); } catch { /* private mode */ } }
/** Only a token that came back from Connect Drive counts: plain sign-in tokens lack the Drive scope. */
function capture(token: string | null | undefined) {
  try {
    if (!token || sessionStorage.getItem(PENDING_KEY) !== '1') return;
    sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + 55 * 60_000 }));
    sessionStorage.removeItem(PENDING_KEY);
  } catch { /* private mode */ }
}
/** Why there is no usable token: a stored one has timed out, or there never was one. */
const noToken = (): DriveError => new DriveError(stored() ? 'expired' : 'disconnected');

/** Signing out of the app: shared browser, so the next person must not see this library. */
export async function disconnectDrive() {
  clearToken();
  try { localStorage.removeItem(LINK_KEY); } catch { /* private mode */ }
  await clearLibraryCache();
  await sb()?.auth.signOut();
}

let subscribed = false;
let uid: string | null = null; // signed-in user the cached index belongs to
/** Async (not sync as the brief had it): the provider token is read from the session. */
export async function driveToken(): Promise<string | null> {
  const c = sb();
  if (!c) return null;
  if (!subscribed) {
    subscribed = true;
    c.auth.onAuthStateChange((e, s) => { if (e === 'SIGNED_OUT') { clearToken(); uid = null; void clearLibraryCache(); } else capture(s?.provider_token); });
  }
  const { data } = await c.auth.getSession();
  uid = data.session?.user.id ?? null;
  if (!data.session) { clearToken(); return null; }
  capture(data.session.provider_token);
  const t = stored();
  return t && tokenValid(t, Date.now()) ? t.token : null;
}

/** Full-page redirect (no pop-up: COOP breaks it). Returns an error message or null.
 *  `busy`: a video is processing or exporting; the reload would stop it, so ask first. */
export async function connectDrive(busy = false): Promise<string | null> {
  const c = sb();
  if (!c) return 'Google Drive is not set up on this site yet.';
  if (busy && !window.confirm('A video is still processing. Connecting Drive reloads the page and stops it. Continue?')) return null;
  try { sessionStorage.setItem(PENDING_KEY, '1'); } catch { /* private mode */ }
  const { error } = await c.auth.signInWithOAuth({
    provider: 'google',
    options: {
      scopes: 'https://www.googleapis.com/auth/drive.readonly',
      redirectTo: location.origin + location.pathname + '#library',
      queryParams: { include_granted_scopes: 'true' },
    },
  });
  if (error) { try { sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ } }
  return error ? error.message : null;
}

async function call(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try { res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` } }); }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; throw new DriveError('error'); }
  if (!res.ok) {
    if (res.status === 401) { try { sessionStorage.setItem(TOKEN_KEY, JSON.stringify({ token, exp: 0 })); } catch { /* ignore */ } } // mark expired so later calls say 'expired', not 'disconnected'
    let reason: string | undefined;
    if (res.status === 403) {
      try {
        const err = ((await res.json()) as { error?: { errors?: { reason?: string }[]; details?: { reason?: string }[] } }).error;
        reason = err?.errors?.[0]?.reason || err?.details?.[0]?.reason;
      } catch { /* no JSON body */ }
    }
    throw new DriveError(stateFromStatus(res.status, false, reason));
  }
  return res;
}

const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

// ---------- a folder link: "Anyone with the link" folders, no Google sign-in ----------
const LINK_KEY = 'aal.library.folder'; // the folder pasted in this browser; none = the site's own (LIBRARY_FOLDER on the server)
const pasted = () => { try { return localStorage.getItem(LINK_KEY); } catch { return null; } };
type CachedFolder = { id: string; at: number; rows: LibRow[] };
const DAY = 86_400_000;

async function listFolder(id: string | null): Promise<FolderList & { id: string | null }> {
  for (let again = false; ; again = true) {
    const r = await fetch('/api/drive' + (id ? `?folder=${encodeURIComponent(id)}` : ''), { cache: 'no-store' }).catch(() => null);
    const j = await r?.json().catch(() => null) as (FolderList & { error?: string }) | null | undefined;
    if (r?.ok && j) return j;
    if (again || (r && r.status < 500)) throw new Error(j?.error ?? "Couldn't reach Google Drive. Try again.");
  }
}

/** Every clip under a folder. fresh = read Drive even if this folder was read in the last day. null = this site has no library of its own. */
async function readFolder(id: string | null, fresh = false): Promise<LibRow[] | null> {
  const top = await listFolder(id);
  if (!top.id) return null;
  const old = await get<CachedFolder>('lib.folder', lib).catch(() => undefined);
  if (!fresh && old?.id === top.id && Date.now() - old.at < DAY) return old.rows;
  const rows: LibRow[] = [], seen = new Set([top.id]);
  let level = [{ path: '', list: top as FolderList }];
  // shortcut: at most 10 levels and 1,500 folders, so a whole company Drive can't be walked by mistake.
  for (let depth = 0; level.length && depth < 10; depth++) {
    for (const { path, list } of level) for (const f of list.files) { const r = linkRow(f, path); if (r) rows.push(r); }
    const next = level.flatMap(({ path, list }) => list.folders.filter((f) => path || !skipFolder(f.name)).map((f) => ({ id: f.id, path: path ? `${path}/${f.name}` : f.name })))
      .filter((f) => !seen.has(f.id) && seen.size < 1500 && seen.add(f.id));
    level = await Promise.all(next.map((f) => slot(async () => ({ path: f.path, list: await listFolder(f.id) }))));
  }
  try { await set('lib.folder', { id: top.id, at: Date.now(), rows } satisfies CachedFolder, lib); } catch { /* storage full: read again next time */ }
  return rows;
}

/** Use a pasted Drive folder link as this browser's library. Throws an Error whose message is for the user. */
export async function connectLink(text: string): Promise<LibRow[]> {
  const id = folderIdOf(text);
  if (!id) throw new Error('That is not a Google Drive folder link. It looks like drive.google.com/drive/folders/…');
  const rows = await readFolder(id, true) ?? [];
  if (!rows.length) throw new Error('No video clips or sounds in that folder.');
  try { localStorage.setItem(LINK_KEY, id); } catch { /* private mode: lasts until reload */ }
  return rows;
}

let reading: ReturnType<typeof linkIndex> | null = null; // a big library takes half a minute: every screen waits for the same read
export const hasLink = () => !!pasted();
/** Back to the site's own library. */
export async function forgetLink(): Promise<LibRow[]> {
  localStorage.removeItem(LINK_KEY);
  return (await loadIndex()).rows;
}

async function linkIndex(): Promise<{ state: DriveState; rows: LibRow[] }> {
  try { const rows = await readFolder(pasted()); return rows ? { state: 'ok', rows } : { state: 'disconnected', rows: [] }; } catch { return { state: 'error', rows: [] }; }
}

/** A file anyone with the link can open, through our server. */
async function openFile(id: string, init: RequestInit = {}): Promise<Response> {
  let r: Response;
  try { r = await fetch(`/api/drive?${q({ file: id })}`, init); }
  catch (e) { if ((e as Error)?.name === 'AbortError') throw e; throw new DriveError('error'); }
  if (!r.ok) throw googleReady ? noToken() : new DriveError('error');
  return r;
}

type CachedIndex = { uid?: string; modifiedTime: string; rows: LibRow[] };

/** Cached rows with no network: the connected folder's, or the signed-in Google user's own. */
export async function cachedIndex(): Promise<LibRow[] | null> {
  const token = pasted() ? null : await driveToken();
  try {
    if (token) { const c = await get<CachedIndex>('lib.index', lib); return c && cachedFor(c, uid) ? c.rows : null; }
    const f = await get<CachedFolder>('lib.folder', lib);
    return f && (pasted() ?? f.id) === f.id ? f.rows : null;
  } catch { return null; }
}

/** The library: the folder pasted here, else the connected Google account's, else the site's own folder. */
export async function loadIndex(): Promise<{ state: DriveState; rows: LibRow[] }> {
  const token = pasted() ? null : await driveToken();
  if (!token) return reading ??= linkIndex().finally(() => { reading = null; });
  if (!DRIVE_ID) return { state: 'error', rows: [] };
  try {
    const list = await call(`${API}/files?${q({
      q: `name='${SHEET_NAME}' and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`,
      corpora: 'drive', driveId: DRIVE_ID, includeItemsFromAllDrives: 'true', supportsAllDrives: 'true',
      fields: 'files(id,modifiedTime)', pageSize: '1', orderBy: 'modifiedTime desc',
    })}`, token);
    const file = ((await list.json()) as { files?: { id: string; modifiedTime: string }[] }).files?.[0];
    if (!file) return { state: stateFromStatus(200, false), rows: [] };
    let cached: CachedIndex | undefined;
    try { cached = await get('lib.index', lib); } catch { /* idb unavailable */ }
    if (cached && cachedFor(cached, uid) && cacheFresh(cached, file.modifiedTime)) return { state: 'ok', rows: cached.rows };
    const csv = await call(`${API}/files/${file.id}/export?${q({ mimeType: 'text/csv' })}`, token);
    const rows = rowsFromCsv(await csv.text());
    try { await set('lib.index', { uid: uid ?? undefined, modifiedTime: file.modifiedTime, rows } satisfies CachedIndex, lib); } catch { /* ignore */ }
    return { state: 'ok', rows };
  } catch (e) {
    return { state: e instanceof DriveError ? e.state : 'error', rows: [] };
  }
}

/** `cache: false` never touches the IndexedDB library cache (Drive clip references stay in memory only). */
export async function fetchAsset(id: string, o: { signal?: AbortSignal; onProgress?: (p: number) => void; range?: number; cache?: false } = {}): Promise<Blob> {
  const key = `lib.asset.${id}`;
  const token = await driveToken(); // checked before the cache, so a signed-out tab can't read it
  const cached = !!token && o.range == null && o.cache !== false;
  if (cached) {
    try { const hit = await get<Blob>(key, lib); if (hit) { o.onProgress?.(1); return hit; } } catch { /* ignore */ }
  }
  const init = { signal: o.signal, headers: (o.range != null ? { Range: `bytes=0-${o.range}` } : {}) as Record<string, string> };
  const res = token ? await call(`${API}/files/${id}?${q({ alt: 'media', supportsAllDrives: 'true' })}`, token, init) : await openFile(id, init);
  const type = res.headers.get('Content-Type') || '';
  const total = Number(res.headers.get('Content-Length')) || 0;
  let blob: Blob;
  if (res.body && total) {
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read(); // rejects with AbortError when the signal fires
      if (done) break;
      parts.push(value); got += value.length;
      o.onProgress?.(Math.min(1, got / total));
    }
    blob = new Blob(parts as BlobPart[], { type });
  } else {
    blob = await res.blob();
  }
  o.onProgress?.(1);
  if (cached && shouldCache(blob.size)) { try { await set(key, blob, lib); } catch { /* quota */ } }
  return blob;
}

/** A Drive file's size in bytes from its metadata (no download); null when Drive doesn't report one. */
export async function fileSize(id: string): Promise<number | null> {
  const token = await driveToken();
  if (!token) return Number((await openFile(id, { headers: { Range: 'bytes=0-0' } })).headers.get('Content-Range')?.split('/')[1]) || null;
  const res = await call(`${API}/files/${id}?${q({ fields: 'size', supportsAllDrives: 'true' })}`, token);
  const n = Number(((await res.json()) as { size?: string }).size);
  return Number.isFinite(n) && n > 0 ? n : null;
}

let active = 0;
const waiting: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 6) await new Promise<void>((r) => waiting.push(r));
  active++;
  // newest first: while scrolling a grid, the tiles on screen now load before the ones already scrolled past
  try { return await fn(); } finally { active--; waiting.pop()?.(); }
}

// A grid tile that scrolls back into view gets its picture from here, not from Drive again.
// shortcut: keeps every thumbnail seen this session in memory (~20 KB each); fine for a few thousand.
const thumbs = new Map<string, Promise<Blob>>();

/** An object URL for the file's thumbnail; the caller revokes it. */
export function thumb(id: string): Promise<string> {
  let p = thumbs.get(id);
  if (!p) { p = thumbBlob(id); thumbs.set(id, p); p.catch(() => thumbs.delete(id)); }
  return p.then((b) => URL.createObjectURL(b));
}

function thumbBlob(id: string): Promise<Blob> {
  return slot(async () => {
    const key = `lib.thumb.${id}`;
    try { const hit = await get<Blob>(key, lib); if (hit) return hit; } catch { /* ignore */ }
    const token = await driveToken();
    if (!token) {
      const r = await fetch(`https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w320`, { credentials: 'omit' }).catch(() => null);
      if (!r?.ok) throw new DriveError('error');
      const blob = await r.blob();
      try { await set(key, blob, lib); } catch { /* quota */ }
      return blob;
    }
    const meta = await call(`${API}/files/${id}?${q({ fields: 'thumbnailLink', supportsAllDrives: 'true' })}`, token);
    const link = ((await meta.json()) as { thumbnailLink?: string }).thumbnailLink;
    if (!link) throw new DriveError('error');
    // Thumbnail links are usually public-by-token; try bare first, then with the bearer token.
    let res: Response | null = null;
    try { const r = await fetch(link); if (r.ok) res = r; } catch { /* retry with token */ }
    if (!res) { try { const r = await fetch(link, { headers: { Authorization: `Bearer ${token}` } }); if (r.ok) res = r; } catch { /* fall through */ } }
    if (!res) throw new DriveError('error');
    const blob = await res.blob();
    try { await set(key, blob, lib); } catch { /* quota */ }
    return blob;
  });
}
