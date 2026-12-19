import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleLogin, signedIn } from '../src/lib/session.ts';

const env = { ADMIN_USER: 'Boss', ADMIN_PASSWORD: 'test-pass', SESSION_SECRET: 'x'.repeat(32) };
const url = 'http://localhost/api/login';
const post = (body: unknown, e: Record<string, string> = env) => handleLogin(new Request(url, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), e, 0);
const withCookie = (c: string) => new Request(url, { headers: { cookie: `other=1; ${c}` } });
const login = async () => (await post({ username: 'Boss', password: 'test-pass' })).headers.get('set-cookie')!;

test('right login sets a locked-down cookie that signs in', async () => {
  const c = await login();
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(c.includes(flag), flag);
  assert.ok(!c.includes('test-pass'));
  assert.equal(await signedIn(withCookie(c.split(';')[0]), env), 'Boss');
  assert.deepEqual(await (await handleLogin(withCookie(c.split(';')[0]), env)).json(), { user: 'Boss' });
});
test('wrong user, wrong password, empty and junk bodies are refused', async () => {
  for (const b of [{ username: 'Boss', password: 'nope' }, { username: 'boss2', password: 'test-pass' }, { username: '', password: '' }, {}, 'junk', 'null']) {
    const r = await post(b);
    assert.equal(r.status, 401, JSON.stringify(b));
    assert.equal(r.headers.get('set-cookie'), null);
  }
});
test('forged, altered and expired cookies are refused', async () => {
  const c = (await login()).split(';')[0];
  const [exp, sig] = c.split('=')[1].split('.');
  for (const v of ['', 'x', `${exp}.`, `${Number(exp) + 1}.${sig}`, `Infinity.${sig}`, `${exp}.${'0'.repeat(64)}`]) assert.equal(await signedIn(withCookie(`aal.session=${v}`), env), null, v);
  assert.equal(await signedIn(withCookie(c), env, Number(exp) + 1), null);
});
test('a changed password ends old sessions', async () => {
  assert.equal(await signedIn(withCookie((await login()).split(';')[0]), { ...env, ADMIN_PASSWORD: 'new' }), null);
});
test('missing setup lets nobody in', async () => {
  for (const k of Object.keys(env)) assert.equal((await post({ username: 'Boss', password: 'test-pass' }, { ...env, [k]: '' })).status, 503, k);
  assert.equal((await post({ username: 'Boss', password: 'test-pass' }, { ...env, SESSION_SECRET: 'short' })).status, 503);
});
test('sign out clears the cookie', async () => {
  assert.match((await handleLogin(new Request(url, { method: 'DELETE' }), env)).headers.get('set-cookie')!, /^aal\.session=;.*Max-Age=0/);
});
