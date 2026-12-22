import { normPexels, normPixabay, interleave, byOrientation, parseStockQuery, cacheHeader, type StockItem } from '../src/lib/stock.js'; // .js: Vercel compiles to JS, so a .ts specifier fails at runtime
import { signedIn } from '../src/lib/session.js';


// A failing provider is skipped; nothing from the provider (error body, URL, key) reaches the client.
async function ask(url: string, init: RequestInit, norm: (j: unknown) => StockItem[]): Promise<{ ok: boolean; items: StockItem[] }> {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
    return r.ok ? { ok: true, items: norm(await r.json()) } : { ok: false, items: [] };
  } catch { return { ok: false, items: [] }; }
}

type Env = Record<string, string | undefined>;
export const GET = (req: Request): Promise<Response> => handleStock(req, process.env);

/** Vercel calls GET; the dev server (vite.config.ts) calls this with the settings from .env.local. */
export async function handleStock(req: Request, env: Env): Promise<Response> {
  if (!(await signedIn(req, env))) return new Response(JSON.stringify({ error: 'Sign in first' }), { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const u = new URL(req.url);
  const p = parseStockQuery(u.searchParams.get('q'), u.searchParams.get('orientation'));
  if (!p) return new Response(JSON.stringify({ error: 'Bad query' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  const pk = env.PEXELS_API_KEY, xk = env.PIXABAY_API_KEY;
  const rs = await Promise.all([
    pk ? ask(`https://api.pexels.com/videos/search?${new URLSearchParams({ query: p.q, per_page: '20', ...(p.orientation && { orientation: p.orientation }) })}`, { headers: { Authorization: pk } }, normPexels) : null,
    // Pixabay has no shape filter and few upright clips: with a shape picked, look through its 200 (one request), keep the fitting ones
    xk ? ask(`https://pixabay.com/api/videos/?${new URLSearchParams({ key: xk, q: p.q, per_page: p.orientation ? '200' : '20', safesearch: 'true' })}`, {}, normPixabay) : null,
  ]);
  const [a, b] = rs.map((x) => x?.items ?? []);
  const keyed = rs.filter((x) => x !== null);
  return new Response(JSON.stringify({ items: byOrientation(interleave(a, b), p.orientation).slice(0, 60), keys: keyed.length }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': cacheHeader(keyed.map((x) => x.ok)) } });
}
