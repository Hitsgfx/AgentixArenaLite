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

const reply = (status: number, body: unknown, cookie?: string, more?: Record<string, string>) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(cookie !== undefined && { 'Set-Cookie': cookie }), ...more },
});
const cookie = (value: string, age: number) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;

const TRIES = 3, DAY = 86400e3;
/** Keeps when each network guessed wrong. write says false when someone else wrote since the read (tag), so guesses sent at once still count one by one. */
export interface LockStore {
  read(key: string): Promise<{ at: number[]; tag: string } | null>;
  write(key: string, at: number[], tag?: string): Promise<boolean>;
}
export function memoryStore(): LockStore {
  const m = new Map<string, { at: number[]; tag: string }>();
  return {
    read: async (k) => m.get(k) ?? null,
    write: async (k, at, tag) => { if (m.get(k)?.tag !== tag) return false; m.delete(k); m.set(k, { at, tag: crypto.randomUUID() }); if (m.size > 5000) m.delete(m.keys().next().value!); return true; },
  };
}
const spare = memoryStore();

/** One home or office. An IPv6 home owns a whole /64, so only its first four groups count. */
const network = (ip: string) => {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [head, tail] = ip.split('::'), a = head.split(':').filter(Boolean), b = tail?.split(':').filter(Boolean) ?? [];
  return [...a, ...(tail === undefined ? [] : Array(Math.max(0, 8 - a.length - b.length)).fill('0')), ...b].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
};

/** Takes one of the network's tries before the password is looked at. until: locked, no try taken. */
async function take(store: LockStore, key: string, now: number): Promise<{ left: number } | { until: number }> {
  for (let i = 0; i < 20; i++) {
    const cur = await store.read(key), last = cur?.at.at(-1) ?? 0, at = now - last < DAY ? cur!.at : []; // a day after the last wrong guess it starts afresh
    if (at.length >= TRIES) return { until: last + DAY };
    if (await store.write(key, [...at, now], cur?.tag)) return { left: TRIES - at.length - 1 };
  }
  return { until: now + 60e3 }; // a flood of guesses at once: come back in a minute
}
const locked = (until: number, now: number) => {
  const s = Math.max(1, Math.ceil((until - now) / 1000)), h = Math.ceil(s / 3600);
  return reply(429, { error: `Too many wrong passwords. Try again in ${s < 3600 ? 'less than an hour' : `${h} hour${h > 1 ? 's' : ''}`}.` }, undefined, { 'Retry-After': String(s) });
};

/** /api/login: GET = who am I, POST {username, password} = sign in, DELETE = sign out. Three wrong guesses lock that network for 24 hours. */
export async function handleLogin(req: Request, env: AdminEnv, store: LockStore = spare, failDelay = 1000, now = Date.now()): Promise<Response> {
  if (req.method === 'DELETE') return reply(200, { user: null }, cookie('', 0));
  const a = admin(env);
  if (!a) return reply(503, { error: 'Login is not set up on this server yet.' });
  if (req.method === 'GET') return reply(200, { user: await signedIn(req, env) });
  if (req.method !== 'POST') return reply(405, { error: 'Not allowed' });
  const b = await req.json().catch(() => null) as { username?: unknown; password?: unknown } | null;
  // The password is part of the key, so a new password (the way back in when it is forgotten) lifts every lock. x-real-ip is set by Vercel, not by the visitor.
  const key = await mac(a.secret, JSON.stringify(['lock', network(req.headers.get('x-real-ip') ?? ''), a.user, a.pass]));
  const held = await spare.read(key), stuck = held && held.at.length >= TRIES && now - held.at.at(-1)! < DAY;
  let used = stuck ? spare : store, got: Awaited<ReturnType<typeof take>>;
  try { got = await take(used, key, now); }
  // shortcut: with the store down each server instance counts on its own; fail closed instead if the password is ever a weak one
  catch (e) { console.error('login lock store failed, counting in memory', e); used = spare; got = await take(used, key, now); }
  if ('until' in got) {
    if (used !== spare && got.until - now > 60e3) await remember(key, got.until - DAY); // the next tries stop here, without asking the store
    return locked(got.until, now);
  }
  const okUser = await same(a.secret, String(b?.username ?? '').trim(), a.user);
  const okPass = await same(a.secret, String(b?.password ?? ''), a.pass);
  if (!okUser || !okPass) {
    await new Promise((r) => setTimeout(r, failDelay));
    return got.left ? reply(401, { error: `Wrong username or password. ${got.left} ${got.left > 1 ? 'tries' : 'try'} left.` }) : locked(now + DAY, now);
  }
  await used.read(key).then((c) => c && used.write(key, [], c.tag)).catch((e) => console.error('login lock not cleared', e));
  const exp = Date.now() + WEEK * 1000;
  return reply(200, { user: a.user }, cookie(`${exp}.${await sign(a, exp)}`, WEEK));
}
const remember = async (key: string, last: number) => { await spare.write(key, Array(TRIES).fill(last), (await spare.read(key))?.tag); };
