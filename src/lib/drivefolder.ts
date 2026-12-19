// A Google Drive folder shared as "Anyone with the link", listed without an API key or a Google sign-in.
// Google doesn't let another site's page read these folders or files, so the server does: api/drive.ts on Vercel, vite.config.ts on this Mac.
// No runtime imports (see api/stock.ts).
export interface FolderList { id: string; folders: { id: string; name: string }[]; files: { id: string; name: string }[] }

const ID = /^[\w-]{20,100}$/;
/** The folder id in a pasted link (or a bare id); null when it isn't a Drive folder. */
export function folderIdOf(text: string | null | undefined): string | null {
  const t = (text ?? '').trim();
  if (ID.test(t)) return t;
  let u: URL;
  try { u = new URL(t); } catch { return null; }
  if (u.hostname !== 'drive.google.com') return null;
  const id = /\/folders\/([^/]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get('id') ?? '';
  return ID.test(id) ? id : null;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const text = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, k: string) => ENT[k]);

// shortcut: reads Google's embeddable folder page, which is not a documented API; move to the Drive API with a key if Google changes it.
export function parseFolder(id: string, html: string): FolderList {
  const out: FolderList = { id, folders: [], files: [] };
  for (const m of html.matchAll(/id="entry-([\w-]+)"[\s\S]*?href="([^"]*)"[\s\S]*?flip-entry-title">([^<]*)</g)) {
    (m[2].includes('/folders/') ? out.folders : out.files).push({ id: m[1], name: text(m[3]) });
  }
  return out;
}

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** One shared clip, streamed on. Only media: a private file answers with a web page. */
async function sendFile(id: string, range: string | null, get: typeof fetch): Promise<Response> {
  if (!ID.test(id)) return reply(400, { error: 'Bad file id' });
  try {
    const r = await get(`https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`, { headers: range ? { Range: range } : {} });
    const type = r.headers.get('content-type') ?? '';
    if (!r.ok || !/^(video|audio|image)\//.test(type)) { r.body?.cancel().catch(() => {}); return reply(404, { error: 'This clip is private or gone.' }); }
    const headers = new Headers({ 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' });
    for (const h of ['content-length', 'content-range']) { const v = r.headers.get(h); if (v) headers.set(h, v); }
    return new Response(r.body, { status: r.status, headers });
  } catch { return reply(502, { error: "Couldn't reach Google Drive. Try again." }); }
}

/**
 * GET /api/drive?folder=<id>: what is inside; without a folder, this site's own library (LIBRARY_FOLDER), or id null.
 * GET /api/drive?file=<id>: the clip itself. Callers check the sign-in first.
 */
export async function handleDrive(url: string, env: Record<string, string | undefined>, range: string | null = null, get: typeof fetch = fetch): Promise<Response> {
  const ask = new URL(url, 'http://localhost').searchParams, file = ask.get('file');
  if (file !== null) return sendFile(file, range, get);
  const asked = ask.get('folder');
  const id = folderIdOf(asked ?? env.LIBRARY_FOLDER);
  if (!id) return asked ? reply(400, { error: 'That is not a Google Drive folder link.' }) : reply(200, { id: null, folders: [], files: [] });
  try {
    const r = await get(`https://drive.google.com/embeddedfolderview?id=${id}`, { signal: AbortSignal.timeout(15_000) });
    const html = r.ok ? await r.text() : '';
    if (!html.includes('flip-')) return reply(404, { error: 'This folder is private. In Google Drive choose Share, then "Anyone with the link", and paste the link again.' });
    return reply(200, parseFolder(id, html));
  } catch { return reply(502, { error: "Couldn't reach Google Drive. Try again." }); }
}
