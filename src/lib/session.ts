// Server only: the one admin login. Used by api/ on Vercel and by the dev server (vite.config.ts); never import it from the app.
export type AdminEnv = Record<string, string | undefined>; // ADMIN_USER, ADMIN_PASSWORD, SESSION_SECRET

const COOKIE = 'aal.session';
const WEEK = 7 * 86400; // seconds
const enc = new TextEncoder();

async function mac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(msg)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Compares MACs, so the time taken says nothing about the secret value. */
const same = async (secret: string, a: string, b: string) => (await mac(secret, a)) === (await mac(secret, b));

/** Fail closed: with anything missing nobody gets in. */
function admin(env: AdminEnv) {
  const { ADMIN_USER: user, ADMIN_PASSWORD: pass, SESSION_SECRET: secret } = env;
  return user && pass && secret && secret.length >= 32 ? { user, pass, secret } : null;
}
// The password is part of the signature, so changing it signs every browser out.
const sign = (a: { user: string; pass: string; secret: string }, exp: number) => mac(a.secret, JSON.stringify([exp, a.user, a.pass]));

/** The signed-in admin's name, or null. */
export async function signedIn(req: Request, env: AdminEnv, now = Date.now()): Promise<string | null> {
  const a = admin(env);
  const raw = (req.headers.get('cookie') ?? '').split(';').map((c) => c.trim()).find((c) => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!a || !raw) return null;
  const [exp, sig = ''] = raw.split('.');
  if (!(Number(exp) > now)) return null;
  return (await same(a.secret, sig, await sign(a, Number(exp)))) ? a.user : null;
}

const reply = (status: number, body: unknown, cookie?: string) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookie !== undefined && { 'Set-Cookie': cookie }) },
});
const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;

/** /api/login: GET = who am I, POST {username, password} = sign in, DELETE = sign out. */
export async function handleLogin(req: Request, env: AdminEnv, failDelay = 1000): Promise<Response> {
  if (req.method === 'DELETE') return reply(200, { user: null }, cookie('', 0));
  const a = admin(env);
  if (!a) return reply(503, { error: 'Login is not set up on this server yet.' });
  if (req.method === 'GET') return reply(200, { user: await signedIn(req, env) });
  if (req.method !== 'POST') return reply(405, { error: 'Not allowed' });
  const b = await req.json().catch(() => null) as { username?: unknown; password?: unknown } | null;
  const okUser = await same(a.secret, String(b?.username ?? '').trim(), a.user);
  const okPass = await same(a.secret, String(b?.password ?? ''), a.pass);
  if (!okUser || !okPass) {
    // shortcut: a delay only slows one guesser; add a rate limit (Vercel Firewall) before the site is public
    await new Promise((r) => setTimeout(r, failDelay));
    return reply(401, { error: 'Wrong username or password.' });
  }
  const exp = Date.now() + WEEK * 1000;
  return reply(200, { user: a.user }, cookie(`${exp}.${await sign(a, exp)}`, WEEK));
}
