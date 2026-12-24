import { test } from 'node:test';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { planOf, scriptOf } from '../src/lib/claudeplan.ts';
import { MOCKS, PLAIN, SCHEMA, type ClaudeOut, type ClaudeScene } from '../src/lib/claudeschema.ts';
import { blobStore, type Files } from '../server/claudeblob.ts';
import { costOf, handleClaude, HOLD, MODEL, readKit, plain, promptOf, readAsk, skillsFor, type Ask, type Kit, type Learned, type Store } from '../src/lib/claudeserver.ts';
import { handleLogin, signedIn } from '../src/lib/session.ts';
import { ICONS } from '../src/lib/icons.ts';
import { nearest } from '../src/lib/meaning.ts';
import { readPlan } from '../src/lib/director.ts';
import { renderEdit } from '../src/lib/undo.ts';
import { packById } from '../src/lib/packs.ts';

const say = (text: string) => text.split(' ').map((w, i) => ({ w, s: i * 0.35, e: i * 0.35 + 0.33 }));
const TEXT = 'Most teams lose money on tools they never open. We checked forty accounts last month, and the average was $400 a month. Here is what we did instead. We kept one tool, moved everything there, and trained the team. Now the bill is down and nobody misses the rest. Would you cancel yours today, or wait another year?';
const words = say(TEXT), end = words.at(-1)!.e + 0.3, S = scriptOf(words, end);
const at = (w: string) => S.T.findIndex((x) => x.low === w || x.t === w), phrase = (w: string) => S.phrases.findLastIndex((k) => k <= at(w));
const G = { kind: 'none', text: '', value: 0, pre: '', post: '', word: 0, items: [], what: '', icon: '', up: false, strike: false } as ClaudeScene['graphic'];
const sc = (p: number, show: ClaudeScene['show'], more: Partial<ClaudeScene> = {}, g: Partial<ClaudeScene['graphic']> = {}): ClaudeScene => ({ phrase: p, show, key: -1, tone: 'none', clip: '', why: 'x', ...more, graphic: { ...G, ...g } });
const good = (): ClaudeOut => ({ missing: '', scenes: [
  sc(0, 'words', { key: at('money') }),
  sc(phrase('checked'), 'words'),
  sc(phrase('$400'), 'graphic', {}, { kind: 'count', value: 400, pre: '$', text: 'A month', word: at('$400') }),
  sc(phrase('instead'), 'speaker'),
  sc(phrase('kept'), 'graphic', {}, { kind: 'steps', items: [{ text: 'Keep one tool', icon: 'check', word: at('kept') }, { text: 'Move everything', icon: 'layers', word: at('moved') }, { text: 'Train the team', icon: 'users', word: at('trained') }] }),
  sc(phrase('bill'), 'words'), sc(phrase('cancel'), 'words', { key: at('cancel') }),
] });

test('the script names every word by number, and a phrase starts only after a mark or a pause', () => {
  assert.match(S.text, /^P0 0\.0 \| 0:Most 1:teams/); assert.equal(S.T.length, words.length);
  for (const k of S.phrases.slice(1)) assert.match(words[k - 1].w, /[.,?!]$/);
});
test('a good answer becomes a plan: timed by the words, readable, with his key word, and drawn in the template', () => {
  const { plan, problems } = planOf(good(), S); assert.deepEqual(problems, []); readPlan(JSON.stringify(plan));
  assert.equal(plan!.by, 'claude'); assert.ok(plan!.scenes[0].said!.some((w) => w.key && w.text === 'money'));
  const count = plan!.scenes.find((s) => s.graphic?.kind === 'count')!.graphic as any; assert.ok(Math.abs(count.at - words[at('$400')].s) < 0.2); // a hair early when the scene ends soon after
  const steps = plan!.scenes.find((s) => s.graphic?.kind === 'steps')!.graphic as any; assert.ok(Math.abs(steps.items[1].at - words[at('moved')].s) < 0.05);
  for (const recipe of ['glass', 'ring', 'paper'] as const) assert.ok(renderEdit({ words, srcDur: end, seed: 1, shotEdits: {}, cutout: true, plan: plan!, recipe, rules: true } as any, packById('ignite')).shots.every((s) => s.skin === recipe));
  assert.ok(renderEdit({ words, srcDur: end, seed: 1, shotEdits: {}, cutout: true, plan: plan!, layoutMix: { arch: 1 } } as any, packById('mint')).shots.some((s) => s.layout === 'arch' || s.panel === 'arch'), 'a template without a recipe lays it out too');
});
test('what breaks a rule is named by scene and never drawn', () => {
  const wrong = (f: (o: ClaudeOut) => void, re: RegExp) => { const o = good(); f(o); const r = planOf(o, S); assert.match(r.problems.join('\n'), re); return r.plan!; };
  const p = wrong((o) => { o.scenes[2].graphic.value = 500; }, /Scene 3 .*500, which he does not say/); assert.ok(!p.scenes.some((s) => s.graphic?.kind === 'count'));
  wrong((o) => { o.scenes[4].graphic.items[0].text = 'Save 90%'; }, /90, which he does not say/);
  wrong((o) => { o.scenes[0].show = 'graphic'; }, /graphic.kind is missing|first scene must be/); wrong((o) => { o.scenes[3].phrase = 0; }, /Scene 4 starts at phrase 0/);
  wrong((o) => { o.scenes[3].phrase = 99; }, /no higher than/); wrong((o) => { o.scenes[3].show = 'clip'; o.scenes[3].clip = 'c9'; }, /no clip "c9"/);
  wrong((o) => { o.scenes[4].graphic.items.length = 1; }, /needs 2 to 6 items/);
  const one = good(); one.scenes[4].graphic.text = '1. What we did'; assert.deepEqual(planOf(one, S).problems, [], 'he says "one tool", so a point may be numbered 1');
  assert.equal(planOf({ scenes: [], missing: '' }, S).plan, null); assert.equal(planOf(null as any, S).plan, null);
});
test('new graphics: scores in a row become one chart, a trend shows how much, a quote is his own words', () => {
  const ws = say('Three models were tested this week. The first one scored 65, the second one scored 61, and the third one scored 59. Our bill then fell by 40% in one month. She said, I want to start on Monday. An email came in right after that. And that is why we changed everything here.'), S2 = scriptOf(ws, ws.at(-1)!.e + 0.3);
  const w = (x: string) => S2.T.findIndex((y) => y.t === x || y.low === x), p = (x: string) => S2.phrases.findLastIndex((k) => k <= w(x));
  const score = (v: number, name: string) => sc(p(`${v}`), 'graphic', {}, { kind: 'count', value: v, text: name, word: w(`${v}`) });
  const { plan, problems } = planOf({ missing: '', scenes: [sc(0, 'words'), score(65, 'First'), score(61, 'Second'), score(59, 'Third'), sc(p('bill'), 'graphic', {}, { kind: 'trend', value: 40, post: '%', text: 'Our bill', word: w('40%'), up: false }), sc(p('monday'), 'graphic', {}, { kind: 'chat', word: w('want') - 1 }), sc(p('email'), 'graphic', {}, { kind: 'notify', icon: 'mail', text: 'An email came in', word: w('email') }), sc(p('changed'), 'words')] }, S2);
  assert.ok(!problems.some((x) => /needs|does not say/.test(x)), problems.join()); readPlan(JSON.stringify(plan)); const g = plan!.scenes.map((x) => x.graphic as any);
  assert.deepEqual(g.slice(1, 4).map((x) => x.items.length), [1, 2, 3]); assert.ok(g.slice(1, 4).every((x) => x.kind === 'bars' && x.items[0].of === 3));
  assert.equal(g[4].kind, 'count'); assert.equal(g[4].way, 'down'); assert.equal(g[5].words.map((x: any) => x.text).join(' '), 'I want to start on Monday'); assert.equal(g[5].me, undefined); assert.equal(g[6].kind, 'notify');
});
test('clips: the listed ones only, each once, 8 seconds apart', () => {
  const row = (id: string) => ({ id, name: `${id}.mp4`, folder_path: '', tab: 'broll' }) as any, o = good(); o.scenes[3] = sc(o.scenes[3].phrase, 'clip', { clip: 'c1' }); o.scenes[5] = sc(o.scenes[5].phrase, 'clip', { clip: 'c1' });
  const r = planOf(o, S, { clips: { c1: row('office') } }); assert.equal(r.plan!.scenes.filter((s) => s.on === 'clip').length, 1); assert.match(r.problems.join(), /used already|8 seconds apart|a fifth/);
  assert.deepEqual(nearest([[1, 0], [0, 1]], [[0.9, 0], [0, 0.5], [0.1, 0.1]], 5), [0, 1]);
});
test('the schema is strict all the way down, and its icons and drawings exist', () => {
  const walk = (x: any): void => { if (!x || typeof x !== 'object') return; if (x.type === 'object') { assert.equal(x.additionalProperties, false); assert.deepEqual(x.required, Object.keys(x.properties)); } Object.values(x).forEach(walk); }; walk(SCHEMA);
  for (const i of PLAIN) assert.ok(i in ICONS, i); assert.equal(new Set(MOCKS).size, MOCKS.length);
});

// ---------- the server ----------
const kit: Kit = { core: 'CORE', packs: { a: { about: '', text: 'PACK A' }, b: { about: '', text: 'PACK B' }, c: { about: '', text: 'PACK C' } }, templates: { TPL_081: { sheet: 'SHEET', tags: ['a'], spare: ['b', 'c'] } }, other: { tags: ['b'], spare: [] } };
const shelf = (spent = 0) => { const s = { spent, learned: [] as Learned[] }; const store: Store = { kit: async () => kit, learned: async () => s.learned, teach: async (l) => { s.learned.push(l); }, spent: async () => s.spent, spend: async (_, usd) => { s.spent += usd; } }; return { s, store }; };
const env = { ADMIN_USER: 'admin', ADMIN_PASSWORD: 'a long test password', SESSION_SECRET: 'x'.repeat(40), ANTHROPIC_API_KEY: 'test' };
const cookie = (await handleLogin(new Request('http://x/', { method: 'POST', body: JSON.stringify({ username: env.ADMIN_USER, password: env.ADMIN_PASSWORD }) }), env)).headers.get('set-cookie')!.split(';')[0];
const ask: Ask = { script: S.text, clips: [], template: { id: 'TPL_081', name: 'Glass' }, round: 0 };
const req = (method: string, body?: unknown, c = cookie) => new Request('http://x/api/claude', { method, headers: { cookie: c }, ...(body !== undefined && { body: JSON.stringify(body) }) });
const usage = { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 4000, cache_read_input_tokens: 10000 };
/** Stands in for the SDK: records the request, streams an answer in pieces. */
const fake = (answer: string, stop_reason = 'end_turn', fail?: Error) => {
  const calls: any[] = [];
  const client = { beta: { messages: { stream: (b: any) => { calls.push(b); return { async *[Symbol.asyncIterator]() { yield { type: 'message_start', message: { usage: { ...usage, output_tokens: 1 } } }; if (fail) throw fail; for (let i = 0; i < answer.length; i += 50) yield { type: 'content_block_delta', delta: { type: 'text_delta', text: answer.slice(i, i + 50) } }; }, finalMessage: async () => ({ stop_reason, usage, content: [{ type: 'text', text: answer }] }) }; } } } } as unknown as Anthropic;
  return { client, calls };
};
const parts = { signedIn, schema: SCHEMA };
const lines = async (r: Response) => (await r.text()).trim().split('\n').map((l) => JSON.parse(l));

test('only the signed-in admin gets in, and the month\'s limit stops it', async () => {
  const f = fake(JSON.stringify(good()));
  for (const m of ['GET', 'POST', 'PUT']) assert.equal((await handleClaude(req(m, m === 'GET' ? undefined : ask, ''), env, shelf().store, parts, f.client)).status, 401);
  assert.equal((await handleClaude(req('POST', ask), env, shelf(25).store, parts, f.client)).status, 402); assert.equal((await handleClaude(req('POST', ask), { ...env, CLAUDE_LIMIT_USD: '0' }, shelf().store, parts, f.client)).status, 402);
  assert.equal(f.calls.length, 0, 'nothing was asked, so nothing was spent');
  const g = await (await handleClaude(req('GET'), { ...env, ANTHROPIC_API_KEY: '' }, shelf().store, parts)).json(); assert.deepEqual([g.ready, g.limit], [false, 25]); assert.match(g.why, /key/);
});
test('an edit: the plan comes back in lines, the cost is counted, the key and the brief stay on the server', async () => {
  const f = fake(JSON.stringify(good())), h = shelf(), r = await handleClaude(req('POST', ask), env, h.store, parts, f.client), ls = await lines(r), last = ls.at(-1);
  assert.equal(last.type, 'done'); assert.deepEqual(last.out, good()); assert.ok(ls.filter((l) => l.type === 'scenes').length > 1); assert.deepEqual(last.skills, ['a']);
  assert.equal(costOf(usage), (1000 * 4 + 4000 * 5 + 10000 * 0.2 + 2000 * 20) / 1e6); assert.ok(Math.abs(h.s.spent - costOf(usage)) < 1e-9);
  assert.doesNotMatch(JSON.stringify(ls), /CORE|SHEET|PACK/); const b = f.calls[0]; assert.equal(b.model, MODEL); assert.equal(b.output_config.format.schema, SCHEMA); assert.ok(b.system.every((x: any) => x.cache_control));
});
test('what goes wrong is said plainly, and what it cost still counts', async () => {
  for (const [stop, re] of [['refusal', /declined/], ['max_tokens', /too long/], ['schema_enforcement_failed', /did not fit/]] as const) { const h = shelf(), l = (await lines(await handleClaude(req('POST', ask), env, h.store, parts, fake('{', stop).client))).at(-1); assert.equal(l.type, 'error'); assert.match(l.message, re); assert.ok(h.s.spent > 0); }
  const h = shelf(), l = (await lines(await handleClaude(req('POST', ask), env, h.store, parts, fake('', 'end_turn', new Error('secret detail sk-ant-123')).client))).at(-1); assert.doesNotMatch(l.message, /secret|sk-ant/); assert.ok(h.s.spent > 0);
  assert.match(plain(new Anthropic.APIConnectionError({ message: 'x' })), /internet/);
});
test('the first try uses the template\'s skills, the third adds another; a wish and what was taught go along', async () => {
  assert.deepEqual([0, 1, 2, 3].map((r) => skillsFor(kit, 'TPL_081', r)), [['a'], ['a'], ['a', 'b'], ['a', 'b', 'c']]); assert.deepEqual(skillsFor(kit, 'other', 0), ['b']);
  const h = shelf(); assert.equal((await handleClaude(req('PUT', { template: 'TPL_081', text: '  Fewer   figures ' }), env, h.store, parts)).status, 200); assert.equal((await handleClaude(req('PUT', { template: 'TPL_081', text: ' ' }), env, h.store, parts)).status, 400);
  const p = promptOf(kit, h.s.learned, { ...ask, wish: 'Calmer ending', before: good(), problems: ['Scene 2: too short'] }); assert.match(p.system[1].text, /SHEET[\s\S]*- Fewer figures[\s\S]*PACK A/); assert.match(p.user, /Calmer ending/); assert.match(p.user, /Scene 2: too short/);
  assert.equal(p.system[0].text, 'CORE', 'the brief is the same every time, so it stays in the cache'); assert.doesNotMatch(promptOf(kit, h.s.learned, { ...ask, template: { id: 'other', name: 'Mint' } }).system[1].text, /Fewer figures/);
});
test('a request that is too big or misshapen is turned away before anything is spent', () => {
  assert.ok(readAsk(ask)); for (const bad of [null, {}, { ...ask, script: '' }, { ...ask, script: 'x'.repeat(60001) }, { ...ask, clips: Array(101).fill({ id: 'c', name: 'n' }) }, { ...ask, wish: 'x'.repeat(1001) }, { ...ask, problems: [1] }, { ...ask, template: { id: 1, name: 'x' } }]) assert.equal(readAsk(bad), null);
});

// ---------- the website's store ----------
/** A private Blob store in memory: every write gets a new tag, and a write with an old one is refused. */
const files = () => { const m = new Map<string, { text: string; tag: string }>(); let n = 0; const f: Files = { read: async (p) => { await new Promise((r) => setTimeout(r, 1)); return m.get(p) ?? null; }, write: async (p, text, tag) => { if (m.get(p)?.tag !== tag) return false; m.set(p, { text, tag: `t${++n}` }); return true; } }; return { m, f }; };
test('on the website the instructions are loaded from a file, privately, and only a right one', async () => {
  const { m, f } = files(), store = blobStore(f), state = async () => (await handleClaude(req('GET'), env, store, parts)).json();
  const a = await state(); assert.deepEqual([a.ready, a.kit], [false, false]); assert.match(a.why, /not loaded on this site/); assert.equal((await handleClaude(req('POST', ask), env, store, parts)).status, 503);
  for (const bad of [{ hello: 1 }, { ...kit, core: '' }, { ...kit, packs: { a: 'x' } }, { ...kit, other: null }, { ...kit, core: 'x'.repeat(40001) }]) { assert.equal(readKit(bad), null); assert.equal((await handleClaude(req('PUT', { kit: bad }), env, store, parts)).status, 400); }
  assert.equal((await handleClaude(req('PUT', { kit }, ''), env, store, parts)).status, 401); assert.equal(m.size, 0);
  for (let i = 0; i < 2; i++) assert.equal((await handleClaude(req('PUT', { kit }), env, store, parts)).status, 200); // a second time replaces it
  const b = await state(); assert.deepEqual([b.ready, b.kit, b.why], [true, true, '']); assert.doesNotMatch(JSON.stringify(b), /CORE|SHEET|PACK/);
  const local = await (await handleClaude(req('GET'), env, shelf().store, parts)).json(); assert.equal('kit' in local, false); assert.equal((await handleClaude(req('PUT', { kit }), env, shelf().store, parts)).status, 400, 'this computer keeps its own files');
});
test('edits that end at the same moment are all counted, and the cost is held while one runs', async () => {
  const { f } = files(), store = blobStore(f); await Promise.all([1, 2, 3, 4, 5].map(() => store.spend('2026-12', 0.1))); assert.ok(Math.abs((await store.spent('2026-12')) - 0.5) < 1e-9);
  await store.teach({ template: '*', text: 'Calm', at: '' }); assert.equal((await store.learned()).length, 1); assert.ok(Math.abs((await store.spent('2026-12')) - 0.5) < 1e-9);
  const h = shelf(), c = fake(JSON.stringify(good())), r = await handleClaude(req('POST', ask), env, h.store, parts, c.client); assert.ok(h.s.spent >= HOLD || h.s.spent > 0, 'counted before the answer is in'); await r.text(); assert.ok(Math.abs(h.s.spent - costOf(usage)) < 1e-9);
});
test('when the store can not be reached nothing is asked, and a plan is never lost over bookkeeping', async () => {
  const c = fake(JSON.stringify(good())), down = { ...shelf().store, spent: async () => { throw new Error('down'); } }; for (const m of ['GET', 'POST']) assert.equal((await handleClaude(req(m, m === 'GET' ? undefined : ask), env, down, parts, c.client)).status, 503); assert.equal(c.calls.length, 0);
  let n = 0; const later = { ...shelf().store, spend: async () => { if (n++) throw new Error('down'); } }; assert.equal((await lines(await handleClaude(req('POST', ask), env, later, parts, c.client))).at(-1).type, 'done');
});
