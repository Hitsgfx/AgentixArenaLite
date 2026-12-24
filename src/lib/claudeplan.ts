// Claude edit: what Claude is given and what its answer becomes. It names phrases and words by number, never times, so nothing it plans can be
// mistimed. Pure (no DOM, no network), so Node tests run it. The request itself is in claudeserver.ts, the loop in claudeedit.ts.
import type { ClaudeOut, ClaudeScene } from './claudeschema.ts';
import type { Cue, Graphic, Plan, Scene } from './director.ts';
import type { LibRow } from './libindex.ts';
import type { Seg, Word } from './style.ts';
import { toOut } from './director.ts';
import { FILL } from './keyword.ts';
import { breaks, charts, drawnIcon, early, finish, NUMW, titled, tokensOf, type Tok } from './smart.ts';
import { PACE, type Pace } from './recipes.ts';

/** The script as Claude reads it. phrases[i] = the number of the first word of phrase i. */
export interface Script { T: Tok[]; phrases: number[]; text: string; end: number; clock: (t: number) => number }
export function scriptOf(words: Word[], srcDur: number, segs?: Seg[]): Script {
  const T = tokensOf(words, segs), clock = (t: number) => (segs?.length ? toOut(segs, t) : t), phrases: number[] = [];
  T.forEach((x, k) => { const n = k - (phrases.at(-1) ?? 0); if (!k || breaks(T, k, clock) || (n >= 12 && /^(and|but|so|because|then|which|who|where|when)$/.test(x.low))) phrases.push(k); });
  const text = phrases.map((a, i) => `P${i} ${clock(T[a].s).toFixed(1)} | ${T.slice(a, phrases[i + 1]).map((x, k) => `${a + k}:${x.t}${x.p}`).join(' ')}`).join('\n');
  return { T, phrases, text, end: +srcDur.toFixed(2), clock };
}

const figures = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => +x.replace(/,/g, ''));
/**
 * Claude's answer as a plan the app can draw. problems: what is wrong, in words Claude can act on; a plan with problems is still drawn where it can be.
 * null = nothing usable.
 */
export function planOf(out: ClaudeOut, s: Script, o: { clips?: Record<string, LibRow>; effects?: boolean; pace?: Pace } = {}): { plan: Plan | null; problems: string[] } {
  const { T, phrases, end, clock } = s, problems: string[] = [], pace = o.pace ?? PACE, said = new Set(T.flatMap((x) => [...figures(x.t), ...(NUMW[x.low] ? [NUMW[x.low]] : /^(one|first)$/.test(x.low) ? [1] : [])]));
  if (!T.length || !out?.scenes?.length) return { plan: null, problems: ['There are no scenes.'] };
  const list: { c: ClaudeScene; n: number; a: number }[] = [];
  out.scenes.forEach((c, n) => {
    const p = n === 0 ? 0 : c.phrase, before = list.at(-1);
    if (n === 0 && c.phrase !== 0) problems.push('Scene 1 must start at phrase 0.');
    if (!(p in phrases) || (before && phrases[p] <= before.a)) { problems.push(`Scene ${n + 1} starts at phrase ${c.phrase}: it must be a phrase after the scene before it, and no higher than ${phrases.length - 1}.`); return; }
    list.push({ c, n, a: phrases[p] });
  });
  if (!list.length) return { plan: null, problems };
  const cut: Scene[] = [], used: Record<string, LibRow> = {}, keys: { i: number; at: number }[] = []; let z = 0, lastClip = -99, clipTime = 0, alone = 0;
  const zoom = () => (o.effects === false ? 1 : [1.08, 1.22, 1.14, 1.3][z++ % 4]);
  list.forEach(({ c, n, a }, k) => {
    const b = list[k + 1]?.a ?? T.length, ws = T.slice(a, b), start = k ? +(T[a].s - 0.08).toFixed(2) : 0, stop = list[k + 1] ? +(T[b].s - 0.08).toFixed(2) : end, len = clock(stop) - clock(start), edge = !k || k === list.length - 1, no = `Scene ${n + 1}`;
    const bad = (m: string) => problems.push(`${no} (phrase ${c.phrase}): ${m}`), inside = (w: number) => T[Math.min(b - 1, Math.max(a, w))].s, him = (words: boolean): Partial<Scene> => ({ on: 'face', zoom: k ? zoom() : 1, ...(words && titled(ws)) });
    if (len < (edge ? 2.4 : 2) * 0.8) bad(`it lasts only ${len.toFixed(1)} seconds. Join it with a neighbour.`);
    const g = c.graphic, items: Cue[] = (g?.items ?? []).filter((x) => x.text.trim()).map((x) => ({ text: x.text.trim(), at: inside(x.word), ...(x.icon && { icon: drawnIcon(x.icon) }) })), text = g?.text.trim() ?? '';
    const first = items[0] && { ...items[0], at: +(start + 0.1).toFixed(2) }; // the first of a pair is there from the start: no empty frame
    let gr: Graphic | null = null;
    if (c.show === 'graphic') {
      const wrong = [text, ...items.map((x) => x.text), ...(g.kind === 'count' || (g.kind === 'trend' && g.value) ? [`${g.value}`] : [])].flatMap(figures).filter((f) => !said.has(f));
      if (wrong.length) bad(`it shows ${wrong.join(', ')}, which he does not say.`);
      else if ([text, ...items.map((x) => x.text)].some((x) => x.split(/\s+/).length > 9)) bad('a label is too long. Five words at most.');
      else switch (g.kind) {
        case 'count': gr = { kind: 'count', value: g.value, ...(g.pre && { pre: g.pre }), ...(g.post && { post: g.post }), label: text, at: inside(g.word), to: +(inside(g.word) + 0.7).toFixed(2) }; break;
        case 'tiles': case 'steps': if (items.length > 1 && items.length <= 6) gr = { kind: g.kind, items, head: text }; else bad(`${g.kind} needs 2 to 6 items.`); break;
        case 'checks': if (items.length && items.length <= 4) gr = { kind: 'checks', items, ...(text && { head: text }) }; else bad('checks needs 1 to 4 items.'); break;
        case 'flow': if (items.length === 2) gr = { kind: 'flow', a: first, b: items[1] }; else bad('flow needs exactly two items.'); break;
        case 'versus': if (items.length === 2 && !g.strike) gr = { kind: 'versus', a: first, b: items[1] }; else if (items.length) gr = { kind: 'versus', a: first, strike: +Math.min(stop - 0.5, items[0].at + 0.6).toFixed(2) }; else bad('versus needs one or two items.'); break;
        case 'trend': if (text && g.value) gr = { kind: 'count', value: g.value, ...(g.pre && { pre: g.pre }), ...(g.post && { post: g.post }), label: text, at: inside(g.word), to: +(inside(g.word) + 0.7).toFixed(2), way: g.up ? 'up' : 'down' }; else if (text) gr = { kind: 'trend', up: g.up, text, at: inside(g.word) }; else bad('trend needs a text.'); break;
        case 'notify': if (text) gr = { kind: 'notify', icon: drawnIcon(g.icon || 'bell'), text, at: inside(g.word) }; else bad('notify needs a text.'); break;
        case 'chat': { // his own words, never Claude's: from the first quoted word to the end of the scene
          const q = Math.min(b - 1, Math.max(a, g.word)), said = T.slice(q, b);
          if (said.length < 2 || said.length > 14) bad('chat needs 2 to 14 quoted words, from `word` to the end of the scene.');
          else gr = { kind: 'chat', words: said.map((x, i) => ({ text: x.t + (i < said.length - 1 || /[?!]/.test(x.p) ? x.p.replace(/[.;:]/, '') : ''), at: x.s })), ...(T.slice(Math.max(0, q - 4), q).some((x) => x.low === 'i') && { me: true as const }) };
          break;
        }
        case 'mock': if (g.what && text) gr = { kind: 'mock', what: g.what, text, at: start }; else bad('mock needs what and text.'); break;
        case 'idea': if (text) gr = { kind: 'idea', icon: drawnIcon(g.icon || 'star'), text, at: start }; else bad('idea needs a text.'); break;
        default: bad('graphic.kind is missing.');
      }
    }
    if (edge && (c.show === 'graphic' || c.show === 'clip') && list.length > 1) { bad(`the ${k ? 'last' : 'first'} scene must be words or speaker.`); gr = null; }
    let clip: LibRow | undefined;
    if (c.show === 'clip' && !(edge && list.length > 1)) {
      clip = o.clips?.[c.clip];
      if (!clip) bad(`there is no clip "${c.clip}".`); else if (used[clip.name]) { bad('that clip is used already.'); clip = undefined; }
      else if (clock(start) - lastClip < 8) { bad('clips must be at least 8 seconds apart.'); clip = undefined; } else if (clipTime + len > clock(end) / 5) { bad('clips may fill a fifth of the video at most.'); clip = undefined; }
    }
    if (!(gr?.kind === 'count' && cut.at(-1)?.graphic?.kind === 'count')) alone = gr || clip ? alone + 1 : 0; // a series of figures counts as one
    if (alone > pace.pages + 1) bad('that is too many graphics or clips in a row. Show him.');
    if (gr && gr.kind === 'versus' && text) bad('versus has no heading. Put it in the items.');
    if (gr && cut.at(-1)?.graphic?.kind === gr.kind && gr.kind !== 'count') bad(`the scene before it is ${gr.kind} too. Vary it.`);
    if (clip) { used[clip.name] = clip; lastClip = clock(start); clipTime += len; }
    const scene = { start, ...(gr ? { on: 'page', graphic: gr } : clip ? { on: 'clip', clip: clip.name } : him(c.show !== 'speaker')) } as Scene;
    if (c.tone !== 'none' && scene.on === 'face' && k && k < list.length - 1 && ws.length > 1) Object.assign(scene, { on: 'page', title: undefined, graphic: { kind: 'text', words: ws.slice(0, 11).map((x) => ({ text: x.t + (x.p === '?' ? '?' : ''), at: x.s })), tone: c.tone } });
    if (c.key >= a && c.key < b && !FILL.has(T[c.key].low)) keys.push({ i: cut.length, at: T[c.key].s });
    cut.push(gr && gr.kind !== 'count' ? early(scene, { start } as Scene) : scene); // a figure waits for its word: showing it early gives it away
  });
  const graphics = cut.filter((x) => x.on !== 'face' && x.graphic?.kind !== 'text').length; if (cut.length > 4 && graphics > cut.length * 0.6) problems.push(`${graphics} of ${cut.length} scenes are graphics or clips. He must lead in more of them.`);
  if (cut.length > 5 && !graphics) problems.push('There is no graphic at all. Give the strongest lines one.');
  charts(cut); // figures one after the other become one chart that grows
  const done = finish(cut, T, end, o.effects);
  for (const k of keys) { const w = done.scenes[k.i].said?.find((x) => Math.abs(x.at - k.at) < 0.06); if (w) w.key = true; }
  return { plan: { name: 'Claude edit', by: 'claude', pages: pace.pages, clips: used, ...done }, problems };
}
