// The one admin login. The password is checked on the server (src/lib/session.ts); the browser only holds an HttpOnly cookie.
import { disconnectDrive } from './drive';

export interface ProUser { name: string }

const call = (init?: RequestInit) => fetch('/api/login', { cache: 'no-store', ...init });

export async function currentUser(): Promise<ProUser | null> {
  const r = await call();
  const { user } = r.ok ? await r.json() as { user: string | null } : { user: null };
  return user ? { name: user } : null;
}

export async function signIn(username: string, password: string): Promise<{ user: ProUser } | { error: string }> {
  try {
    const r = await call({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
    const j = await r.json() as { user?: string; error?: string };
    return r.ok && j.user ? { user: { name: j.user } } : { error: j.error ?? "Couldn't sign in. Try again." };
  } catch { return { error: "Couldn't reach the server. Try again." }; }
}

/** Throws when the server can't be reached: the cookie is still there, so the user is still signed in. */
export async function signOut() {
  if (!(await call({ method: 'DELETE' })).ok) throw new Error('sign out failed');
  await disconnectDrive();
}
