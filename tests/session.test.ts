import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleLogin, memoryStore, signedIn, type LockStore } from '../src/lib/session.ts';

const env = { ADMIN_USER: 'Boss', ADMIN_PASSWORD: 'test-pass', SESSION_SECRET: 'x'.repeat(32) };
const url = 'http://localhost/api/login';
const post = (body: unknown, e: Record<string, string> = env, store: LockStore = memoryStore(), ip = '1.1.1.1', now = Date.now()) =>
  handleLogin(new Request(url, { method: 'POST', headers: { 'x-real-ip': ip }, body: typeof body === 'string' ? body : JSON.stringify(body) }), e, store, 0, now);
const good = { username: 'Boss', password: 'test-pass' }, bad = { username: 'Boss', password: 'nope' };
const HOUR = 3600e3;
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
test('three wrong guesses lock that network for 24 hours, even for the right password', async () => {
  const store = memoryStore(), t = 1e12, at = (b: object, h: number, ip?: string) => post(b, env, store, ip, t + h * HOUR);
  assert.match((await (await at(bad, 0)).json()).error, /2 tries left/);
  assert.match((await (await at(bad, 1)).json()).error, /1 try left/);
  const third = await at(bad, 2);
  assert.equal(third.status, 429);
  assert.match((await third.json()).error, /24 hours/);
  const right = await at(good, 3);
  assert.equal(right.status, 429);
  assert.equal(right.headers.get('set-cookie'), null);
  assert.equal(right.headers.get('retry-after'), String(23 * 3600));
  assert.equal((await at(good, 3, '2.2.2.2')).status, 200, 'another network is not locked');
  assert.equal((await at(good, 25.9)).status, 429);
  assert.equal((await at(good, 26)).status, 200);
});
test('a right login clears the count, and so do 24 quiet hours', async () => {
  const store = memoryStore(), t = 1e12, at = async (b: object, h: number) => (await post(b, env, store, '3.3.3.3', t + h * HOUR)).status;
  assert.deepEqual([await at(bad, 0), await at(bad, 0), await at(good, 0), await at(bad, 0), await at(bad, 0)], [401, 401, 200, 401, 401]);
  assert.deepEqual([await at(bad, 24), await at(bad, 24), await at(bad, 24)], [401, 401, 429]);
});
test('a new password lifts the lock', async () => {
  const store = memoryStore();
  for (let i = 0; i < 3; i++) await post(bad, env, store);
  assert.equal((await post(good, env, store)).status, 429);
  assert.equal((await post({ ...good, password: 'new' }, { ...env, ADMIN_PASSWORD: 'new' }, store)).status, 200);
});
test('guesses sent at the same moment count one by one', async () => {
  const store = memoryStore(), all = await Promise.all(Array.from({ length: 12 }, () => post(bad, env, store, '4.4.4.4')));
  assert.equal(all.filter((r) => r.status === 401).length, 2);
  assert.equal((await post(good, env, store, '4.4.4.4')).status, 429);
});
test('one IPv6 home is one network', async () => {
  const store = memoryStore();
  for (const n of [1, 2, 3]) await post(bad, env, store, `2001:db8:1:2:${n}::9`);
  assert.equal((await post(good, env, store, '2001:db8:1:2::1')).status, 429);
  assert.equal((await post(good, env, store, '2001:db8:1:3::1')).status, 200);
});
test('store down: the count goes on in memory, nobody guesses freely and the owner is not shut out', async () => {
  const err = console.error; console.error = () => {};
  const down: LockStore = { read: async () => { throw new Error('down'); }, write: async () => { throw new Error('down'); } };
  try {
    assert.equal((await post(good, env, down, '9.9.9.9')).status, 200);
    const codes = []; for (let i = 0; i < 4; i++) codes.push((await post(bad, env, down, '9.9.9.8')).status);
    assert.deepEqual(codes, [401, 401, 429, 429]);
  } finally { console.error = err; }
});
