import { normPexels, normPixabay, interleave, byOrientation, parseStockQuery, cacheHeader, type StockItem } from '../src/lib/stock.js'; // .js: Vercel compiles to JS, so a .ts specifier fails at runtime
import { signedIn } from '../src/lib/session.js';


// A failing provider is skipped; nothing from the provider (error body, URL, key) reaches the client.
async function ask(url: string, init: RequestInit, norm: (j: unknown) => StockItem[]): Promise<{ ok: boolean; items: StockItem[] }> {
  try {
    const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8000) });
    return r.ok ? { ok: true, items: norm(await r.json()) } : { ok: false, items: [] };
  } catch { return { ok: false, items: [] }; }
}

export async function GET(req: Request): Promise<Response> {
  if (!(await signedIn(req, process.env))) return new Response(JSON.stringify({ error: 'Sign in first' }), { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const u = new URL(req.url);
  const p = parseStockQuery(u.searchParams.get('q'), u.searchParams.get('orientation'));
  if (!p) return new Response(JSON.stringify({ error: 'Bad query' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  const pk = process.env.PEXELS_API_KEY, xk = process.env.PIXABAY_API_KEY;
  const rs = await Promise.all([
    pk ? ask(`https://api.pexels.com/videos/search?${new URLSearchParams({ query: p.q, per_page: '20', ...(p.orientation && { orientation: p.orientation }) })}`, { headers: { Authorization: pk } }, normPexels) : null,
    xk ? ask(`https://pixabay.com/api/videos/?${new URLSearchParams({ key: xk, q: p.q, per_page: '20', safesearch: 'true' })}`, {}, normPixabay) : null,
  ]);
  const [a, b] = rs.map((x) => x?.items ?? []);
  const keyed = rs.filter((x) => x !== null);
  return new Response(JSON.stringify({ items: byOrientation(interleave(a, b), p.orientation), keys: keyed.length }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': cacheHeader(keyed.map((x) => x.ok)) } });
}
