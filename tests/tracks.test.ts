import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit, cutPauses } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { defaultTimeline, timelineSegs, shotEditsOf, detach, capsFromTimeline, mainTrack, anchoredTime, syncAuto } from '../src/lib/tracks.ts';

// 10 s source, a word every 0.5 s, one 1 s pause (6.0–7.0). Shots: w0 hook, w4 card/stat, w8 punch, w12 split/cta.
const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const ts: number[] = [];
for (let t = 0; t < 10; t += 0.5) if (t < 6 || t >= 7) ts.push(t);
const words = T.map((w, i) => ({ w, s: ts[i], e: ts[i] + 0.4 }));
const pack = PACKS[0];
const shotEdits = { w0: { text: 'Big hook here' }, w4: { card: 'stack' as const }, w8: { layout: 'band' as const }, w12: { broll: { id: 'b1', mode: 'full' as const } } };
const proj = () => ({ srcDur: 10, words, shotEdits, brolls: [], userSfx: [], sound: { music: 'auto' } }) as any;
const old = () => buildEdit(words, 10, pack, 1, { edits: proj().shotEdits });
const viaTl = (tl: any, e: any) => buildEdit(words, 10, pack, 1, { segs: timelineSegs(tl), edits: shotEditsOf(tl, e) });
const shot = (e: any, k: string) => e.shots.find((s: any) => s.key === k);

test('defaultTimeline: track order, one Main Video item per cutPauses seg', () => {
  const tl = defaultTimeline(old(), proj());
  assert.deepEqual(tl.tracks.map((t) => t.kind), ['video', 'caption', 'text', 'broll', 'music', 'sfx']);
  assert.equal(mainTrack(tl).items.length, cutPauses(words, 10).length);
});

test('Review Focus 1: old project with all four ShotEdit fields gives the same segs, shots, caps through the timeline', () => {
  const e = old();
  assert.equal(shot(e, 'w0').mg.text, 'Big hook here');
  assert.equal(shot(e, 'w4').card, 'stack');
  assert.equal(shot(e, 'w8').layout, 'band');
  assert.deepEqual(shot(e, 'w12').broll, { id: 'b1', mode: 'full' });
  const e2 = viaTl(defaultTimeline(e, proj()), e);
  assert.deepEqual(e2.segs, e.segs);
  assert.deepEqual(e2.shots, e.shots);
  assert.deepEqual(e2.caps, e.caps);
});

test('blade + layout on the second half changes only shots whose first word is in it', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const m = mainTrack(tl);
  const a = m.items[0]; // source 0–6.02, holds w0 (0), w4 (2.0), w8 (4.0)
  const b = { ...a, id: 'half2', srcIn: 3, start: 3, props: { ...a.props, layout: 'split' } };
  m.items.splice(0, 1, { ...a, srcOut: 3, end: 3 }, b);
  const e2 = viaTl(tl, e);
  for (const s of e.shots) assert.equal(shot(e2, s.key).layout, s.key === 'w8' ? 'split' : s.layout, s.key);
});

test('every default item is auto, and default captions are not hand-made', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  for (const t of tl.tracks) for (const it of t.items) assert.equal(it.props.auto, true, t.kind);
  assert.equal(tl.tracks.find((t) => t.kind === 'broll')!.items.length, 1);
  assert.equal(capsFromTimeline(tl, e.segs), null);
});

test('detach: B-roll turns off the shot broll; music turns music off', () => {
  const e = old();
  const p = proj();
  const tl = defaultTimeline(e, p);
  const br = tl.tracks.find((t) => t.kind === 'broll')!.items[0];
  const r = detach(tl, br.id, p, pack.group);
  const it = r.tl.tracks.find((t) => t.kind === 'broll')!.items[0];
  assert.equal(it.props.auto, false);
  assert.equal(r.tl.shotEdits.w12.broll, null);
  assert.equal(shot(viaTl(r.tl, e), 'w12').broll, undefined);
  assert.deepEqual(tl.shotEdits.w12.broll, { id: 'b1', mode: 'full' }, 'input timeline untouched');
  const mu = tl.tracks.find((t) => t.kind === 'music')!.items[0];
  assert.equal(detach(tl, mu.id, p, pack.group).p.sound!.music, 'off');
});

test('detach: a plain hook text item sets mg: null and that shot loses its MG', () => {
  const edits = { ...shotEdits, w0: { ...shotEdits.w0, card: 'stack' as const } };
  const e = buildEdit(words, 10, pack, 1, { edits, hook: 'lower' });
  const tl = defaultTimeline(e, { ...proj(), shotEdits: edits });
  const tx = tl.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === 'w0')!;
  const r = detach(tl, tx.id, proj(), pack.group);
  assert.equal(r.refused, undefined);
  assert.equal(r.tl.shotEdits.w0.mg, null);
  assert.equal(r.tl.shotEdits.w0.card, 'stack', 'other fields kept');
  const viaLower = (t: any) => buildEdit(words, 10, pack, 1, { segs: timelineSegs(t), edits: shotEditsOf(t, e), hook: 'lower' });
  assert.equal(shot(viaLower(r.tl), 'w0').mg, undefined);
  assert.ok(shot(viaLower(r.tl), 'w12').mg, 'other shots keep theirs');
});

test('R16 detach refuses items the overlay pass cannot draw the same way, and returns the inputs', () => {
  const p = proj();
  const mk = (kind: 'text' | 'broll', props: Record<string, unknown>) => {
    const tl = defaultTimeline(old(), p);
    const it = { id: 'x', start: 1, end: 2, props: { auto: true, shotKey: 'w4', ...props } };
    tl.tracks.find((t) => t.kind === kind)!.items = [it];
    return tl;
  };
  const cases: [string, 'text' | 'broll', Record<string, unknown>][] = [
    ['split B-roll', 'broll', { mode: 'split', shotLayout: 'broll' }],
    ['B-roll on float', 'broll', { mode: 'full', shotLayout: 'float' }],
    ['B-roll on gallery', 'broll', { mode: 'full', shotLayout: 'gallery' }],
    ['B-roll on stacked', 'broll', { mode: 'full', shotLayout: 'stacked' }],
    ['stat', 'text', { mg: { kind: 'stat', value: '10%', label: 'x', icon: 'up' } }],
    ['list', 'text', { mg: { kind: 'list', title: 't', items: ['a'], icon: 'up' } }],
    ['keyword', 'text', { mg: { kind: 'keyword', text: 'k', sub: 's', icon: 'up' } }],
    ['quote', 'text', { mg: { kind: 'quote', text: 'q', icon: 'up' } }],
    ['cta', 'text', { mg: { kind: 'cta', text: 'c', icon: 'up' } }],
    ['word', 'text', { mg: { kind: 'word', small: 's', big: 'B' } }],
    ['hook lockup', 'text', { mg: { kind: 'hook', text: 'h', end: 1, style: 'lockup', small: 's', big: 'B' } }],
    ['hook with a behind word', 'text', { mg: { kind: 'hook', text: 'h', end: 1, behind: 'money' } }],
    ['behind word', 'text', { behind: 'money' }],
  ];
  for (const [name, kind, props] of cases) {
    const tl = mk(kind, props);
    const r = detach(tl, 'x', p, pack.group);
    assert.equal(r.refused, 'Edit this one in the Shots panel.', name);
    assert.equal(r.tl, tl, name);
    assert.equal(r.p, p, name);
  }
  for (const [name, kind, props] of [['full B-roll on a B-roll shot', 'broll', { mode: 'full', shotLayout: 'broll' }], ['plain hook', 'text', { mg: { kind: 'hook', text: 'h', end: 1 } }]] as const) {
    const r = detach(mk(kind, props), 'x', p, pack.group);
    assert.equal(r.refused, undefined, name);
    assert.equal(r.tl.tracks.find((t) => t.kind === kind)!.items[0].props.auto, false, name);
  }
});

test('R16 defaultTimeline puts the shot layout on auto B-roll items', () => {
  const e = buildEdit(words, 10, pack, 1, { edits: { ...shotEdits, w12: { layout: 'float', broll: { id: 'b1', mode: 'full' } } } });
  const tl = defaultTimeline(e, proj());
  const br = tl.tracks.find((t) => t.kind === 'broll')!.items[0];
  assert.equal(br.props.shotLayout, 'float');
  assert.equal(detach(tl, br.id, proj(), pack.group).refused, 'Edit this one in the Shots panel.');
});

test('detach: caption makes the track hand-made and capsFromTimeline gives the same words', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const cap = tl.tracks.find((t) => t.kind === 'caption')!;
  const r = detach(tl, cap.items[0].id, proj(), pack.group);
  const caps = capsFromTimeline(r.tl, e.segs)!;
  assert.ok(caps);
  assert.deepEqual(caps.map((c) => c.words), e.caps.map((c) => c.words));
  caps.forEach((c, i) => { assert.ok(Math.abs(c.outS - e.caps[i].outS) < 1e-9 && Math.abs(c.outE - e.caps[i].outE) < 1e-9, `cap ${i}`); });
});

test('captions follow the speech after cutting 2.0–3.0 s of source', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const m = mainTrack(tl);
  const a = m.items[0];
  m.items.splice(0, 1, { ...a, srcOut: 2 }, { ...a, id: 'rest', srcIn: 3 });
  const e2 = viaTl(tl, e);
  const before = new Map(e.caps.flatMap((c) => c.words).map((w) => [w.i, w.s]));
  const late = e2.caps.flatMap((c) => c.words).filter((w) => words[w.i!].s >= 3);
  assert.equal(late.length, words.filter((w) => w.s >= 3).length);
  for (const w of late) assert.ok(Math.abs(w.s - (before.get(w.i)! - 1)) < 1e-9, `word ${w.i}`);
});

test('anchoredTime is null when the anchored range was cut out', () => {
  const tl = defaultTimeline(old(), proj());
  const m = mainTrack(tl);
  const a = m.items[0];
  m.items.splice(0, 1, { ...a, srcOut: 2 }, { ...a, id: 'rest', srcIn: 3 });
  assert.equal(anchoredTime(tl, { srcS: 2.2, srcE: 2.8 }), null);
  assert.deepEqual(anchoredTime(tl, { srcS: 3.5, srcE: 4 }), { start: 2.5, end: 3 });
});

test('timelineSegs sorts items and makes out times contiguous from 0', () => {
  const tl = defaultTimeline(old(), proj());
  const m = mainTrack(tl);
  m.items = [
    { id: 'b', start: 5, end: 7, srcIn: 6, srcOut: 8, props: {} },
    { id: 'a', start: 1, end: 3, srcIn: 1, srcOut: 3, props: {} },
  ];
  assert.deepEqual(timelineSegs(tl), [{ srcS: 1, srcE: 3, outS: 0, outE: 2 }, { srcS: 6, srcE: 8, outS: 2, outE: 4 }]);
});

test('capsFromTimeline: drops a hand group with no words left, and takes word times from the timeline, not the segs argument', () => {
  const e = old();
  const tl = defaultTimeline(e, proj());
  const cap = tl.tracks.find((t) => t.kind === 'caption')!;
  const r = detach(tl, cap.items[0].id, proj(), pack.group);
  const c2 = r.tl.tracks.find((t) => t.kind === 'caption')!;
  c2.items[1].props = { ...c2.items[1].props, words: [] };
  const caps = capsFromTimeline(r.tl, [])!;
  assert.equal(caps.length, e.caps.length - 1, 'empty group dropped');
  assert.ok(caps.every((c) => c.words.length));
  assert.deepEqual(caps[0].words, e.caps[0].words, 'times from timelineSegs, even with segs = []');
});

test('detach: an auto SFX event makes every event with that SfxId real and drops the id from p.sound.sfx', () => {
  const e = old();
  const p = { ...proj(), sound: { music: 'auto', sfx: ['whoosh', 'click'] } };
  const tl = defaultTimeline(e, p);
  const sfx = tl.tracks.find((t) => t.kind === 'sfx')!;
  const clicks = sfx.items.filter((i) => i.props.sfx === 'click');
  assert.ok(clicks.length >= 2, 'fixture has several clicks');
  const r = detach(tl, clicks[0].id, p, pack.group);
  const s2 = r.tl.tracks.find((t) => t.kind === 'sfx')!;
  for (const i of s2.items) assert.equal(i.props.auto, i.props.sfx !== 'click', String(i.props.sfx));
  assert.deepEqual(r.p.sound!.sfx, ['whoosh']);
});

test('detach: a userSfx item leaves p.userSfx and keeps its Blob', () => {
  const e = old();
  const blob = new Blob(['x']);
  const p = { ...proj(), userSfx: [{ id: 'u1', name: 'boom', blob, t: 1 }, { id: 'u2', name: 'hit', blob: new Blob(['y']), t: 2 }] };
  const tl = defaultTimeline(e, p);
  const u = tl.tracks.find((t) => t.kind === 'sfx')!.items.find((i) => i.props.userSfx === 'u1')!;
  const r = detach(tl, u.id, p, pack.group);
  const it = r.tl.tracks.find((t) => t.kind === 'sfx')!.items.find((i) => i.id === u.id)!;
  assert.equal(it.props.auto, false);
  assert.equal(it.props.blob, blob);
  assert.deepEqual(r.p.userSfx!.map((x: any) => x.id), ['u2']);
  assert.equal(p.userSfx.length, 2, 'input project untouched');
});

test('detach: the default (lockup) hook and a behind shot are refused; the plain hook detaches', () => {
  const e = old();
  assert.equal(shot(e, 'w0').mg.style, 'lockup');
  const eb = buildEdit(words, 10, pack, 1, { edits: { ...proj().shotEdits, w8: { layout: 'behind' } } });
  assert.ok(shot(eb, 'w8').behind, 'w8 is a behind shot');
  const pb = { ...proj(), shotEdits: { ...proj().shotEdits, w8: { layout: 'behind' } } };
  for (const [edit, p, key] of [[e, proj(), 'w0'], [eb, pb, 'w8']] as const) {
    const tl = defaultTimeline(edit, p);
    const tx = tl.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === key);
    assert.ok(tx, `${key} has a text item`);
    assert.equal(detach(tl, tx!.id, p, pack.group).refused, 'Edit this one in the Shots panel.', key);
  }
  const el = buildEdit(words, 10, pack, 1, { edits: proj().shotEdits, hook: 'lower' });
  const tl = defaultTimeline(el, proj());
  const r = detach(tl, tl.tracks.find((t) => t.kind === 'text')!.items.find((i) => i.props.shotKey === 'w0')!.id, proj(), pack.group);
  const s = shot(buildEdit(words, 10, pack, 1, { segs: timelineSegs(r.tl), edits: shotEditsOf(r.tl, el), hook: 'lower' }), 'w0');
  assert.equal(s.mg, undefined);
  assert.equal(s.behind, undefined);
});

test('R7 detach: the auto music item and built-in SFX events become gen assets', async () => {
  const { resolveTrack, soundOf } = await import('../src/lib/sound.ts');
  const e = old();
  const p = { ...proj(), sound: { music: 'auto', sfx: ['whoosh', 'click'] } };
  const tl = defaultTimeline(e, p);
  const mu = tl.tracks.find((t) => t.kind === 'music')!.items[0];
  const rm = detach(tl, mu.id, p, 'tech');
  const m2 = rm.tl.tracks.find((t) => t.kind === 'music')!.items[0];
  assert.deepEqual(m2.asset, { kind: 'gen', id: resolveTrack(soundOf(p.sound), 'tech')!.id });
  assert.equal(m2.props.music, 'auto');
  const click = tl.tracks.find((t) => t.kind === 'sfx')!.items.find((i) => i.props.sfx === 'click')!;
  const rs = detach(tl, click.id, p, pack.group);
  for (const i of rs.tl.tracks.find((t) => t.kind === 'sfx')!.items.filter((i) => i.props.sfx === 'click')) assert.deepEqual(i.asset, { kind: 'gen', id: 'click' });
});

test('detach: auto music with p.group "auto" picks the track for the pack group the caller passes', async () => {
  const { resolveTrack, soundOf } = await import('../src/lib/sound.ts');
  const e = old();
  const p = { ...proj(), group: 'auto' };
  const tl = defaultTimeline(e, p);
  const mu = tl.tracks.find((t) => t.kind === 'music')!.items[0];
  for (const g of ['tech', 'cinema']) {
    const it = detach(tl, mu.id, p, g).tl.tracks.find((t) => t.kind === 'music')!.items[0];
    assert.equal(it.asset!.id, resolveTrack(soundOf(p.sound), g)!.id, g);
  }
});

test('M4 capsFromTimeline derives the Main Video segs once for all hand caption items', () => {
  const e = old();
  const tl0 = defaultTimeline(e, proj());
  const { tl } = detach(tl0, tl0.tracks.find((t) => t.kind === 'caption')!.items[0].id, proj(), pack.group);
  const main = mainTrack(tl);
  const items = main.items;
  let reads = 0;
  Object.defineProperty(main, 'items', { get: () => { reads++; return items; } });
  const caps = capsFromTimeline(tl)!;
  assert.ok(caps.length >= 2 && tl.tracks.find((t) => t.kind === 'caption')!.items.every((i) => i.anchor));
  assert.equal(reads, 1);
});

test('R29 capsFromTimeline: exactEnd hand captions keep their own end, others get the 0.5 s hold', () => {
  const tl0 = defaultTimeline(old(), proj());
  const { tl } = detach(tl0, tl0.tracks.find((t) => t.kind === 'caption')!.items[0].id, proj(), pack.group);
  const cap = tl.tracks.find((t) => t.kind === 'caption')!;
  const s0 = timelineSegs(tl)[0];
  const mk = (id: string, a: number, b: number, extra: object) => ({ id, start: a, end: b, props: { hand: true, words: [{ w: 'hi', s: s0.srcS + a, e: s0.srcS + b }], ...extra } });
  const run = (extra: object) => {
    cap.items = [mk('a', 0.2, 0.6, extra), mk('b', 2, 2.4, extra)];
    return capsFromTimeline(tl)!;
  };
  const held = run({});
  assert.ok(Math.abs(held[0].outE - 1.1) < 1e-6 && Math.abs(held[1].outE - 2.9) < 1e-6, 'hold kept without the flag');
  const exact = run({ exactEnd: true });
  assert.ok(Math.abs(exact[0].outE - 0.6) < 1e-6 && Math.abs(exact[1].outE - 2.4) < 1e-6, 'own end with exactEnd');
});

const autoOf = (tl: any) => Object.fromEntries(tl.tracks.filter((t: any) => t.kind !== 'video').map((t: any) => [t.kind, t.items.filter((i: any) => i.props.auto === true)]));

test('R13 syncAuto: after a pack change the auto items equal defaultTimeline for the new edit; hand items, Main Video and flags survive; ids stable', () => {
  const other = PACKS.find((x) => x.group !== pack.group)!;
  const p = { ...proj(), sound: { music: 'auto', sfx: ['whoosh', 'click'] } };
  const tl = defaultTimeline(old(), p);
  const text = tl.tracks.find((t) => t.kind === 'text')!;
  const hand = { id: 'mine', start: 1, end: 2, props: { text: 'hi' } };
  text.items.push(hand);
  Object.assign(text, { name: 'Titles', muted: true, locked: true }); // hidden is R15's (kept items), see undo.test.ts
  Object.assign(tl.tracks.find((t) => t.kind === 'music')!, { muted: true, hidden: true });
  const eB = buildEdit(words, 10, other, 1, { edits: shotEdits });
  const s1 = syncAuto(tl, eB, p);
  assert.deepEqual(autoOf(s1), autoOf(defaultTimeline(eB, p)));
  assert.notDeepEqual(autoOf(s1).text.map((i: any) => i.props.mg), autoOf(tl).text.map((i: any) => i.props.mg), 'the pack change shows');
  assert.ok(s1.tracks.find((t) => t.kind === 'text')!.items.includes(hand), 'hand item kept');
  assert.deepEqual(s1.tracks.map(({ items, ...f }) => f), tl.tracks.map(({ items, ...f }) => f), 'track ids, names and flags kept');
  assert.equal(mainTrack(s1), mainTrack(tl), 'Main Video untouched');
  assert.equal(s1.shotEdits, tl.shotEdits);
  const s2 = syncAuto(s1, eB, p);
  assert.deepEqual(s2, s1, 'ids stable across syncs');
  assert.ok(autoOf(s1).text.every((i: any) => i.id === `auto:text:${i.props.shotKey}`));
  assert.equal(autoOf(s1).music.length ? autoOf(s1).music[0].id : 'auto:music', 'auto:music');
});

test('R13 syncAuto: no auto captions next to hand ones; a re-added auto item never reuses a detached id', () => {
  const e = old();
  const p = proj();
  const tl = defaultTimeline(e, p);
  const rc = detach(tl, tl.tracks.find((t) => t.kind === 'caption')!.items[0].id, p, pack.group);
  const sc = syncAuto(rc.tl, e, p);
  assert.ok(sc.tracks.find((t) => t.kind === 'caption')!.items.every((i) => i.props.hand === true));
  const br = tl.tracks.find((t) => t.kind === 'broll')!.items[0];
  assert.equal(br.id, 'auto:broll:w12');
  const rb = detach(tl, br.id, p, pack.group);
  rb.tl.shotEdits.w12 = { ...rb.tl.shotEdits.w12, broll: { id: 'b1', mode: 'full' } }; // put back in the Shots panel
  const sb = syncAuto(rb.tl, viaTl(rb.tl, e), p);
  const ids = sb.tracks.flatMap((t) => t.items.map((i) => i.id));
  assert.equal(new Set(ids).size, ids.length, 'ids unique');
  assert.equal(sb.tracks.find((t) => t.kind === 'broll')!.items.length, 2);
});

test('R19 syncAuto: three detach cycles give unique ids; the newest auto music and B-roll still detach', () => {
  const e = old();
  let p = proj();
  let tl = defaultTimeline(e, p);
  const autoIn = (x: any, k: string) => x.tracks.find((t: any) => t.kind === k).items.find((i: any) => i.props.auto === true);
  for (let n = 1; n <= 3; n++) {
    const m = detach(tl, autoIn(tl, 'music').id, p, pack.group);
    assert.equal(m.p.sound!.music, 'off', `cycle ${n}: the newest auto music detaches`);
    const b = detach(m.tl, autoIn(m.tl, 'broll').id, m.p, pack.group);
    assert.equal(b.tl.shotEdits.w12.broll, null, `cycle ${n}: the newest auto B-roll detaches`);
    p = { ...b.p, sound: { ...b.p.sound, music: 'auto' } }; // music back on
    b.tl.shotEdits.w12 = { ...b.tl.shotEdits.w12, broll: { id: 'b1', mode: 'full' } }; // re-picked in the Shots panel
    tl = syncAuto(b.tl, viaTl(b.tl, e), p);
    const ids = tl.tracks.flatMap((t) => t.items.map((i) => i.id));
    assert.equal(new Set(ids).size, ids.length, `cycle ${n}: ids unique`);
  }
  assert.deepEqual(tl.tracks.find((t) => t.kind === 'music')!.items.map((i) => i.id), ['auto:music', 'auto:music~auto', 'auto:music~auto2', 'auto:music~auto3']);
  assert.equal(detach(tl, autoIn(tl, 'music').id, p, pack.group).p.sound!.music, 'off', 'the newest auto music is detachable');
});

test('liveTrack: items go on the first caption/music/... track that is not hidden, muted or locked; none = a new track after the last of that kind', async () => {
  const { liveTrack } = await import('../src/lib/tracks.ts');
  const tr = (id: string, kind: any, f = {}) => ({ id, kind, name: id, items: [] as any[], muted: false, hidden: false, locked: false, ...f });
  const it = { id: 'n', start: 0, end: 1, props: {} };
  const base = { version: 1 as const, shotEdits: {}, tracks: [tr('v', 'video'), tr('m1', 'music', { hidden: true }), tr('m2', 'music', { muted: true }), tr('m3', 'music', { locked: true }), tr('m4', 'music'), tr('s', 'sfx')] };
  const a = liveTrack(base, 'music', [it]);
  assert.deepEqual(a.tracks.map((t) => t.items.length), [0, 0, 0, 0, 1, 0], 'm4: the first live one');
  const b = liveTrack({ ...base, tracks: base.tracks.filter((t) => t.id !== 'm4') }, 'music', [it]);
  assert.deepEqual(b.tracks.map((t) => t.kind), ['video', 'music', 'music', 'music', 'music', 'sfx'], 'new track right after the last music track');
  assert.equal(b.tracks[4].name, 'Music');
  assert.deepEqual(b.tracks[4].items, [it]);
  assert.equal(liveTrack(base, 'caption', [it]).tracks.at(-1)!.name, 'Captions', 'no track of the kind: appended');
  assert.equal(base.tracks[4].items.length, 0, 'input untouched');
});
