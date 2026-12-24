// Final check before export: likely mistakes in a finished edit. Pure (no DOM), so Node tests run it; storyboard.ts draws and measures.
// It only marks what it gets right on real videos: a mark that is usually wrong teaches people to ignore all of them.
import { shownIn, texts } from './director.ts';
import { hideCuts } from './rules.ts';
import { PACE, RECIPES } from './recipes.ts';
import { replaceWords } from './wordcheck.ts';
import type { Edit, Seg, Shot, Word } from './style.ts';

/** Where a piece of text (or a face) is, in canvas pixels. */
export interface Box { s: string; x0: number; y0: number; x1: number; y1: number }
/** What the edit draws at one moment: the caption, and every other text. */
export interface Moment { t: number; caps: Box[]; other: Box[] }
export type MarkKind = 'number' | 'title' | 'edge' | 'over' | 'face' | 'blank' | 'cut' | 'clip' | 'slow' | 'jump' | 'lost';
export interface Mark { kind: MarkKind; shot: number; t: number; text: string }

const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const quote = (s: string) => `"${s.trim().length > 40 ? `${s.trim().slice(0, 38)}…` : s.trim()}"`;
export const shotOf = (edit: Edit, t: number) => { const i = edit.shots.findIndex((s) => t >= s.outS && t < s.outE); return i < 0 ? edit.shots.length - 1 : i; };
/** "Fine" is remembered per mark; text that changes brings the mark back. */
export const markKey = (m: Mark, edit: Edit) => `${m.kind}:${edit.shots[m.shot]?.key}:${m.text}`;

/** Text past the frame, and captions on top of another text. It must last two moments in a row, away from the shot's own start and end: things fly in and out there. */
export function layoutMarks(ms: Moment[], edit: Edit, W: number, H: number): Mark[] {
  const out: Mark[] = [], had = new Set<string>();
  let before = new Set<string>();
  for (const m of ms) {
    const now = new Set<string>(), shot = shotOf(edit, m.t), s = edit.shots[shot];
    if (m.t < s.outS + 0.2 || m.t > s.outE - 0.45) { before = now; continue; }
    const see = (kind: MarkKind, id: string, text: string) => {
      const k = `${kind}:${shot}:${id}`; now.add(k);
      if (before.has(k) && !had.has(`${kind}:${shot}`)) { had.add(`${kind}:${shot}`); out.push({ kind, shot, t: m.t, text }); }
    };
    for (const b of [...m.caps, ...m.other]) if (area(b) > 0 && (b.x0 < -0.004 * W || b.x1 > 1.004 * W || b.y0 < -0.004 * H || b.y1 > 1.004 * H)) see('edge', b.s, `${quote(b.s)} runs off the edge`);
    for (const c of m.caps) for (const b of m.other) if (shared(c, b) > 0.12 * Math.min(area(c), area(b))) see('over', b.s, `The caption covers ${quote(b.s)}`);
    before = now;
  }
  return out;
}

/** Text over the speaker's face, on one real frame. */
export function faceMark(face: Box | null, boxes: Box[], shot: number, t: number): Mark | null {
  const on = face && area(face) > 0 && boxes.find((b) => shared(face, b) > 0.08 * area(face));
  return on ? { kind: 'face', shot, t, text: `${quote(on.s)} covers the face` } : null;
}

/** Words that leave a line hanging. Kept short on purpose: "you", "it", "what" and "never" end good titles. */
const HANGS = new Set('a an the and or but of to in on at for with from by as than because if my your our their his its is are was were be been has have had will would could should may might must does did into about'.split(' '));
const bare = (w: string) => w.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']/gu, '');

/** The full lines a shot shows, as someone reads them. */
export function titlesOf(s: Shot): string[] {
  const g = s.scene?.graphic, m = s.scene ? undefined : s.mg, out: string[] = [];
  if (s.scene?.title) out.push(s.scene.title.lines.map((l) => l.text).join(' '));
  if (g?.kind === 'text') out.push(g.words.map((w) => w.text).join(' '));
  else if (s.scene) out.push(...texts({ ...s.scene, title: undefined }).map((x) => x.text));
  if (m) switch (m.kind) {
    case 'hook': out.push(m.text); break;
    case 'word': out.push(m.order === 'big-small' ? `${m.big} ${m.small}` : `${m.small} ${m.big}`); break;
    case 'stat': out.push(`${m.value} ${m.label}`); break;
    case 'list': out.push(m.title, ...m.items); break;
    default: out.push(m.text);
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** An edit from before the core rules: its pause cuts show as jumps. One mark for the whole video. */
export function jumpMarks(edit: Edit): Mark[] {
  const at = edit.hide ? [] : hideCuts(edit).slice(1); if (!at.length) return [];
  return [{ kind: 'jump', shot: shotOf(edit, at[0].t), t: at[0].t, text: `${at.length === 1 ? 'A pause cut shows' : `${at.length} pause cuts show`} as a jump. Re-run AI edit hides ${at.length === 1 ? 'it' : 'them'}` }];
}
/** Smart AI edit: a picture where nothing new comes in for too long. The speaker alone is not a still picture. */
export function paceMarks(edit: Edit): Mark[] {
  return edit.shots.flatMap((s, shot) => {
    if (!s.scene?.graphic || s.scene.on === 'clip') return [];
    const still = s.outE - Math.max(s.outS, ...texts(s.scene).map((x) => x.at)), most = (s.skin ? RECIPES[s.skin] : PACE).longest + 0.5;
    return still > most ? [{ kind: 'slow' as const, shot, t: s.outE - 0.2, text: `Nothing new for ${still.toFixed(1)} seconds` }] : [];
  });
}

/** Words he says that are nowhere on screen, neither in the graphic nor in a caption that shows. */
export function lostWords(edit: Edit): { w: Word; shot: number }[] {
  const parts = (x: string) => x.split(/[\s\-–/]+/).map(bare).filter(Boolean);
  return edit.words.flatMap((w) => {
    const mid = (w.s + w.e) / 2, shot = shotOf(edit, mid), want = parts(w.w); if (!want.length || edit.caps.some((c) => !c.shown && c.words.some((x) => Math.abs(x.s - w.s) < 0.02))) return [];
    const seen = new Set([shot - 1, shot, shot + 1].flatMap((i) => (edit.shots[i] ? shownIn(edit.shots[i]).flatMap((x) => parts(x.text)) : [])));
    return want.every((x) => seen.has(x)) ? [] : [{ w, shot }];
  });
}
export const lostMarks = (edit: Edit): Mark[] => lostWords(edit).map(({ w, shot }) => ({ kind: 'lost' as const, shot, t: (w.s + w.e) / 2, text: `${quote(w.w.trim())} is said but not on screen` }));

/** Titles that stop in the middle of a phrase, and numbers that are not the number said. */
export function wordMarks(edit: Edit): Mark[] {
  const out: Mark[] = [];
  edit.shots.forEach((s, shot) => {
    const near = edit.words.filter((w) => w.s >= s.outS - 1 && w.s < s.outE + 1);
    if (!(s.skin && s.scene?.graphic?.kind === 'text')) for (const line of titlesOf(s)) { // a recipe's words run on into the next shot, as he speaks
      const ws = line.split(/\s+/), end = bare(ws.at(-1)!);
      if (ws.length < 3 || !HANGS.has(end) || /[.?!]$/.test(line) || near.some((w) => bare(w.w) === end && /[.?!]["”’]?$/.test(w.w.trim()))) continue; // he really ends the sentence there
      out.push({ kind: 'title', shot, t: s.outE - 0.15, text: `The title stops mid-phrase: ${quote(ws.slice(-4).join(' '))}` });
    }
    const g = s.scene?.graphic;
    if (g?.kind !== 'count') return;
    // The caption AI hears "100" ",000", and a plan from before 0.28 shows 100. The graphic may come up a second before the word, so every number of the shot is tried.
    const cut = edit.words.filter((w) => w.s >= s.outS - 0.3 && w.s < s.outE).map((w) => ({ w: w.w.trim().replace(/[.,?!]+$/, '') })).find((x) => new RegExp(`^[^\\d]?${g.value},\\d{3}`).test(x.w));
    if (cut) out.push({ kind: 'number', shot, t: s.outE - 0.15, text: `Shows ${g.value.toLocaleString('en')}, but ${cut.w} is said` });
  });
  return out;
}

/** Cuts made while someone is still speaking, judged by the sound: the caption AI's word times are too loose for this. */
export function cutMarks(mono: Float32Array, sr: number, segs: Seg[], edit: Edit): Mark[] {
  const db = (a: number, b: number) => { let e = 0, n = 0; for (let i = Math.max(0, Math.round(a * sr)); i < b * sr && i < mono.length; i++) { e += mono[i] ** 2; n++; } return 10 * Math.log10(e / Math.max(1, n) + 1e-10); };
  const level: number[] = []; for (let t = 0; t < mono.length / sr; t += 0.05) level.push(db(t, t + 0.05));
  const voice = level.sort((a, b) => a - b)[Math.floor(level.length * 0.85)] ?? -100, out: Mark[] = [];
  if (voice < -60) return out; // no voice to cut into
  for (let i = 0; i + 1 < segs.length; i++) {
    const a = segs[i], b = segs[i + 1]; if (Math.abs(a.srcE - b.srcS) < 0.02) continue; // split, nothing taken out
    if (Math.max(db(a.srcE - 0.03, a.srcE), db(b.srcS, b.srcS + 0.03)) > voice - 12) out.push({ kind: 'cut', shot: shotOf(edit, b.outS), t: Math.max(0, b.outS - 0.8), text: 'A cut here lands on a word: listen to it' });
  }
  return out;
}

const STARTS = new Set([...HANGS, ...'so then when where what why how who which this that these those he she it we you they there here now if no yes not our hey hi just get go use open ask say see let make take try click welcome meet with after before while even also plus only every each all some many most'.split(' ')]);
/** Names and codes he says, once each, to check their spelling by eye. i: the first heard word. */
export function namesIn(words: Word[]): { name: string; i: number; n: number }[] {
  const out: { name: string; i: number; n: number }[] = [], seen = new Set<string>(), said = words.map((w) => w.w.trim());
  const isName = (k: number) => {
    const w = said[k]?.replace(/[^\p{L}\p{N}]+$/u, '') ?? '';
    if (w.length < 2 || /^I('|’|$)/.test(w)) return false;
    return /\p{L}\d|\d\p{L}|\p{Ll}\p{Lu}|^\p{Lu}{2,}$/u.test(w) && !/^\d+(st|nd|rd|th|s|x|k|m)$/i.test(w) || (/^\p{Lu}/u.test(w) && k > 0 && !/[.?!:]["”’]?$/.test(said[k - 1]));
  };
  for (let i = 0; i < said.length; i++) {
    if (!isName(i)) { if (!(/^\p{Lu}\p{Ll}+$/u.test(said[i]) && isName(i + 1) && !STARTS.has(said[i].toLowerCase()))) continue; } // "Neil Patel said…": a name that opens the sentence
    let n = 1; while (n < 4 && !/[^\p{L}\p{N}]$/u.test(said[i + n - 1]) && isName(i + n)) n++;
    const name = said.slice(i, i + n).join(' ').replace(/[^\p{L}\p{N}]+$/u, ''), k = name.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push({ name, i, n }); }
    i += n - 1;
  }
  return out;
}

/** A name spelled right everywhere it is said; one name may be heard as several words. */
export function renameAll(words: Word[], from: string, to: string): Word[] {
  const want = from.split(/\s+/).map(bare);
  let out = words;
  for (let i = words.length - want.length; i >= 0; i--) if (want.every((w, k) => bare(words[i + k].w) === w)) out = replaceWords(out, i, want.length, to);
  return out;
}

const ORDER: MarkKind[] = ['number', 'title', 'lost', 'clip', 'blank', 'edge', 'over', 'face', 'slow', 'jump', 'cut'];
export const sortMarks = (ms: Mark[]) => [...ms].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.t - b.t);
