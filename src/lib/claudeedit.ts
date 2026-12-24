// Claude edit in the browser: send the script, draw the plan, look at it with Final check, send back what is wrong, at most twice. The best round wins.
import type { Project } from './db';
import type { Plan } from './director';
import type { LibRow } from './libindex';
import type { Mark } from './finalcheck';
import type { ClaudeOut } from './claudeschema';
import type { Ask, Line } from './claudeserver'; // types only: the server file never reaches the page
import { planOf, scriptOf } from './claudeplan';
import { paceOf } from './recipes';
import { clipChoices } from './meaning';
import type { Seg } from './style';

/** What leaves the computer, said wherever Claude edit is started. */
export const CLAUDE_SENDS = 'Sends the words, their times and the names of matching library clips to Claude. Never your video or sound.';
export interface ClaudeState { ready: boolean; why: string; spent: number; limit: number; /** Only on the website: are the private texts loaded? */ kit?: boolean }
/** null = this site has no Claude edit. */
export async function claudeState(): Promise<ClaudeState | null> {
  try { const r = await fetch('/api/claude'); return r.ok && /json/.test(r.headers.get('content-type') ?? '') ? await r.json() : null; } catch { return null; }
}
export async function teachClaude(template: string, text: string): Promise<void> {
  const r = await fetch('/api/claude', { method: 'PUT', body: JSON.stringify({ template, text }) }); if (!r.ok) throw new Error('That could not be saved.');
}
/** Loads the private texts into the website's own store, from the file on the user's computer. */
export async function loadKit(file: File): Promise<void> {
  const kit = await file.text().then(JSON.parse).catch(() => null), r = kit && (await fetch('/api/claude', { method: 'PUT', body: JSON.stringify({ kit }) }));
  if (!r?.ok) throw new Error((await r?.json().catch(() => null))?.error ?? 'That is not the file with Claude\'s instructions.');
}
async function ask(a: Ask, onScenes: (n: number) => void, signal: AbortSignal): Promise<Extract<Line, { type: 'done' }>> {
  const r = await fetch('/api/claude', { method: 'POST', body: JSON.stringify(a), signal });
  if (!r.ok || !r.body) throw new Error((await r.json().catch(() => null))?.error ?? 'Claude edit is not available here.');
  const rd = r.body.pipeThrough(new TextDecoderStream()).getReader(); let rest = '';
  for (;;) {
    const { done, value } = await rd.read(); rest += value ?? ''; const ls = rest.split('\n'); rest = ls.pop()!;
    for (const l of ls) if (l) { const x = JSON.parse(l) as Line; if (x.type === 'scenes') onScenes(x.n); else if (x.type === 'error') throw new Error(x.message); else return x; }
    if (done) throw new Error('The connection to Claude broke off. Try again.');
  }
}

export interface ClaudeResult { plan: Plan; out: ClaudeOut; left: string[]; rounds: number; usd: number; skills: string[]; missing: string }
export interface ClaudeOpts {
  template: { id: string; name: string; note?: string }; segs?: Seg[]; effects: boolean; rows: LibRow[];
  /** Looks at a plan the way the user will see it. */
  check: (plan: Plan) => Promise<Mark[]>;
  onStep: (text: string) => void; signal: AbortSignal;
  /** A change the user asked for, on top of this plan. */
  wish?: string; before?: ClaudeOut;
}
const ROUNDS = 3;
export async function claudeEdit(p: Pick<Project, 'words' | 'srcDur' | 'recipe'>, o: ClaudeOpts): Promise<ClaudeResult> {
  const s = scriptOf(p.words, p.srcDur, o.segs); if (!s.T.length) throw new Error('There are no words to edit.');
  o.onStep('Choosing clips from your library'); const near = await clipChoices(p.words, o.rows, 60), clips = Object.fromEntries(near.map((r, i) => [`c${i + 1}`, r]));
  let best: ClaudeResult | null = null, before = o.before, problems: string[] = [], usd = 0, rounds = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const doing = round ? `Claude is fixing ${problems.length} ${problems.length === 1 ? 'thing' : 'things'}` : o.wish ? 'Claude is changing the edit' : 'Claude is reading your script'; o.onStep(doing);
    let got: Awaited<ReturnType<typeof ask>>;
    try { got = await ask({ script: s.text, clips: Object.entries(clips).map(([id, r]) => ({ id, name: r.name })), template: o.template, round, before, problems, ...(o.wish && round === 0 && { wish: o.wish }) }, (n) => o.onStep(`${doing} · ${n} scenes`), o.signal); }
    catch (e) { if (best && !o.signal.aborted) break; throw e; } // a repair that fails leaves the edit there was
    rounds++; usd += got.usd; before = got.out;
    const { plan, problems: wrong } = planOf(got.out, s, { clips, effects: o.effects, pace: paceOf(p) });
    o.onStep('Checking every shot'); const marks = plan ? await o.check(plan) : []; o.signal.throwIfAborted();
    // what Claude can't change (a cut inside a word, a clip that did not load) is not its problem
    problems = [...wrong, ...marks.filter((m) => !['cut', 'clip', 'jump', 'lost'].includes(m.kind)).map((m) => `Around ${m.t.toFixed(1)} seconds: ${m.text}.`)].slice(0, 40).map((x) => x.slice(0, 400));
    if (plan && (!best || problems.length < best.left.length)) best = { plan, out: got.out, left: problems, rounds, usd, skills: got.skills, missing: got.out.missing };
    if (plan && !problems.length) break;
  }
  if (!best) throw new Error('Claude could not make a plan for this script. Smart AI edit still works.');
  return { ...best, rounds, usd };
}
