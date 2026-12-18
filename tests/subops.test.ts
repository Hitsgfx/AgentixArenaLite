import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdit, outToSrc } from '../src/lib/style.ts';
import { PACKS } from '../src/lib/packs.ts';
import { defaultTimeline, capsFromTimeline, syncAuto } from '../src/lib/tracks.ts';
import { addCaptionAt, importCues, splitCaption, mergeCaptions, setCaption, parseSubs, buildVtt } from '../src/lib/subs.ts';
import { withTimeline, renderEdit } from '../src/lib/undo.ts';

// 10 s source, a word every 0.5 s, one 1 s pause (6.0–7.0) that cutPauses removes: after it, source = output + 0.86 s.
const T = 'Most people waste money. Save ten percent monthly. Then invest it wisely. Growth takes patience. Follow for more.'.split(' ');
const ts: number[] = [];
for (let t = 0; t < 10; t += 0.5) if (t < 6 || t >= 7) ts.push(t);
const words = T.map((w, i) => ({ w, s: ts[i], e: ts[i] + 0.4 }));
const pack = PACKS[0];
const proj = () => ({ srcDur: 10, words, shotEdits: {}, brolls: [], userSfx: [], sound: { music: 'auto' } }) as any;
const edit = () => buildEdit(words, 10, pack, 1, {});
const tl0 = () => defaultTimeline(edit(), proj());
const caps = (tl: any) => tl.tracks.filter((t: any) => t.kind === 'caption');
const textOf = (it: any) => it.props.words.map((w: any) => w.w.trim()).join(' ');
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

test('the fixture cut makes output and source time differ after 6 s', () => {
  const e = edit();
  assert.ok(e.segs.length >= 2);
  assert.ok(outToSrc(e.segs, 6.5) - 6.5 > 0.5);
});

test('addCaptionAt anchors to the source time under t, 1.5 s long, and turns auto captions hand-made', () => {
  const e = edit();
  const tl = addCaptionAt(tl0(), 6.5, 'Hello new line', e.segs);
  const it = caps(tl)[0].items.find((i: any) => textOf(i) === 'Hello new line');
  assert.ok(it);
  assert.ok(near(it.anchor.srcS, outToSrc(e.segs, 6.5)) && !near(it.anchor.srcS, 6.5));
  assert.ok(near(it.start, 6.5) && near(it.end, 8));
  assert.ok(caps(tl)[0].items.every((i: any) => i.props.hand === true && i.props.auto !== true), 'whole track hand-made');
  const c = capsFromTimeline(tl)!;
  const g = c.find((x) => x.words.map((w) => w.w).join(' ') === 'Hello new line')!;
  assert.ok(near(g.outS, 6.5) && near(g.words[0].s, 6.5));
  assert.equal(c.length, e.caps.length + 1, 'auto captions kept, not lost');
  // syncAuto leaves them alone (no duplicate auto captions come back)
  assert.equal(capsFromTimeline(syncAuto(tl, e, proj()))!.length, c.length);
});

test('importCues: new "Imported captions" track; on-screen captions are exactly the cues (starts and words)', () => {
  const e = edit();
  const cues = [{ start: 1, end: 2, text: 'First cue' }, { start: 6.5, end: 8, text: 'After the cut here' }];
  const tl = importCues(tl0(), cues, e.segs);
  const tr = tl.tracks.find((t) => t.name === 'Imported captions')!;
  assert.equal(tr.kind, 'caption');
  assert.equal(tr.items.length, 2);
  assert.ok(near(tr.items[1].anchor!.srcS, outToSrc(e.segs, 6.5)), 'cue times are output times, anchored in source time');
  assert.ok(tr.items.every((i) => i.props.hand === true));
  // The transcript track is made hand-made (so it never vanishes) and hidden (so it doesn't double the imported lines).
  const orig = caps(tl)[0];
  assert.ok(orig.hidden && orig.items.every((i: any) => i.props.hand === true));
  const c = capsFromTimeline(tl)!;
  assert.deepEqual(c.map((g) => g.words.map((w) => w.w).join(' ')), ['First cue', 'After the cut here']);
  c.forEach((g, i) => assert.ok(near(g.outS, cues[i].start) && near(g.words[0].s, cues[i].start), `cue ${i} start`));
});

test('importCues drops cues past the end and clips the last to the video length', () => {
  const e = edit();
  const tl = importCues(tl0(), [{ start: 8, end: 30, text: 'Long' }, { start: 40, end: 41, text: 'Gone' }], e.segs);
  const tr = tl.tracks.find((t) => t.name === 'Imported captions')!;
  assert.equal(tr.items.length, 1);
  assert.ok(near(tr.items[0].end, e.duration));
});

test('splitCaption splits the words at atWord; bad indexes change nothing', () => {
  const e = edit();
  const tl = addCaptionAt(tl0(), 6.5, 'one two three four', e.segs);
  const id = caps(tl)[0].items.find((i: any) => textOf(i) === 'one two three four').id;
  const s = splitCaption(tl, id, 2);
  const items = caps(s)[0].items;
  const a = items.find((i: any) => i.id === id), b = items.find((i: any) => textOf(i) === 'three four');
  assert.equal(textOf(a), 'one two');
  assert.ok(b && b.id !== id);
  assert.ok(near(a.anchor.srcE, a.props.words[1].e) && near(b.anchor.srcS, b.props.words[0].s));
  assert.equal(splitCaption(tl, id, 0), tl);
  assert.equal(splitCaption(tl, id, 4), tl);
});

test('mergeCaptions joins the text with one space and keeps one item', () => {
  const e = edit();
  let tl = addCaptionAt(tl0(), 6.5, 'Hello there', e.segs);
  tl = importCues(tl, [{ start: 8, end: 8.5, text: ' General  Kenobi ' }], e.segs);
  const a = caps(tl)[0].items.find((i: any) => textOf(i) === 'Hello there');
  const b = tl.tracks.find((t) => t.name === 'Imported captions')!.items[0];
  const m = mergeCaptions(tl, b.id, a.id); // order doesn't matter: earlier one first
  const all = caps(m).flatMap((t: any) => t.items);
  const it = all.find((i: any) => i.id === a.id || i.id === b.id);
  assert.equal(textOf(it), 'Hello there General Kenobi');
  assert.equal(all.filter((i: any) => i.id === a.id || i.id === b.id).length, 1);
  assert.ok(near(it.anchor.srcS, a.anchor.srcS) && near(it.anchor.srcE, b.anchor!.srcE));
});

test('setCaption: same word count keeps word times; new times respread the words', () => {
  const e = edit();
  const tl = tl0();
  const it = caps(tl)[0].items[0];
  const r = setCaption(tl, it.id, { text: it.props.words.map((w: any) => w.w.toUpperCase()).join(' ') }, e.segs);
  const r0 = caps(r)[0].items.find((i: any) => i.id === it.id);
  assert.deepEqual(r0.props.words.map((w: any) => w.s), it.props.words.map((w: any) => w.s));
  assert.equal(r0.props.hand, true);
  const t = setCaption(tl, it.id, { text: 'Two words', start: 6.5, end: 7.5 }, e.segs);
  const t0 = caps(t)[0].items.find((i: any) => i.id === it.id);
  assert.ok(near(t0.anchor.srcS, outToSrc(e.segs, 6.5)) && near(t0.props.words[1].s, outToSrc(e.segs, 7)));
  assert.equal(setCaption(tl, it.id, { start: 2, end: 2 }, e.segs), tl, 'too short: refused');
});

// ---------- fix round 1: R30 no-op commits nothing, R29 exact ends ----------

const oldProject = () => ({ ...proj(), seed: 1, cutout: true }) as any; // no timeline field
const ms = (a: number, b: number) => Math.abs(a - b) < 0.001;

test('R30: a refused setCaption and an all-out-of-range import commit nothing on an old project', () => {
  const p = oldProject(), e = renderEdit(p, pack);
  const capId = defaultTimeline(e, p).tracks.find((t) => t.kind === 'caption')!.items[0].id;
  for (const f of [
    (tl: any) => setCaption(tl, capId, { start: 3, end: 2 }, e.segs), // End before Start
    (tl: any) => setCaption(tl, capId, { text: '   ' }, e.segs), // text cleared
    (tl: any) => importCues(tl, [{ start: 40, end: 41, text: 'Too late' }], e.segs), // every cue past the end
  ]) {
    const r = withTimeline(p, e, f);
    assert.equal(r, p, 'same project reference');
    assert.equal(r.timeline, undefined, 'no timeline written');
  }
});

test('R29: import an SRT with gaps, export VTT of the render edit: same starts and ends (within 1 ms)', () => {
  const p = oldProject(), e = renderEdit(p, pack);
  const srt = '1\n00:00:01,000 --> 00:00:02,000\nFirst line\n\n2\n00:00:03,250 --> 00:00:04,000\nSecond one\n\n3\n00:00:06,500 --> 00:00:07,400\nAfter the cut\n\n4\n00:00:08,000 --> 00:00:08,600\nLast\n';
  const cues = parseSubs(srt);
  const p2 = withTimeline(p, e, (tl) => importCues(tl, cues, e.segs));
  const back = parseSubs(buildVtt(renderEdit(p2, pack)));
  assert.equal(back.length, cues.length);
  back.forEach((c, i) => {
    assert.ok(ms(c.start, cues[i].start) && ms(c.end, cues[i].end), `cue ${i}: ${c.start}–${c.end} vs ${cues[i].start}–${cues[i].end}`);
    assert.equal(c.text, cues[i].text);
  });
});

test('R29: typed start/end in setCaption keep their own end; a text-only edit keeps the flag as it was', () => {
  const e = edit();
  const tl = tl0();
  const id = caps(tl)[0].items[0].id;
  const t = setCaption(tl, id, { start: 1, end: 1.6 }, e.segs);
  assert.equal(caps(t)[0].items.find((i: any) => i.id === id).props.exactEnd, true);
  const u = setCaption(tl, id, { text: 'just text here now' }, e.segs);
  assert.equal(caps(u)[0].items.find((i: any) => i.id === id).props.exactEnd, undefined);
});
