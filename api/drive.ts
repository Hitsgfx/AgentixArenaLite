import { handleDrive } from '../src/lib/drivefolder.js'; // .js: see stock.ts
import { signedIn } from '../src/lib/session.js';

export async function GET(req: Request): Promise<Response> {
  if (!(await signedIn(req, process.env))) return new Response(JSON.stringify({ error: 'Sign in first' }), { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  return handleDrive(req.url, process.env, req.headers.get('range'));
}
