// B-roll by meaning: the script's lines against the names of the library's clips. The maths is pure (Node tests run it); the model is in meaning.worker.ts.
import { get, set } from 'idb-keyval';
import type { LibRow } from './libindex.ts';
import type { ClipHit } from './smart.ts';
import type { Word } from './style.ts';

export type Vec = number[];
/** How alike a line and a clip's name must be, and the whole script and the clip. Lower than this gave clips that did not fit. */
export const LINE_MIN = 0.38, SCRIPT_MIN = 0.2;

/** A clip's name as words: no file ending, sizes, take letters or numbers. */
export const clipText = (name: string): string => name.replace(/\.\w{2,4}$/, '').replace(/[_-]+/g, ' ').replace(/\b(\d+\s?(p|k|fps)?|\d+x\d+|clip [a-z]|r\d+|generic|final|v\d+)\b/gi, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
/** The script in lines a picture can go with: a sentence, a long one cut at its commas. */
export function linesOf(words: Word[]): { s: number; e: number; text: string }[] {
  const out: Word[][] = [[]];
  for (const w of words) { const l = out.at(-1)!; l.push(w); if (/[.?!]["”’]?$/.test(w.w.trim()) || (l.length >= 7 && /[,;:]$/.test(w.w.trim())) || l.length >= 16) out.push([]); }
  return out.filter((l) => l.length >= 4).map((l) => ({ s: l[0].s, e: l.at(-1)!.e, text: l.map((w) => w.w.trim()).join(' ') }));
}
const dot = (a: Vec, b: Vec) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
/** The best clip for each line, when it is good enough; a clip is used once. */
export function matchClips(lines: { s: number; e: number }[], lineVecs: Vec[], script: Vec, rows: LibRow[], rowVecs: Vec[]): ClipHit[] {
  const top = rowVecs.map((v) => dot(v, script)), all: { i: number; k: number; line: number; score: number }[] = [];
  lines.forEach((_, i) => rowVecs.forEach((v, k) => { if (top[k] < SCRIPT_MIN) return; const line = dot(v, lineVecs[i]); if (line >= LINE_MIN) all.push({ i, k, line, score: line + 0.35 * top[k] }); }));
  const done = new Set<number>(), used = new Set<number>(), out: ClipHit[] = [];
  for (const m of all.sort((a, b) => b.score - a.score)) { if (done.has(m.i) || used.has(m.k)) continue; done.add(m.i); used.add(m.k); out.push({ s: lines[m.i].s, e: lines[m.i].e, row: rows[m.k], score: m.score }); }
  return out;
}

let worker: Worker | null = null, n = 0;
const waiting = new Map<number, { ok: (v: Vec[]) => void; no: (e: Error) => void }>();
function vectors(texts: string[]): Promise<Vec[]> {
  if (!worker) {
    const w = (worker = new Worker(new URL('./meaning.worker.ts', import.meta.url), { type: 'module' }));
    const fail = (m: string) => { waiting.forEach((q) => q.no(new Error(m))); waiting.clear(); w.terminate(); if (worker === w) worker = null; };
    w.onmessage = (e: MessageEvent<{ id: number; vectors?: Vec[]; error?: string }>) => { const q = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.vectors) q?.ok(e.data.vectors); else q?.no(new Error(e.data.error)); };
    w.onerror = (e) => fail(e.message || 'the clip matcher did not start');
  }
  return new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); worker!.postMessage({ id, texts }); });
}
const STORE = 'clip-meaning-v1';
let names: Promise<Record<string, Vec>> | null = null;
/** The library's names as vectors, kept on this computer; only new or renamed clips are worked out again. */
async function nameVectors(rows: LibRow[]): Promise<Vec[]> {
  const before = names;
  const have = (names = (async () => {
    const old = (await before?.catch(() => null)) ?? (await get<Record<string, Vec>>(STORE).catch(() => undefined)) ?? {}, texts = [...new Set(rows.map((r) => clipText(r.name)))], miss = texts.filter((t) => !old[t]);
    if (!miss.length) return old;
    const v = await vectors(miss), next: Record<string, Vec> = {}; for (const t of texts) if (old[t]) next[t] = old[t]; miss.forEach((t, i) => { next[t] = v[i].map((x) => Math.round(x * 1e4) / 1e4); });
    void set(STORE, next).catch(() => {}); return next;
  })());
  have.catch(() => { if (names === have) names = null; });
  const m = await have; return rows.map((r) => m[clipText(r.name)]);
}
/** The library clips that mean what the script says. Empty when there is no library, or when the matcher can't run here: an edit never waits on it for ever. */
export async function clipHits(words: Word[], rows: LibRow[], patience = 60000): Promise<ClipHit[]> {
  const lines = linesOf(words); if (!lines.length || !rows.length) return [];
  const work = (async () => { const [rv, lv] = [await nameVectors(rows), await vectors([...lines.map((l) => l.text), words.map((w) => w.w.trim()).join(' ').slice(0, 900)])]; return matchClips(lines, lv.slice(0, -1), lv.at(-1)!, rows, rv); })();
  try { return await Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error('the clip matcher took too long')), patience))]); }
  catch (e) { console.warn('B-roll left out:', e); return []; }
}

/** The library's clips nearest to the script, best first, for Claude to choose from: a few per line, none twice. */
export function nearest(lineVecs: Vec[], rowVecs: Vec[], n: number, each = 5): number[] {
  const all = lineVecs.flatMap((l) => rowVecs.map((v, k) => ({ k, s: dot(v, l) })).sort((a, b) => b.s - a.s).slice(0, each)).filter((x) => x.s >= LINE_MIN - 0.06).sort((a, b) => b.s - a.s);
  return [...new Set(all.map((x) => x.k))].slice(0, n);
}
export async function clipChoices(words: Word[], rows: LibRow[], n: number): Promise<LibRow[]> {
  const lines = linesOf(words); if (!lines.length || !rows.length) return [];
  try { const rv = await nameVectors(rows), lv = await vectors(lines.map((l) => l.text)); return nearest(lv, rv, n).map((k) => rows[k]); } catch (e) { console.warn('B-roll left out:', e); return []; }
}

const KEY = 'library-in-every-video';
/** Library → B-roll: use the library in every new video. On unless switched off in this browser. */
export const libraryOn = (): boolean => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setLibraryOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private window: this session only */ } };
