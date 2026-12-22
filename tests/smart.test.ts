import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactClip, mockFor, smartPlan } from '../src/lib/smart.ts';
import { readPlan, type Scene } from '../src/lib/director.ts';
import { themeOf } from '../src/lib/smartdraw.ts';
import { contrast } from '../src/lib/basebg.ts';
import { PACKS } from '../src/lib/packs.ts';
import { renderEdit } from '../src/lib/undo.ts';
import { packById } from '../src/lib/packs.ts';
import { runAiEdit, AI_DEFAULTS } from '../src/lib/aiedit.ts';

/** Words of a line, 0.3 s each, from t = 0. */
const say = (text: string) => text.split(' ').map((w, i) => ({ w, s: i * 0.3, e: i * 0.3 + 0.28 }));
const plan = (text: string, o = {}) => { const w = say(text); return smartPlan(w, w.at(-1)!.e + 0.4, o); };
const OPEN = 'Here is a small thing that nobody told you about yet. ';
const kinds = (s: Scene[]) => s.map((x) => x.graphic?.kind ?? (x.phone ? 'phone' : x.comment ? 'comment' : x.on));
const has = (text: string, kind: string) => { const s = plan(OPEN + text).scenes; const hit = s.find((x) => x.graphic?.kind === kind); assert.ok(hit, `${kind} in "${text}" -> ${kinds(s)}`); return hit.graphic as any; };

test('each kind of line gets its own graphic', () => {
  assert.equal(has('Go to Google and search Arena AI today.', 'search').type.text, 'Arena AI today');
  assert.equal(has('Now open free.ai and have a good look.', 'site').url.text, 'free.ai');
  assert.deepEqual([has('You can download over 1,000 Excel templates right now.', 'count').value, has('It gives you a score of 80 percent every time.', 'count').post], [1000, '%']);
  assert.equal(has('It has almost half a million stars today.', 'count').value, 500000);
  assert.deepEqual(has('It works with PDFs, website links, spreadsheets, and Notion pages.', 'tiles').items.map((x: any) => x.text), ['PDFs', 'Website links', 'Spreadsheets', 'Notion pages']);
  assert.deepEqual(has('Unlock new regions, collect badges, and keep your streak alive.', 'steps').items.length, 3);
  assert.deepEqual(has('And it is free with no signup.', 'checks').items.map((x: any) => x.text), ['Free', 'No sign-up']);
  assert.equal(has('It turns the topic into a board of colorful sticky notes.', 'flow').b.icon, 'mock:notes');
  assert.equal(has('So instead of rereading the same pages you look once.', 'versus').a.text, 'Rereading the same pages');
  assert.ok(plan(OPEN + 'Then ask Claude to pick up where you left off.').scenes.some((s) => s.phone?.name === 'Claude' && s.phone.type![0].text === 'Pick up where you left off'));
  assert.equal(plan(OPEN + 'Comment TOOLS and I\'ll send you the link.').scenes.at(-1)!.comment!.text.text, 'TOOLS');
});
test('a label is not a figure, "free APIs" is not a price, and "don\'t code" is not code', () => {
  assert.ok(!kinds(plan('Websites that feel illegal to know, part 20. This one is for people who like learning.').scenes).includes('count'));
  assert.ok(!kinds(plan(OPEN + 'You get a giant list of free APIs you can use.').scenes).includes('checks'));
  assert.ok(!kinds(plan(OPEN + 'And if you don\'t code there is another way.').scenes).includes('mock'));
});
test('a title never drops a "not" and says the opposite', () => {
  for (const x of ['My rich dad never bought lottery tickets.', 'You need skills most people were never taught in school.', 'This isn\'t a promise of results.', 'That is why the rich don\'t spend their money on hope.'])
    for (const s of plan(OPEN + x).scenes.slice(1)) { const line = s.title?.lines.map((l) => l.text).join(' '); if (line) assert.match(line, /NEVER|N'T|NOT/, line); }
});
test('every plan is valid, opens on the speaker, needs no picture and never leaves a page empty', () => {
  for (const x of ['Hi.', 'One two three four five six seven eight nine ten.', OPEN + 'Pick one, upload it, match your look, and add the chatbot. There is a free plan. Comment BOT now.', 'search , , , and or 5 % . no no no. turn into into. go to']) {
    const p = plan(x); readPlan(JSON.stringify(p));
    assert.equal(p.scenes[0].start, 0);
    for (const s of p.scenes) { assert.ok(s.on !== 'page' || s.graphic || s.phone, 'empty page'); assert.ok(!s.picture && !s.desk && !s.phone?.asked); }
  }
  assert.equal(plan(OPEN + 'It works.').scenes[0].on, 'face');
  assert.deepEqual(smartPlan([], 3).scenes, []);
});
test('no blank screen: he speaks until a phone or a list has something on it', () => {
  const p = plan(OPEN + 'If you would rather have notes then say slash sticky notes, your topic, image.'), i = p.scenes.findIndex((s) => s.phone);
  assert.equal(p.scenes[i - 1].on, 'face'); assert.ok(p.scenes[i].phone!.type![0].at - p.scenes[i].start < 1);
  for (const s of p.scenes) if (s.graphic && 'items' in s.graphic) assert.ok(s.graphic.items[0].at - s.start < 1.2);
});
test('a library clip needs two of the line\'s own words in its name', () => {
  const row = (name: string) => ({ id: name, name, folder_path: '', tab: 'broll', fields: { words: name.split('-'), industry: '', sub: '', action: '' } }) as any;
  const rows = ['data-streams-dividing-into-branches.mp4', 'coaching-placing-affirmation-note-on-mirror.mp4', 'person-reading-book-at-table.mp4'].map(row);
  assert.equal(exactClip('your topic in the center and a branch for each key part'.split(' '), rows, new Set()), null);
  assert.equal(exactClip('one idea on each note'.split(' '), rows, new Set()), null);
  assert.equal(exactClip('reading the same book again'.split(' '), rows, new Set())?.name, 'person-reading-book-at-table.mp4');
});
test('the thing named first is the thing drawn', () => assert.deepEqual([mockFor('a realistic photo of the room'), mockFor('a clean mind map picture'), mockFor('design your entire home'), mockFor('hello there')], ['image', 'mindmap', 'room', null]));
test('the AI edit: Smart writes a plan, Claude leaves the shots automatic, effects off means no sounds and no zoom', () => {
  const words = say(OPEN + 'It works with PDFs, website links, spreadsheets, and Notion pages.'), p = { id: 'p', name: 'p', words, srcDur: 9, packId: 'auto', autoPackId: 'mint', capStyle: 'auto', aspect: '9:16', seed: 3, captions: true, textProps: {}, shotEdits: {}, brolls: [], cutout: true, face: { x: 0.5, y: 0.3 } } as any;
  const c = { ...AI_DEFAULTS, aspect: '9:16' as const, face: { x: 0.5, y: 0.3 } };
  const smart = runAiEdit(p, c, []);
  assert.equal(smart.plan?.by, 'smart'); assert.ok(smart.plan!.sounds!.length > 0);
  assert.equal(runAiEdit(smart, { ...c, director: 'claude' }, []).plan, undefined);
  const still = runAiEdit(p, { ...c, effects: false }, []).plan!;
  assert.deepEqual(still.sounds, []); assert.ok(still.scenes.every((s) => !s.zoom || s.zoom === 1 || s.comment));
});
test('graphics stay readable in every template: words on cards, and words on the accent colour', () => {
  for (const p of PACKS) { const t = themeOf(p); assert.ok(contrast(t.ink, t.card) >= 4, `${p.id} card ${contrast(t.ink, t.card).toFixed(1)}`); assert.ok(contrast(t.on, t.accent) >= 3, `${p.id} accent ${contrast(t.on, t.accent).toFixed(1)}`); }
});
test('a problem, a result and a comparison each get their own look', () => {
  assert.equal(has('The problem is you cook them too hot.', 'text').tone, 'bad');
  assert.equal(has('That\'s how ordinary people finish early.', 'text').tone, 'good');
  const v = has('That is the difference between hoping and building.', 'versus'); assert.deepEqual([v.a.text, v.b.text], ['Hoping', 'Building']);
});
test('orders in a row are steps, and "First… Second… Third…" is one list that grows', () => {
  assert.deepEqual(has('Crack three eggs into a pan, add a spoon of butter, and keep the heat low.', 'steps').items.length, 3);
  const g = plan(OPEN + 'First, I wrote down every expense. Second, I cancelled eleven subscriptions. Third, I moved the money away.').scenes.filter((s) => s.graphic?.kind === 'steps').map((s) => (s.graphic as any).items.length);
  assert.equal(g.at(-1), 3); assert.ok(g.every((n, i) => !i || n > g[i - 1]), String(g)); // it grows; a step too quick to show alone joins the next
});
test('a chart only for things a chart can show', () => {
  assert.ok(!kinds(plan(OPEN + 'When the chest falls, the weight moves to your spine.').scenes).includes('trend'));
  assert.ok(kinds(plan(OPEN + 'After that our sales doubled in a week.').scenes).includes('trend'));
});
test('a smart plan is laid out in the look\'s own layouts, live, and never loses or reorders a title\'s words', () => {
  const words = say(OPEN + 'I did not earn more. You are dropping your chest. It works with PDFs, website links, spreadsheets, and Notion pages. My rich dad never bought lottery tickets. Comment BOT now.'), end = words.at(-1)!.e + 0.4;
  const p = { words, srcDur: end, seed: 3, shotEdits: {}, cutout: true, plan: smartPlan(words, end) } as any, pack = packById('mint');
  const of = (layoutMix: any, o = {}) => renderEdit({ ...p, layoutMix, ...o }, pack, {}).shots, used = (s: any[]) => new Set(s.map((x) => x.panel ?? (x.scene ? 'scene' : x.layout)));
  assert.ok(used(of({ circle: 3, full: 1 })).has('circle')); assert.ok(used(of({ split: 1 })).has('split')); assert.ok(!used(of({ split: 1 })).has('circle'));
  assert.deepEqual([...used(of({ full: 1 }))], ['scene']);
  assert.ok(!used(of({ frame: 1 }, { cutout: false })).has('frame') && used(of({ frame: 1 }, { cutout: false })).has('arch'));
  for (const L of ['arch', 'card', 'page', 'float', 'polaroid']) { const s = of({ [L]: 1 }); assert.equal(s[0].scene?.on, 'face'); assert.ok(s.at(-1)!.scene?.comment);
    for (const x of s) if (x.mg) { const m = x.mg as any, t = (m.kind === 'keyword' ? m.text : m.order === 'big-small' ? `${m.big} ${m.small}` : `${m.small} ${m.big}`).trim().toLowerCase(); const title = p.plan.scenes[+x.key.slice(4)].title.lines.map((l: any) => l.text).join(' ').toLowerCase(); assert.equal(t, title); } }
});
test('a set look says the plain graphic lines itself, whole, and leaves lists, numbers and charts drawn', () => {
  const words = say(OPEN + 'Nobody told me this about money. A good plan saves your whole week. After that our sales doubled in a week. We went from 10 to 45 customers.'), end = words.at(-1)!.e + 0.4;
  const plan = smartPlan(words, end), of = (L: string) => renderEdit({ words, srcDur: end, seed: 3, shotEdits: {}, cutout: true, plan, layoutMix: { [L]: 1 } } as any, packById('mint'), {}).shots;
  for (const L of ['spotlight', 'checklist', 'site']) {
    let taken = 0;
    for (const x of of(L)) {
      const g = plan.scenes[+x.key.slice(4)].graphic; if (!g) continue;
      if (g.kind !== 'idea' && g.kind !== 'text') { assert.ok(x.scene?.graphic, g.kind); continue; }
      taken++; assert.equal(x.layout, L); const m = x.mg as any, line = g.kind === 'idea' ? g.text : g.words.map((w) => w.text).join(' ');
      assert.equal((m.order === 'big-small' ? `${m.big} ${m.small}` : `${m.small} ${m.big}`).trim().toLowerCase(), line.toLowerCase());
    }
    assert.ok(taken, L);
  }
  assert.ok(of('sticker').some((x) => x.scene?.graphic)); // other looks keep their drawn pages
});
test('what the AI #659 video taught: half phrases, orders to imagine, lead-ins and near-miss clips', () => {
  const g = (x: string) => plan(OPEN + x).scenes.map((s) => JSON.stringify(s.graphic ?? s.title ?? '')).join(' ');
  assert.match(g('And the results are hard to ignore.'), /hard to ignore|HARD TO IGNORE/i);
  assert.ok(!g("Picture a giant rubik's cube inside a warehouse.").includes('"image"')); assert.match(g("Picture a giant rubik's cube inside a warehouse."), /"cube"/);
  assert.deepEqual(has('Next on the list, strawberries and mushrooms.', 'tiles').items.map((x: any) => x.text), ['Strawberries', 'Mushrooms']);
  assert.match(g('The crops grow pesticide -free.'), /pesticide-free/i);
  const row = (name: string) => ({ id: name, name, folder_path: '', tab: 'broll' }) as any, rows = ['camera-inspecting-metal-component-1080p.mp4', 'ecommerce-online-shopping-adding-to-cart-on-phone-clip-d.mp4'].map(row);
  for (const x of ['Cameras and AI inspect the plants as they grow', 'a company whose machines usually fetch online shopping orders']) assert.equal(exactClip(x.split(' '), rows, new Set()), null);
});
test('a title never runs past three lines, and keeps its words by using longer lines first', () => {
  for (const x of ["Things you didn't know you can do with Claude today. " + OPEN, 'Now what career do you really want to pick in 2030?', 'When people list the job safest from AI, farming always makes the top three.'])
    for (const s of plan(x).scenes) assert.ok((s.title?.lines.length ?? 0) <= 3, JSON.stringify(s.title));
  assert.match(plan("Things you didn't know you can do with Claude today. " + OPEN).scenes[0].title!.lines.map((l) => l.text).join(' '), /CLAUDE/);
});

test('16:9 sides: the speaker changes side after three graphics in a row, or after two when he has been back on camera', async () => {
  const { planEdit } = await import('../src/lib/director.ts'), { buildEdit } = await import('../src/lib/style.ts');
  const g = { kind: 'text' as const, words: [{ text: 'Hi', at: 0 }] }, page = (start: number) => ({ start, on: 'page' as const, look: 'pack' as const, graphic: g }), face = (start: number) => ({ start, on: 'face' as const });
  const scenes = [face(0), page(1), page(2), page(3), page(4), page(5), face(6), page(7), page(8), face(9), page(10)];
  const ws = Array.from({ length: 24 }, (_, i) => ({ w: 'word', s: i * 0.5, e: i * 0.5 + 0.4 }));
  const e = planEdit(buildEdit(ws, 12, packById('career')!, 1), { scenes, by: 'smart' } as never, { layouts: { split: 1 }, cutout: true, seed: 1 });
  assert.deepEqual(e.shots.filter((s) => s.scene?.on === 'page').map((s) => (s.mirror ? 'L' : 'R')).join(''), 'RRRLLRRL');
});

test('no quick shots: the hook and the call to action hold at least 2.4 s, the middle 2.0 s, and the last line is a big centred title', () => {
  const text = OPEN + 'They pull bins and move them to the light, water, and nutrients each plant needs. Seeding happens automatically. Greens are ready in 15 days, about half the time. Water gets recycled. The work that changed is the bending, picking, and hauling. Next on the list, strawberries and mushrooms. Farming was supposed to be the safe job. Now what career do you want to pick in 2030?';
  const w = say(text), end = w.at(-1)!.e + 0.4, sc = smartPlan(w, end, {}).scenes;
  sc.forEach((s, i) => { const len = (sc[i + 1]?.start ?? end) - s.start, edge = s.start < Math.min(4, end * 0.25) || s.start > end - Math.min(10, end * 0.3); assert.ok(len >= (edge ? 2.4 : 2.0) * Math.min(1, end / 30) * 0.8 - 0.02, // a whole sentence may be a little under
      `scene ${i} ${len.toFixed(2)}s ${kinds([s])}`); });
  assert.equal(sc.at(-1)!.title?.pos, 'middle');
  for (const s of sc) { const g = s.graphic, first = !g ? s.start : g.kind === 'text' ? g.words[0].at : 'items' in g ? g.items[0].at : s.start; if (s.on === 'page') assert.ok(first - s.start <= 0.15, `empty page for ${(first - s.start).toFixed(2)}s: ${kinds([s])}`); } // never an empty frame
  assert.equal(sc[0].on, 'face'); // he still opens it
  for (const s of sc) if (s.graphic && 'items' in s.graphic && s.graphic.head) assert.doesNotMatch(s.graphic.head, /\s(is|the|a|of|to)$/i);
});
