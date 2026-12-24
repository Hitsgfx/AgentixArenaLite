// Smart AI edit: reads the script line by line, works out what each line is about and writes a scene plan (director.ts) whose graphics are
// drawn from the words. Rules only: no model, no network, no pictures. A library clip comes only from a match by meaning (meaning.ts).
import type { Cue, Graphic, MockId, Plan, PlanSound, Scene, TitleLine, TypeWord } from './director.ts';
import { PACE, type Pace } from './recipes.ts';
import type { LibRow } from './libindex.ts';
import type { Seg, Word } from './style.ts';
import { iconFor, OBJECTS_ON } from './icons.ts';
import { objectFor } from './objects.ts';
import { toOut } from './director.ts';
import { FILL, joinSlash, versionNumber, wordWeight } from './keyword.ts';

/** A library clip that means what is said between s and e (raw-video seconds). */
export interface ClipHit { s: number; e: number; row: LibRow; score: number }
export interface Tok { t: string; low: string; s: number; e: number; /** The mark after it: , . ? ! : ; */ p: string; /** Opens a quote. */ q: boolean }
interface Hit { i: number; j: number; rank: number; scene: (start: number) => Partial<Scene>; }

const set = (s: string) => new Set(s.split(' '));
const DET = set('a an the your my our their his her its this that these those some any every each');
const NOT = /(n't|^not|^never|^no|^nobody|^nothing)$/;
/** Real words that never carry a line on their own. */
const WEAK = set('know find see get gets give gives thing things way lot lots inside works work working right need needs says means start starts come comes goes put makes take takes feel feels');
const VERB = set('pick choose upload match add click drag drop type open finish earn unlock collect keep hit press paste copy connect download create build make write draw select enter join sign send share scan fix switch set start go tap search save post record edit read watch learn plan launch find ask tell import export customize test track follow subscribe buy sell call book apply submit print generate skip stop grab try read reply attract pitch improve convert scale close turn record answer reach push pull stand stir crack cook mix pour cut chop bake boil breathe lift wait move cancel pay ask check remove avoid replace repeat finish hold maintain decide design');
export const NUMW: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, eleven: 11, twelve: 12, fifteen: 15, hundred: 100, thousand: 1000 };
const UNIT: Record<string, string> = { percent: '%', thousand: 'K', million: 'M', billion: 'B', trillion: 'T' };
const TIME = /^(seconds?|minutes?|hours?|days?|weeks?|months?|years?)$/;
const SERIES = /^(part|episode|step|tip|day|number|lesson|chapter|reason|secret|mistake|rule|module|level|phase|section|unit|season|volume)$/;
const APPS = /^(chatgpt|claude|gemini|grok|copilot|perplexity|deepseek|gpt)$/;
/** What a line does when no picture fits it: names a trouble, or a win. */
const BAD = /\b(problems?|mistakes?|struggl(e|es|ing)|stuck|worst|hard part|hardest|fail(s|ed|ing|ure)?|wast(e|es|ed|ing)|losing|expensive|frustrat(ed|ing|ion)|overwhelm(ed|ing)|burn(ed|t)? out|scam|tired of|gap|the catch)\b/;
const GOOD = /\b(the result|results in|finally|best part|that's how|the good news|the secret|the truth is|game changer|you win|guarantee(d|s)?|never again)\b/;
const ORDINAL = /^(first|firstly|second|secondly|third|thirdly|fourth|fifth|finally|lastly)$/;
const PLACE = /^(website|site|page|tool|app|extension|link|platform)$/;

/** What a thing looks like when there is no picture of it. The thing named first wins; on a tie the more exact one does. */
const MOCKS: [RegExp, MockId][] = [
  [/\bmind ?maps?\b/, 'mindmap'], [/\bsticky notes?\b/, 'notes'], [/\bqr\b/, 'qr'], [/\b(colou?r palettes?|palettes?)\b/, 'palette'], [/\b(carousels?|instagram|tiktok|reels?|social media|captions?)\b/, 'post'],
  [/\b(spreadsheets?|excel|sheets?|invoices?|budget(?: planner)?|csv|bookkeeping)\b/, 'sheet'], [/\b(dashboards?|analytics|metrics|reports?)\b/, 'dash'], [/\b(slides?|presentations?|powerpoint|pitch deck|webinars?)\b/, 'slides'],
  [/\b(calendars?|schedules?|appointments?|deadlines?)\b/, 'calendar'], [/\b(habits?|trackers?|progress|goals?|streaks?)\b/, 'progress'],
  [/\b(chatbots?|conversations?|replies|reply|support agent|ai agents?)\b/, 'chat'], [/\b(emails?|inbox|newsletters?)\b/, 'mail'],
  [/\b(code|coding|python|javascript|sql|apis?|programming|developers?)\b/, 'code'], [/\b(videos?|films?|movies?|youtube|footage)\b/, 'video'], 
  [/\b(songs?|music|voices?|audio|podcasts?|speech|text-to-speech)\b/, 'audio'], [/\b(rooms|bedrooms?|living room|homes?|houses?|furniture|walls?|floor ?plan|interior)\b/, 'room'], [/\b(photos?|images?|pictures?|thumbnails?|logos?|designs)\b/, 'image'], [/\b(games?|quests?|badges?|xp|levels?)\b/, 'game'],
  [/\b(resumes?|cv|pdfs?|documents?|contracts?|essays?|scripts?|copywriting|books?|articles?|blogs?|pages)\b/, 'doc'], [/\b(files?|folders?|uploads?)\b/, 'files'], [/\b(landing pages?|websites?|web ?pages?|online stores?|funnels?)\b/, 'web'],
  [/\b(rubik's cube|cubes?|the grid|bins?|warehouses?|shelves|storage|inventory|crates?)\b/, 'cube'], [/\b(plants?|crops?|lettuce|greens|farms?|farming|harvests?|seeds?|seedlings?|vegetables?|strawberries|mushrooms|gardens?)\b/, 'plant'], [/\b(robots?|robotic|robotics)\b/, 'robot'],
];
export function mockFor(text: string, skip: MockId[] = []): MockId | null {
  const t = text.toLowerCase(); let best: MockId | null = null, at = Infinity;
  for (const [re, id] of MOCKS) { const i = t.search(re); if (i >= 0 && i < at && !skip.includes(id)) { at = i; best = id; } }
  return best;
}

const tok = (w: Word): Tok => {
  const raw = w.w.trim(), t = raw.replace(/^[^\p{L}\p{N}$₹/]+|[^\p{L}\p{N}%+]+$/gu, '');
  return { t, low: t.toLowerCase().replace(/’/g, "'"), s: w.s, e: w.e, q: /^["“‘]/.test(raw), p: raw.replace(/["'”’)]+$/, '').match(/[,.?!:;—–]$/)?.[0] ?? '' };
};
const last = <T,>(l: T[], f: (x: T, i: number) => boolean): number => { for (let i = l.length - 1; i >= 0; i--) if (f(l[i], i)) return i; return -1; };
const strong = (x: Tok) => x.low.length > 2 && !WEAK.has(x.low) && !FILL.has(x.low) && !/'(re|ll|ve|d|t|m)$/.test(x.low) && !/^(it|that|here|there|what|who|let|he|she|how|where|one|everyone|everything|nobody)'s$/.test(x.low); // "rubik's" counts, "here's" does not
const say = (ws: Tok[]) => ws.map((x) => x.t).join(' ');
const up = (ws: Tok[]) => say(ws).toUpperCase();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const r2 = (n: number) => +n.toFixed(2);

/** A short name for a run of words: no determiner, cut before "that / with / where…", at most n words, ending on a real word. */
function name(ws: Tok[], n = 4, verb = false): Tok[] {
  let a = 0; while (a < ws.length - 1 && (DET.has(ws[a].low) || /^(and|or|then|also|even|just|you|it|to|of|for|over|custom)$/.test(ws[a].low))) a++;
  let g = ws.slice(a); if (/^with$/.test(g[0]?.low ?? '') && g.length > 1) g = g.slice(1); const cut = g.findIndex((x, i) => i > (verb ? 1 : 0) && (verb ? /^(that|which|where|who|so|because|when|if|using|and|but|with|from)$/ : /^(that|which|with|where|who|so|because|when|if|using|from|in|on|at|for|into|without|and|but|to|you|it)$/).test(x.low)); if (cut > 0) g = g.slice(0, cut);
  const mark = g.findIndex((x) => /[,.?!:;]/.test(x.p)); g = g.slice(0, mark >= 0 ? Math.min(n, mark + 1) : n); while (g.length > (verb ? 2 : 1) && (!strong(g.at(-1)!) || DET.has(g.at(-1)!.low))) g = g.slice(0, -1);
  return g;
}
/** The thing a mock stands for, in the line's own words: the naming word and up to two words that describe it. */
function thing(ws: Tok[], what: MockId): Tok[] {
  let k = ws.findIndex((_, i) => mockFor(say(ws.slice(Math.max(0, i - 1), i + 1))) === what); if (k < 0) k = ws.length - 1;
  while (ws[k + 1] && !/[,.?!:]/.test(ws[k].p) && (/^(generators?|maker|builder|tracker|tour|templates?|posts?|campaigns?|agents?)$/.test(ws[k + 1].low) || mockFor(ws[k + 1].t) === what)) k++;
  let a = k; while (a > 0 && k - a < 2 && strong(ws[a - 1]) && !VERB.has(ws[a - 1].low) && !/[,.?!:]/.test(ws[a - 1].p)) a--;
  const g = ws.slice(a, k + 1), wide = gist(ws.slice(last(ws.slice(0, k), (x) => /[,.:;]/.test(x.p)) + 1), 4); // one bare word says little: take the phrase around it
  return g.length < 2 && wide.includes(ws[k]) ? wide : g;
}
/** The part of a line worth reading: from its first strong word, at most n words, ending on a strong one. */
function gist(ws: Tok[], n: number): Tok[] {
  let a = ws.findIndex(strong); if (a < 0) return [];
  if (a > 0 && NOT.test(ws[a - 1].low)) a--; // "don't code" is not "code"
  const far = ws.findIndex((x, i) => i > a && /^(without|that|that's|which|who|who've|you)$/.test(x.low));
  let g = ws.slice(a, far > 0 ? Math.min(far, a + n) : a + n); const stop = g.findIndex((x) => /[,.?!:;]/.test(x.p)); if (stop >= 0) g = g.slice(0, stop + 1);
  if (n > 1 && stop < 0 && g.length) { const e = ws.indexOf(g.at(-1)!) + 1, to = ws.findIndex((x, i) => i >= e && /[,.?!:;]/.test(x.p)), z = to < 0 ? ws.length - 1 : to; if (z - e < 3 && z >= e && strong(ws[z]) && !(far > 0 && z >= far)) g = ws.slice(a, z + 1); } // "hard to ignore" is not "hard"
  while (g.length > 1 && (!strong(g.at(-1)!) || DET.has(g.at(-1)!.low))) g = g.slice(0, -1);
  const next = ws[ws.indexOf(g.at(-1)!) + 1]; // "set up", "figure out"
  return next && !g.at(-1)!.p && /^(up|out|off|down)$/.test(next.low) && ws[ws.indexOf(next) + 1]?.low !== 'of' ? [...g, next] : g;
}
const LOOSE = /^(time|people)$/, VAGUE = /^(grow|grows|growing|build|built|works?|later|never|today|top|stop|best)$/;
/** The icon of the last thing named. Vague words get none; loose ones ("time", "people") only when nothing better is there. */
const iconOf = (ws: Tok[], avoid: string[] = []): string | undefined => {
  // a thing named is shown as that thing (obj:file:line icon for when the picture is missing); a capitalised name mid-line is a place or brand
  const line = lineIcon(ws); if (!line || !OBJECTS_ON) return line; // an object takes the place of an icon; it never adds a graphic of its own
  for (const x of [...ws].reverse()) { const o = !VAGUE.test(x.low) && (x === ws[0] || !/^\p{Lu}/u.test(x.t) || x.low === 'ai') ? objectFor(x.low) : null; if (o && !avoid.includes(o)) return `obj:${o}:${line}`; } // an object just shown gives way to the next thing named
  const twin = TWIN[line]; return twin && !avoid.includes(twin) ? `obj:${twin}:${line}` : line; // a line icon we have drawn shows as the drawing
};
/** Line icons that show the same thing as one of our drawn objects. */
const TWIN: Record<string, string> = { cpu: 'chip', briefcase: 'briefcase', dollar: 'money', mic: 'mic', book: 'book', rocket: 'rocket', megaphone: 'megaphone', code: 'code', up: 'growth', clock: 'clock', users: 'team', bulb: 'idea', target: 'target', lock: 'lock', globe: 'globe', calendar: 'calendar', mail: 'email', chart: 'chart', phone: 'phone', bell: 'bell', link: 'link', message: 'chat', cart: 'cart', camera: 'camera', image: 'picture', brain: 'brain', school: 'grad-cap', film: 'video', clap: 'video', music: 'music', trophy: 'trophy', bot: 'robot', gem: 'gem', handshake: 'handshake', listChecks: 'clipboard' };
/** A line icon by name, as our drawing of it when there is one. */
export const drawnIcon = (line: string): string => (OBJECTS_ON && TWIN[line] ? `obj:${TWIN[line]}:${line}` : line);
/** The thing an icon shows: the object's name for a drawn object, else the icon itself. */
const objOf = (ic: string) => (ic.startsWith('obj:') ? ic.split(':')[1] : ic);
const lineIcon = (ws: Tok[]): string | undefined => {
  for (const loose of [false, true]) for (const x of [...ws].reverse()) { const i = VAGUE.test(x.low) || LOOSE.test(x.low) !== loose ? null : iconFor(x.low); if (i) return i; }
  return undefined;
};
const cue = (ws: Tok[]): Cue => { const icon = iconOf(ws); return { text: cap(say(ws)), at: ws[0].s, ...(icon && { icon }) }; };

/** Title lines of about 16 letters, each on its first word; the longest strong word's line gets the highlighter. */
function lines(ws: Tok[], max: number): TitleLine[] {
  let out: Tok[][] = []; // longer lines before a lost word: 16 letters a line, up to 24 when the title would not fit
  for (let wide = 16; wide <= 24; wide += 2) { out = []; for (const w of ws) { const l = out.at(-1); if (l && (up(l) + ' ' + up([w])).length <= wide) l.push(w); else out.push([w]); } if (out.length <= max) break; }
  const ls: TitleLine[] = out.slice(0, max).map((l) => ({ text: up(l), at: l[0].s })), best = ws.filter(strong).sort((a, b) => b.t.length - a.t.length)[0], k = best ? out.slice(0, max).findIndex((l) => l.includes(best)) : -1;
  if (k >= 0) ls[k].mark = best.e;
  return ls;
}

// ---------- what a line is about ----------
const page = (graphic: Graphic): Partial<Scene> => ({ on: 'page', graphic });
/** "A, B, and C": the items as [from, to) token ranges, or null. */
/** "fell about 10%", "went up almost 10%", "up 40%", "20% down": the way a figure went. "Down payment", "not up" and "lost" say nothing sure. */
function wayOf(before: string[], after: string[]): 'up' | 'down' | undefined {
  const b = before.join(' '), a = after.join(' '), no = /\b(not|never|n't|if|could|might|would|isn't|didn't|don't|won't)\b/; if (no.test(b)) return undefined;
  const soft = '(?: (?:by|about|around|almost|nearly|over|another|more|than|a|to|from|just|only))*$';
  if (new RegExp(`\\b(fell|dropped|falls|drops|sank|declined|decreased|crashed|(?:went|is|are|was|were|goes|down) ?down|down)${soft}`).test(b) || (/^(down|lower|less)$/.test(after[0] ?? '') && after[1] !== 'payment')) return 'down';
  if (new RegExp(`\\b(rose|grew|jumped|climbed|increased|gained|soared|grows|rises|(?:went|is|are|was|were|goes) up|up)${soft}`).test(b) || /^(up|higher)( |$)/.test(a)) return 'up';
  return undefined;
}
/** What arrives, and its icon. */
const MSG: Record<string, string> = { email: 'mail', 'e-mail': 'mail', message: 'message', text: 'message', dm: 'message', notification: 'bell', lead: 'users', call: 'phone', booking: 'calendar', payment: 'dollar', order: 'cart', comment: 'message', review: 'star', sale: 'dollar', signup: 'users', 'sign-up': 'users', request: 'mail' };
const DID = /^(bought|sold|sued|made|got|went|said|told|took|gave|came|found|built|ran|knew|thought|became|left|paid|asked|called|launched|started|decided|wanted|tried)$/;
function listAt(w: Tok[]): { i: number; j: number; items: Tok[][]; run?: 'steps' | 'tiles' } | null {
  // "your clone, your expertise, your voice" / "more content, more videos": the same little word each time, no "and" needed
  for (const lead of ['my', 'your', 'more', 'no', 'better', 'every']) {
    const at = w.flatMap((x, i) => (x.low === lead && (i === 0 || w[i - 1].p === ',' || w[i + 1]?.p === ',' || w[i + 2]?.p === ',') ? [i] : [])), ok = at.filter((i, k) => k === 0 || (w[i - 1].p === ',' && i - at[k - 1] <= 5) || (w[i - 1].low === 'and' && i - at[k - 1] <= 6));
    if (ok.length >= 3) { const l = ok.at(-1)!; let j = l + 1; while (j < w.length && j - l < 4 && !w[j - 1].p) j++; return { i: ok[0], j, items: ok.slice(0, 6).map((i, k) => { const g = name(w.slice(i + 1, ok[k + 1] ?? j), 3); return lead === 'my' || lead === 'your' ? g : [w[i], ...g]; }).filter((g) => g.some(strong)) }; }
  }
  // "skip the post, go read the comments, find the questions…": orders in a row are steps, whatever follows them
  let run: Tok[][] = [], from = 0;
  const ends = w.flatMap((x, i) => (x.p || i === w.length - 1 ? [i] : [])), head = (i: number) => { let k = i; while (k < w.length - 1 && /^(and|then|go|just|now|so|you|please)$/.test(w[k].low)) k++; return k; };
  const led = ends.length >= 3 && ends.slice(0, -1).every((e) => VERB.has(w[head(e + 1)].low)) && strong(w[0]) && !/(ing|ly|s)$/.test(w[0].low); // all the others are orders, so the first one is too
  for (let a = 0, i = 0; i < w.length; i++) if (w[i].p || i === w.length - 1) {
    let k = a; while (k < i && /^(and|then|go|just|now|so|you|please)$/.test(w[k].low)) k++;
    if (VERB.has(w[k].low) || (led && a === 0)) { if (!run.length) from = a; run.push(name(w.slice(k, i + 1), 4, true)); } else { if (run.length >= 2) break; run = []; }
    a = i + 1; if (run.length && (i === w.length - 1 || run.length === 5)) break;
  }
  if (run.length >= 3 || (run.length === 2 && from === 0)) { const l = run.at(-1)!.at(-1)!; let j = w.indexOf(l) + 1; while (j < w.length && !w[j - 1].p) j++; return { i: from, j, items: run, run: VERB.has(w[head(from)].low) ? 'steps' : 'tiles' }; }
  const commas = w.flatMap((x, i) => (x.p === ',' ? [i] : []));
  for (let c = 0; c < commas.length; c++) {
    const items: Tok[][] = []; let at = commas[c] + 1, end = -1;
    for (let k = c + 1; k <= commas.length; k++) { // the middle items, then the one after "and / or"
      const stop = k < commas.length ? commas[k] + 1 : w.length, run = w.slice(at, stop), j = run.findIndex((x) => /^(and|or)$/.test(x.low));
      if (j === 0 || (j > 0 && j <= 4)) { const rest = run.slice(j + 1), cut = rest.findIndex((x, i) => i > 0 && /^(with|that|which|so|because|for|when|where|from|into)$/.test(x.low)), tail = cut > 0 ? rest.slice(0, cut) : rest; if (!tail.length || tail.length > 6) break; if (j > 0) items.push(run.slice(0, j)); items.push(tail); end = at + j + 1 + tail.length; break; }
      if (!run.length || run.length > 7) break;
      items.push(run); at = stop;
    }
    const eg = items.findIndex((x) => /^(like|including)$/.test(x[0].low) || (x[0].low === 'such' && x[1]?.low === 'as')); // "…, like X, Y or Z": the list is the examples
    if (end > 0 && eg >= 0) { const ex = items.slice(eg).map((x, i) => name(i ? x : x.slice(x[0].low === 'such' ? 2 : 1), 3)).filter((x) => x.some(strong)); if (ex.length >= 2) return { i: w.indexOf(items[eg][0]), j: end, items: ex }; continue; }
    if (end < 0 || items.length < 2) continue;
    if ([w.slice(0, commas[c] + 1).slice(-4), ...items].some((x) => x.slice(1).some((y) => DID.test(y.low)))) continue; // "Tesla bought SolarCity, a company run by…, and shareholders sued" tells a story, it lists nothing
    // the first item is the end of what comes before its comma: after a lead-in word, or the last few words
    const pre = w.slice(0, commas[c] + 1), acts = items.filter((x) => VERB.has(x[0].low)).length, verbs = acts > 0 && acts >= items.length - 1 && VERB.has(pre[last(pre, (x) => VERB.has(x.low))]?.low ?? '');
    let a = 0;
    if (acts > 0 && (!verbs || (!VERB.has(items.at(-1)![0].low) && !/^(it|it's|you)$/.test(items.at(-1)![0].low)))) continue; // orders mixed with things are neither
    if (items.some((x) => /^(so|with|it|it's|you|you'll|you're|i|i'm|i'll|we|we're|they|they're|he|he's|she|she's|then|but|if|when|what|whether|because)$/.test(x[0].low) && !(verbs && x === items.at(-1))) || (!verbs && items.some((x) => x.some((y) => /^(is|are|was|were|it's|you're|does|do)$/.test(y.low))))) continue;
    if (verbs) { a = last(pre, (x) => VERB.has(x.low)); if (a < 0) continue; }
    else if (pre.at(-2)?.low === 'to') a = pre.length - 1; // "the ability to breathe, laugh, and reset"
    else { const lead = last(pre, (x, i) => i < pre.length - 1 && (/^(like|including|with|for|of|has|have|are|is|see|get|give|gives|you|as|scores?|generate|use|into|need|models|from|category|your|there's|means|plus|love|want|offers?|includes?)$/.test(x.low) || x.p === ':')); a = lead + 1; if (pre.length - a > 6) a = pre.length - 3; }
    const all = [pre.slice(a), ...items].map((x) => { const act = verbs || /ing$/.test(x[0].low); return name(x, act ? 4 : 3, act); }).filter((x) => x.length && x.some(strong));
    if (!verbs && all.length >= 3 && /^(next|also|plus|then|today|inside|finally|meanwhile|first|here|now)$/.test(all[0][0].low)) { const rest = all.slice(1); return { i: w.indexOf(rest[0][0]), j: end, items: rest }; } // "Next on the list, strawberries and mushrooms"
    if (all.length >= 3) return { i: a, j: end, items: all };
  }
  return null;
}

function read(w: Tok[], app: { name: string; site: string }): Hit[] {
  const hits: Hit[] = [], L = w.map((x) => x.low), text = L.join(' '), n = w.length;
  const put = (i: number, j: number, rank: number, scene: Hit['scene']) => { if (j > i) hits.push({ i, j: Math.min(j, n), rank, scene }); };
  const until = (i: number, max: number) => { let j = i; while (j < n && j - i < max) { j++; if (/[,.?!:;—]/.test(w[j - 1].p)) break; } return j; }; // to the next mark

  // Comment X
  const c = last(L, (x, i) => x === 'comment' && !!w[i + 1] && (i <= 4 || /[,.!?;:]/.test(w[i - 1].p) || w[i + 1].q));
  if (c >= 0) {
    let k = c + 1; while (k < n - 1 && /^(the|word|down|below)$/.test(L[k])) k++;
    const rest = w.slice(k + 1).filter((x, i) => i || !/^(and|below)$/.test(x.low)), sub = rest.length > 2 ? say(rest) : '';
    put(c, n, 100, () => ({ on: 'face', zoom: 1.12, comment: { hint: 'Add a comment…', text: { text: up([w[k]]), at: w[k].s, to: w[k].e }, send: r2(w[k].e + 0.25), button: 'Send', ...(sub && sub.length < 48 && { sub: { text: cap(sub), at: rest[0].s } }) } }));
  }
  // Search X
  L.forEach((x, i) => {
    if (x !== 'search' && !(x === 'google' && /^(for|this)$/.test(L[i + 1] ?? ''))) return;
    let k = i + 1; while (/^(for|this|up|it|google)$/.test(L[k] ?? '')) k++;
    if (!w[k] || /^(bar|engine|engines|results?)$/.test(L[k])) return;
    const j = until(k, 5), from = last(L.slice(0, i), (y) => y === 'go' || y === 'open'), q = w.slice(k, j); app.site = say(q);
    put(from >= 0 ? from : i, j, 95, () => page({ kind: 'search', type: { text: say(q), at: q[0].s, to: r2(q.at(-1)!.e) }, send: r2(q.at(-1)!.e + 0.05) }));
  });
  // Type / say / ask X to …: on the phone
  L.forEach((x, i) => {
    const cmd = /^\//.test(x); if (cmd && L.slice(0, i).some((y) => /^\//.test(y))) return;
    if (!cmd && !/^(type|say|tell|ask|enter)$/.test(x) || (!cmd && /^(you're|you|that|it's|we|i|they)$/.test(L[i + 1] ?? ''))) return;
    let k = i + 1, who = ''; if (cmd) k = i;
    if (/^(tell|ask)$/.test(x)) { who = w[k]?.t ?? ''; k++; if (/[,:]/.test(w[k - 1]?.p ?? '')) { if (!/^\//.test(L[k] ?? '') && !w[k]?.q) return; } else if (L[k] === 'to') k++; else return; }
    const seen = last(L.slice(0, i + 2), (y) => APPS.test(y)); if (seen >= 0) app.name = w[seen].t;
    const quoted = cmd || w[k]?.q || /^\//.test(L[k] ?? '') || /[,:]/.test(w[i].p) || /^(tell|ask)$/.test(x) || /^(your|a|the|any)$/.test(L[k] ?? '');
    if (!w[k] || !quoted || (!cmd && L.some((y) => /^\//.test(y)) && !/^\//.test(L[k]))) return;
    const j = /^\//.test(L[k]) ? n : until(k, 12), ws = w.slice(k, j); if (j - k < 2 && !cmd) return;
    const label = say(ws).replace(/^your (question|prompt|topic|idea|text|message)\b.*/i, 'Your $1…').replace(/\byour topic\b/i, '[your topic]');
    const slash = label.startsWith('/'), parts: Tok[][] = []; if (slash) { let cur: Tok[] = []; for (const y of ws) { cur.push(y); if (y.p === ',') { parts.push(cur); cur = []; } } if (cur.length) parts.push(cur); }
    put(cmd ? k : i, j, 92, () => ({ on: 'page', phone: { name: app.name, from: 'below', place: parts.length > 1 ? 'right' : 'centre', type: [{ text: slash ? label.toLowerCase() : cap(label), at: ws[0].s, to: ws.at(-1)!.e }], send: r2(ws.at(-1)!.e + 0.05) },
      ...(parts.length > 1 && { notes: parts.slice(0, 3).map((p, q) => ({ text: (q ? '+ ' : '') + say(p).toLowerCase(), colour: (['yellow', 'pink', 'blue'] as const)[q], at: p[0].s })) }) }));
  });
  // Go to X
  L.forEach((x, i) => {
    const two = `${x} ${L[i + 1] ?? ''}`; let k = /^(go to|head to|log into|over to)$/.test(two) ? i + 2 : /^(open|visit)$/.test(x) ? i + 1 : -1; if (k < 0 || !w[k]) return;
    while (DET.has(L[k] ?? '') && w[k + 1]) k++;
    const dom = /\.[a-z]{2,}$/.test(L[k]), big = /^\p{Lu}/u.test(w[k].t), j = until(k, 4);
    const stop = w.slice(k + 1, j).findIndex((y) => /^(in|on|and|to|where|that)$/.test(y.low)), isPlace = w.slice(k, Math.min(j, k + 3)).some((y) => PLACE.test(y.low)); if (!dom && !big && !isPlace) return;
    if (APPS.test(L[k])) { app.name = w[k].t; const nw = L.indexOf('new', k), chat = nw >= 0 && w[nw + 1]; return put(i, chat ? nw + 2 : j, 90, () => ({ on: 'page', phone: { name: app.name, from: 'below', hello: chat ? `New ${w[nw + 1].t}` : 'New chat', ...(chat && { tap: w[nw].s }) } })); }
    const label = dom ? w[k].low : big ? say(name(w.slice(k, j), 3)) : app.site;
    const jj = stop >= 0 ? k + 1 + stop : j;
    put(i, dom ? k + 1 : jj, 90, () => page({ kind: 'site', url: { text: label, at: w[i].s, to: r2(Math.max(w[i].s + 0.5, w[Math.min(jj, n) - 1].e)) }, head: dom || big ? cap(label) : '' }));
  });
  // Turn X into Y
  const tn = L.findIndex((x) => /^(turn|turns|turned|transforms?|converts?)$/.test(x)), into = L.indexOf('into', tn + 1);
  const that = /^(it|this|that|them|these|those)$/; // "turn it into X": there is nothing to show on the left
  if (tn >= 0 && into === tn + 2 && that.test(L[tn + 1]) && w[into + 1]) { const e = until(into + 1, 9), raw = w.slice(into + 1, e), what = mockFor(say(raw)); if (what) put(tn, e, 80, () => page({ kind: 'mock', what, text: cap(say(thing(raw, what))), at: raw[0].s })); }
  else if (tn >= 0 && into > tn + 1 && into - tn < 9 && w[into + 1]) {
    const a = name(w.slice(tn + 1, into), 3), e = until(into + 1, 9), raw = w.slice(into + 1, e), what = mockFor(say(raw)), b = what ? thing(raw, what) : name(raw, 4);
    if (a.length && b.length) put(tn, e, 80, () => page({ kind: 'flow', a: cue(a), b: { ...cue(b), ...(what && { icon: `mock:${what}` }) } }));
  }
  if (tn > 0 && into === tn + 1 && w[into + 1]) { // "X turns into Y"
    const a = name(w.slice(Math.max(0, tn - 3), tn), 3), e = until(into + 1, 7), raw = w.slice(into + 1, e), what = mockFor(say(raw)), b = what ? thing(raw, what) : name(raw, 4), from = w.indexOf(a[0]);
    if (a.length && b.length) put(from, e, 80, () => page({ kind: 'flow', a: cue(a), b: { ...cue(b), ...(what && { icon: `mock:${what}` }) } }));
  }
  // Two things side by side
  const sb = L.findIndex((x, i) => x === 'side' && L[i + 1] === 'by' && L[i + 2] === 'side'); if (sb >= 0) put(Math.max(0, sb - 5), sb + 3, 70, () => page({ kind: 'versus', a: { text: 'A', at: w[Math.max(0, sb - 3)].s }, b: { text: 'B', at: w[sb].s } }));
  const db = L.findIndex((x, i) => x === 'between' && /^difference$/.test(L[i - 1] ?? '')), an = db >= 0 ? L.indexOf('and', db + 1) : -1;
  if (an > db + 1 && w[an + 1]) { const a = name(w.slice(db + 1, an), 4, true), b = name(w.slice(an + 1, until(an + 1, 9)), 4, true); if (a.length && b.length) put(Math.max(0, db - 3), an + 1 + w.slice(an + 1).indexOf(b.at(-1)!) + 1, 79, () => page({ kind: 'versus', a: cue(a), b: cue(b) })); }
  // Instead of X / without X / no more X
  const ins = text.match(/\b(instead of|no more|rather than)\b/) ? L.findIndex((x, i) => (x === 'instead' && L[i + 1] === 'of') || (x === 'no' && L[i + 1] === 'more') || (x === 'rather' && L[i + 1] === 'than')) : -1;
  if (ins >= 0 && w[ins + 2]) { const j = until(ins + 2, 9), g = gist(w.slice(ins + 2, j), 4); if (g.length) put(ins, j, 78, () => page({ kind: 'versus', a: cue(g), strike: r2(g.at(-1)!.e) })); }
  // Free, no sign-up, without…
  const good: { i: number; j: number; ws: Tok[]; text: string }[] = [];
  L.forEach((x, i) => {
    if (/^(no|without)$/.test(x) && !w[i].p && w[i + 1] && !(/ing$/.test(L[i + 1]) && !L[i + 1].includes('-') && !w[i + 1].p && i + 2 < n) && !/^(one|matter|way|idea|more|doubt|doing|being|having|getting|going|fail|but|and|me|you|us|him|her|them|it|my|your|ever|even)$/.test(L[i + 1])) { const raw = w.slice(i + 1, until(i + 1, 5)), g = name(/^(a|an|the|even|any|ever)$/.test(raw[0].low) ? raw.slice(1) : raw, /ing$/.test(raw.find(strong)?.low ?? '') ? 1 : 3); const sign = raw.findIndex((y) => /^sign(up|ing)?$/.test(y.low) || y.low === 'sign-up'); if (sign >= 0 && sign < 3) good.push({ i, j: i + sign + 2 + (L[i + sign + 2] === 'up' ? 1 : 0), ws: [raw[sign]], text: 'No sign-up' }); else if (g.length) good.push({ i, j: i + 1 + raw.indexOf(g.at(-1)!) + 1, ws: g, text: `No ${say(g)}` }); }
    if (x === 'nothing' && L[i + 1] === 'to' && w[i + 2]) good.push({ i, j: i + 3, ws: [w[i]], text: `Nothing to ${w[i + 2].t}` });
    if (/^(in|inside)$/.test(x) && L[i + 1] === 'your' && L[i + 2] === 'browser') good.push({ i, j: i + 3, ws: [w[i]], text: 'In your browser' });
    if (x === 'free' && L[i - 1] !== 'feel' && (w[i].p || !w[i + 1] || /^(plan|account|tokens|trial|version|and|with|every|forever|to|right|today|without)$/.test(L[i + 1]))) good.push({ i: L[i - 1] === 'completely' || L[i - 1] === 'for' ? i - 1 : i, j: i + (/^(plan|account|tokens|trial|version)$/.test(L[i + 1] ?? '') ? 2 : 1), ws: [w[i]], text: /^(plan|account|tokens|trial|version)$/.test(L[i + 1] ?? '') ? `Free ${w[i + 1].t}` : 'Free' });
    if (/^(private|secure|open)$/.test(x) && (x !== 'open' || L[i + 1] === 'source')) good.push({ i, j: i + (x === 'open' ? 2 : 1), ws: [w[i]], text: x === 'open' ? 'Open source' : cap(x) });
  });
  if (good.length) put(good[0].i, good.at(-1)!.j, good.length > 1 ? 76 : 40, () => page({ kind: 'checks', items: good.slice(0, 4).map((g) => ({ text: g.text, at: g.ws[0].s })) }));
  // A, B and C
  const list = listAt(w);
  if (list) {
    const { items } = list, verbs = items.filter((x) => VERB.has(x[0].low)).length >= items.length - 1, neg = items.every((x) => x[0].low === 'no');
    const before = w.slice(0, list.i), lead = last(before, (x) => /^(like|including|for|of)$/.test(x.low)), hw = /:/.test(before.at(-1)?.p ?? '') ? before.at(-1) : lead > 0 && lead >= before.length - 2 ? before[lead - 1] : undefined, headWs = hw && strong(hw) && !VERB.has(hw.low) ? [hw] : [];
    const kind = neg ? 'checks' : list.run ?? (verbs ? 'steps' : items.length > 4 || !headWs.length ? 'tiles' : 'hub');
    const cues = items.slice(0, 6).map((x) => { const c2 = cue(x), m = mockFor(say(x)); return { ...c2, ...(!c2.icon && m && { icon: MOCK_ICON[m] }) }; });
    put(list.i, list.j, list.run ? 93 : 85, () => page(kind === 'checks' ? { kind, items: cues } : { kind, items: cues, head: verbs || !headWs.length ? '' : cap(say(headWs)) }));
  }
  // A message comes in: "you get an email", "the leads started coming in"
  L.forEach((x, i) => {
    const kind = MSG[x.replace(/s$/, '')]; if (!kind) return; const s0 = last(w.slice(0, i), (y, q) => !!y.p || (/^(and|but|so|then|when|because)$/.test(y.low) && i - q > 2)) + 1, e0 = until(i, 8), pre = L.slice(s0, i), post = L.slice(i + 1, e0).join(' '); if (w[i].p && /^(e-?mail|text|order|call|comment)$/.test(x) && !pre.length) return;
    if (pre.some((y) => NOT.test(y)) || /\b(send|write|check|open|delete|ignore|need|want|without|no)\b/.test(pre.join(' '))) return;
    const gets = /\b(get|gets|got|getting|receive|receives|received|receiving|see|saw|notice|noticed)( (?:a|an|another|one|two|three|your|my|this|the|new|more|first|text|phone|voice|\d+))*$/.test(pre.join(' ')), comes = /^(just )?(came|come|comes|coming|roll(?:ed|ing)?|pour(?:ed|ing)?|flood(?:ed|ing)?|(?:keep|kept|start|started|starts) (?:coming|rolling|pouring)|land(?:s|ed)?|arriv(?:es|ed)|pop(?:s|ped)? up)( in)?\b/.test(post);
    if (!gets && !comes) return; const a = gets ? s0 : DET.has(L[i - 1] ?? '') ? i - 1 : DET.has(L[i - 2] ?? '') ? i - 2 : i, b = comes ? Math.min(e0, i + 1 + Math.max(2, post.split(' ').length)) : Math.min(e0, i + 5), text = w.slice(a, Math.min(b, a + 9)); while (text.length > 2 && !strong(text.at(-1)!)) text.pop();
    put(a, b, 77, () => page({ kind: 'notify', icon: kind, text: cap(say(text)), at: w[a].s, ...(/s$/.test(x) && comes && { many: true as const }) }));
  });
  // Somebody's own words: "she said, I want to start Monday", "people ask me, how did you do that?"
  L.forEach((x, i) => {
    if (!/^(said|says|asked|asks|ask|replied|wrote|texted|messaged|commented|told)$/.test(x) || !i) return; const me = /^i$/.test(L[i - 1]), who = /^(i|he|she|they|we|people|everyone|someone|somebody|clients?|customers?|friends?|boss|mom|dad|wife|husband|guy|man|woman)$/.test(L[i - 1]); if (!who) return;
    let k = i + 1; if (/^(me|him|her|us|them|you)$/.test(L[k] ?? '')) k++; if (k >= n || !(w[k - 1].p === ',' || w[k - 1].p === ':' || w[k].q)) return; if (/^\//.test(L[k])) return;
    const j = Math.min(n, k + 14); if (j < n && !w[j - 1].p) return; const ws = w.slice(k, j); if (ws.length < 3) return;
    put(k, j, 88, () => page({ kind: 'chat', ...(me && { me: true as const }), words: ws.map((y, q) => ({ text: (q ? y.t : cap(y.t)) + (q < ws.length - 1 || /[?!]/.test(y.p) ? y.p.replace(/[.;:]/, '') : ''), at: y.s })) }));
  });
  // Numbers
  L.forEach((x, i) => {
    const m = x.match(/^([$₹€£]?)([\d][\d,]*(?:\.\d+)?)(%|k|m|b|x|\+)?$/), half = x === 'half' && L[i + 1] === 'a' && UNIT[L[i + 2]];
    let v = m ? +m[2].replace(/,/g, '') : half ? 0.5 : NUMW[x] && NUMW[x] >= 5 ? NUMW[x] : /^(twenty|thirty|forty|fifty|sixty|ninety)-/.test(x) ? NUMW[x.split('-')[0]] + (NUMW[x.split('-')[1]] ?? NaN) : NaN; if (Number.isNaN(v)) return;
    if (SERIES.test(L[i - 1] ?? '') || (v >= 1900 && v < 2100 && !m?.[1] && !/,/.test(m?.[2] ?? ''))) return;
    if (!UNIT[L[i + 1]] && versionNumber(w[i - 1]?.p ? undefined : w[i - 1]?.t, x, i < 2 || /[.?!]/.test(w[i - 2].p))) return; // "Opus 5.6", "Gemini 4"
    if (/^(401k|403b|529)$/.test(x)) return; // names, not amounts
    if (i === 0 && !m && w[0].p === ',') return; // "Five, if you…": the number of a point
    const plainNum = /^[\d][\d,]*(\.\d+)?$/, low = L[i + 1] === 'to' && L[i - 1] !== 'from' && plainNum.test(x) && plainNum.test(L[i + 2] ?? '') ? v : NaN; // "10 to 15 hires" is one figure: 10–15
    if (L[i - 1] === 'to' && L[i - 3] !== 'from' && plainNum.test(L[i - 2] ?? '')) return;
    if (low < +(L[i + 2] ?? '').replace(/,/g, '')) v = +L[i + 2].replace(/,/g, ''); const range = v !== low && !Number.isNaN(low);
    let k = half ? i + 2 : range ? i + 3 : i + 1, post = m?.[3]?.toUpperCase() ?? ''; if (UNIT[L[k]]) { if (L[k] === 'percent') post = '%'; else post = ` ${L[k]}`; k++; }
    if (v < 1 && k < n && / (million|billion|thousand)/.test(post)) { v *= { thousand: 1e3, million: 1e6, billion: 1e9 }[post.trim() as 'million']!; post = ''; } // "half a million" counts to 500,000
    if (L[i + 1] === 'to' && L[i - 1] === 'from' && /^[$₹€£]?\d/.test(L[i + 2] ?? '')) return; // the number it starts from
    const back = L[i - 1] === 'to' && L[i - 3] === 'from' ? +L[i - 2].replace(/[^\d.]/g, '') * (/k$/.test(L[i - 2]) && post !== 'K' ? 1000 : 1) : NaN;
    let timer = false; if (TIME.test(L[k] ?? '')) timer = true;
    const of = L[k] === 'out' && L[k + 1] === 'of' && /^\d+$/.test(L[k + 2] ?? '') ? +L[k + 2] : L[i - 1] === 'of' && L[i - 2] === 'out' ? v : undefined, j = of && L[k] === 'out' ? k + 3 : Math.min(n, until(k, 4));
    const per = /^(a|per|every)$/.test(L[k] ?? '') && TIME.test(L[k + 1] ?? '');
    const shut = !timer && !of && /[,.;:?!]/.test(w[k - 1].p); // "$1.6 trillion, and SpaceX…": what follows is about something else
    const lab0 = shut ? [] : timer ? [w[k]] : of ? gist(w.slice(Math.max(0, i - 5), i), 3) : name(w.slice(k, j), 4), money = m?.[1] || (/^(dollars?|bucks|usd)$/.test(L[k] ?? '') ? '$' : '');
    const bare = !timer && !of && !per && money && !lab0.some((y) => strong(y) && !/^(dollars?|bucks|usd)$/.test(y.low)), from = last(w.slice(0, i), (y) => !!y.p) + 1, what = bare ? name(w.slice(from, i).filter((y) => !/^(costs?|costing|is|are|was|were|worth|around|about|paid|for|only|just|them|me|you|us)$/.test(y.low)), 4) : [], who = /^(scored|scores|scoring|got|gets|reached|reaches|hit|hits)$/.test(L[i - 1] ?? '') && i - 1 - from <= 5 ? w.slice(from, i - 1) : [], way = of || timer || range ? undefined : wayOf(L.slice(Math.max(from, i - 6), i), L.slice(k, k + 2)), dull = post === '%' && (!!way || lab0.every((y) => !strong(y) || TIME.test(y.low))) && i - from <= 8, whose = dull ? name(w.slice(from, i).filter((y) => !/^(about|around|almost|nearly|over|by|up|down|and|while|actually|just|is|are|was|were|went|then)$/.test(y.low)), 4, true) : [], // "Tesla's stock fell about 10% that day"
      lab1 = what.some(strong) ? what : !lab0.some(strong) && who.some(strong) ? who : whose.some(strong) ? whose : lab0, lab = lab1.some((y) => NOT.test(y.low)) ? [] : lab1, back0 = way && i - from <= 6 ? from : what.some(strong) && i - w.indexOf(what[0]) <= 7 ? w.indexOf(what[0]) : -1;
    const over = /^(over|almost|nearly|about|around)$/.test(L[i - 1] ?? ''), a = back >= 0 ? i - 3 : back0 >= 0 ? back0 : over ? i - 1 : of ? Math.max(0, i - 5) : i;
    put(a, shut ? k : Math.max(k, timer ? k + 1 : j), m || half ? 74 : 60, () => page({ kind: 'count', value: v, ...(back >= 0 && { from: back }), ...(range && { from: low }), ...((money || range) && { pre: (money || '') + (range ? `${low.toLocaleString('en-US')}–` : '') }), ...(post && { post }), label: money && /^(dollars?|bucks|usd)$/.test(lab.map((y) => y.low).join(' ')) ? '' : per ? `per ${L[k + 1]}` : cap(say(lab)), at: w[i].s, to: r2(Math.max(w[i].e, w[i].s + 0.5)), ...(of && { of }), ...(timer && { timer: true as const }), ...(way && { way }) }));
  });
  L.forEach((x, i) => { if (/^(hundreds|thousands|dozens|millions|tons|loads)$/.test(x) && L[i + 1] === 'of') { const g = name(w.slice(i + 2, until(i + 2, 5)), 3); if (g.length) put(i, i + 2 + g.length, 72, () => page({ kind: 'many', text: `${cap(x)} of ${say(g)}`, icon: iconOf(g) ?? MOCK_ICON[mockFor(say(g)) ?? 'files'], at: w[i].s })); } });
  // Up or down: only for things a chart can show
  const MEASURE = /^(sales?|revenue|views?|followers?|growth|income|prices?|costs?|profits?|traffic|leads?|conversions?|subscribers?|audience|engagement|demand|numbers?|money|market|score|reach|clicks?|business|channel|posts?|rates?|savings?|bills?|debt|orders?|customers?|bookings?|signups?)$/;
  const tr = L.findIndex((x) => /^(grow|grows|growing|grew|increases?|increased|doubles?|doubled|triples?|tripled|skyrocket(s|ed)?|boosts?|explodes?|blows|drops?|dropped|falls?|fell|decreases?|decreased|declin(e|es|ed|ing)|lose|losing|lost|crash(es|ed)?)$/.test(x) && x !== 'drop' && x !== 'lost');
  if (tr >= 0 && !L.slice(tr).some((x) => NOT.test(x))) { const down = /^(drop|fall|fell|decreas|declin|los|crash)/.test(L[tr]), g = w[tr].p ? [] : gist(w.slice(tr + 1, until(tr + 1, 5)), 3), s0 = g.some((x) => MEASURE.test(x.low)) ? g : gist(w.slice(Math.max(0, tr - 4), tr), 3); if (s0.some((x) => MEASURE.test(x.low))) put(Math.max(0, tr - 2), until(tr, 6), 55, () => page({ kind: 'trend', up: !down, text: cap(say(s0)), at: w[tr].s })); }
  return hits;
}
/** The icon that stands for a mock when it is small. */
const MOCK_ICON: Record<MockId, string> = { mindmap: 'brain', notes: 'shots', sheet: 'grid', doc: 'alignL', dash: 'chart', calendar: 'calendar', image: 'image', video: 'film', audio: 'wave', code: 'code', chat: 'message', mail: 'mail', web: 'globe', room: 'home', qr: 'grid', palette: 'palette', progress: 'check', files: 'layers', game: 'trophy', post: 'phone', slides: 'film', cube: 'box', plant: 'leaf', robot: 'bot' };

// ---------- the plan ----------
/** The words that are still in the edit, ready to read: figures joined, marks apart. */
export function tokensOf(words: Word[], segs?: Seg[]): Tok[] {
  const live = segs ? words.filter((w) => segs!.some((g) => (w.s + w.e) / 2 >= g.srcS && (w.s + w.e) / 2 <= g.srcE)) : words;
  return joinSlash(live).reduce<Word[]>((l, w) => { if (/^up\b/i.test(w.w.trim()) && /^sign(ing)?$/i.test(l.at(-1)?.w.trim() ?? '')) l[l.length - 1] = { ...l.at(-1)!, w: 'sign-' + w.w.trim(), e: w.e }; else l.push(w); return l; }, []).map(tok).filter((x) => x.t);
}
const MIN = 1.15;
/** The scene plan for a script. segs: the cuts already made, so a removed retake never reaches a graphic. */
export function smartPlan(words: Word[], srcDur: number, o: { clips?: ClipHit[]; segs?: Seg[]; effects?: boolean; pace?: Pace } = {}): Plan {
  const pace = o.pace ?? PACE, clock = (t: number) => (o.segs?.length ? toOut(o.segs, t) : t);
  const T = tokensOf(words, o.segs), sents: Tok[][] = [[]];
  for (const x of T) { sents.at(-1)!.push(x); if (/[.?!]/.test(x.p)) sents.push([]); }
  const scenes: Scene[] = [], clips: Record<string, LibRow> = {}, app = { name: 'Chat', site: '' }, drawn: MockId[] = [], icons: string[] = [];
  let z = 0, pages = 0; const zoom = () => (o.effects === false ? 1 : [1.08, 1.22, 1.14, 1.3][z++ % 4]);
  const add = (from: Tok, s: Partial<Scene>) => { scenes.push({ start: scenes.length ? r2(from.s - 0.08) : 0, on: 'face', ...s } as Scene); pages = s.on === 'page' ? pages + 1 : 0; };
  /** A long stretch is shown in pieces, cut at a comma or a joining word nearest its middle. */
  const pieces = (ws: Tok[]): Tok[][] => {
    const len = ws.at(-1)!.e - ws[0].s; if (len <= pace.longest + 0.5) return [ws];
    let k = -1, d = Infinity; for (let i = 1; i < ws.length; i++) { const a = ws[i - 1].e - ws[0].s, b = len - a; if (a < 1.8 || b < 1.8 || !(ws[i - 1].p || /^(and|but|so|which|because|that|then|who|where|when)$/.test(ws[i].low))) continue; const off = Math.abs(a - b) + (ws[i - 1].p ? 0 : 0.8); if (off < d) { d = off; k = i; } }
    return k < 0 ? [ws] : [...pieces(ws.slice(0, k)), ...pieces(ws.slice(k))];
  };
  /** The line set big in the template's type: the whole clause when it is short, else its hardest words. */
  const type = (ws: Tok[], tone?: 'bad' | 'good'): Partial<Scene> | null => {
    const g = whole(ws, punch(ws, gist(ws, 4))); if (!g.length) return null;
    let a = ws.indexOf(g[0]), b = ws.indexOf(g.at(-1)!) + 1; while (a > 0 && !/[,.?!:;]/.test(ws[a - 1].p)) a--; while (b < ws.length && !/[,.?!:;]/.test(ws[b - 1].p)) b++;
    const open = ws.slice(a, b), full = open.length > 2 && /^(and|but|so|because|then)$/.test(open[0].low) ? open.slice(1) : open, tail = full.slice(-8), from = tail.findIndex(strong), use = full.length <= 11 ? full.slice(0, last(full, (x) => !/^(with|in|on|at|to|for|of|the|a|an|and|or|is|are|from)$/.test(x.low)) + 1) : from >= 0 && tail.length - from >= 3 ? tail.slice(from) : g; if (use.length < 2) return null;
    const key = [...use.filter((x) => strong(x) && !VERB.has(x.low) && !/^(picture|imagine)$/.test(x.low)), ...use.filter(strong)].slice(0, Math.max(1, use.filter((x) => strong(x) && !VERB.has(x.low) && !/^(picture|imagine)$/.test(x.low)).length)).sort((x, y) => wordWeight(y.t) - wordWeight(x.t))[0];
    return page({ kind: 'text', words: use.map((x, i) => ({ text: (i ? x.t : cap(x.t)) + (x.p === '?' ? '?' : ''), at: x.s, ...(x === key && { key: true as const }) })), ...(tone && { tone }) });
  };
  /** A stretch no rule knows: a drawing of the thing it names, an exact clip, an icon, or the speaker with the key words. */
  const plain = (ws: Tok[], hook: boolean) => {
    const g0 = gist(ws, 4), cm = ws.findIndex((x) => /[,;:]/.test(x.p)), g1 = g0.length < 2 && cm >= 0 ? gist(ws.slice(cm + 1), 4) : [], g = g1.length > 1 ? g1 : g0, part = ws.findIndex((x, i) => SERIES.test(x.low) && (/^\d+$/.test(ws[i + 1]?.low ?? '') || (/^(one|two|three|four|five)$/.test(ws[i + 1]?.low ?? '') && !!ws[i + 1].p)));
    const tag = part >= 0 ? { tag: { text: cap(say(ws.slice(part, part + 2))), at: ws[part].s } } : {};
    if (hook || tag.tag) { const body = part > 0 ? ws.slice(0, part) : part === 0 ? [] : ws, lead = say(body).toLowerCase().match(/^did you know,?( if| that)?( there's an? \w+ where)?( you can)?/)?.[0].split(' ').length ?? 0, stop = body.findIndex((x, i) => i >= lead + 3 && /[,.?!:;]/.test(x.p)), l = lines(body.length - lead > 1 ? body.slice(lead, Math.min(lead + 10, stop < 0 ? Infinity : stop + 1)) : body.slice(lead > 3 ? 3 : 0), 3); return add(ws[0], { on: 'face', zoom: hook ? 1 : zoom(), ...(l.length && { title: { lines: l } }), ...tag }); }
    const line = ws.map((x) => x.low).join(' '), tone = BAD.test(line) ? 'bad' as const : GOOD.test(line) ? 'good' as const : undefined;
    const told = /^(picture|imagine)$/.test(ws[0].low) && !mockFor(say(ws.slice(1)));
    if ((tone || told) && ws.at(-1)!.e - ws[0].s > 1.2) { const x = type(ws, tone); if (x) return add(ws[0], x); }
    const see = /^(picture|image)$/.test(ws[0].low) && DET.has(ws[1]?.low ?? ''); // "Picture a giant cube": an order, not a photo
    const what = mockFor(say(see ? ws.slice(1) : ws), drawn.slice(-3)), ic = g.length ? iconOf(g, icons.slice(-3).map(objOf)) : undefined, no = ws.some((x) => NOT.test(x.low));
    if ((pages < pace.pages || (what && see)) && !no) {
      if (what) drawn.push(what);
      if (what) return add(ws[0], page({ kind: 'mock', what, text: cap(say(see ? gist(ws.slice(1), 4) : thing(ws, what))), at: ws[0].s }));
      if (ic && g.length > 1) {
        // the whole thought when it is short enough; the same icon twice in a few scenes gives way to big type
        const from = ws.indexOf(g[0]), mark = ws.findIndex((x, i) => i >= from && /[,.?!:;]/.test(x.p)); let to = mark < 0 ? ws.length : mark + 1; while (to > from + 1 && !strong(ws[to - 1])) to--;
        const text = to - from <= 9 && to - from >= g.length ? ws.slice(from, to) : g, again = icons.slice(-3).map(objOf).includes(objOf(ic)) ? type(ws) : null; icons.push(ic);
        return add(ws[0], again ?? page({ kind: 'idea', icon: ic, text: cap(say(text)), at: g[0].s }));
      }
    }
    const q = ws.at(-1)!.p === '?' ? ws.slice(ws.findIndex((x) => !/^(now|so|but|and|then)$/.test(x.low))) : [], best = q.length > 2 && q.length <= 9 ? q : g.length ? whole(ws, punch(ws, g)) : [];
    // two plain speaker shots in a row would stall: the second line goes up as big type
    const big = scenes.length > 1 && scenes.at(-1)!.on === 'face' && ws.at(-1)!.e - ws[0].s > 1.4 && ws.filter(strong).length > 1 ? type(ws) : null; if (big) return add(ws[0], big);
    add(ws[0], { on: 'face', zoom: zoom(), ...(best.length && { title: { pos: 'middle', lines: lines(best, 3) } }) });
  };
  const points = sents.filter((x) => ORDINAL.test(x[0]?.low ?? '') && x.length > 3).map((x) => ({ x, text: cap(say(name(gist(x.slice(1).filter((y, i) => i > 1 || !/^(i|we|you|just|then)$/.test(y.low)), 5), 5, true))) }));
  sents.filter((s) => s.length).forEach((w, n) => {
    const point = points.length >= 2 ? points.findIndex((p) => p.x === w) : -1; // "First… Second… Third…": one list that grows
    if (n && point >= 0) { const shown2 = points.slice(Math.max(0, point - 4), point + 1); return add(w[0], page({ kind: 'steps', items: shown2.map((p, i) => ({ text: p.text, at: i === shown2.length - 1 ? w[Math.min(1, w.length - 1)].s : w[0].s - 0.08 })), head: '' })); }
    const hits: Hit[] = []; for (const h of read(w, app).sort((a, b) => b.rank - a.rank || a.i - b.i)) if (!hits.some((x) => h.i < x.j && h.j > x.i)) hits.push(h);
    hits.sort((a, b) => a.i - b.i);
    let at = 0; // a long first line: he opens it, then the rest is shown
    const dur = (a: number, b: number) => (b > a ? w[b - 1].e - w[a].s : 0);
    for (const h of hits) {
      const open = n === 0 && at === 0 && h.rank < 100; // the first words are always his, with a title
      if (open && h.rank < 95 && dur(0, h.i) < 0.9) continue; // a graphic in the first second would hide him
      if (open && dur(0, h.i) < 0.9) { if (h.j < w.length && dur(0, h.j) < 2.2) continue; if (dur(0, h.i) < 0.4) { const cut = Math.max(1, w.findIndex((x) => x.e - w[0].s > 1)); if (cut >= h.j) continue; } }
      if (dur(at, h.i) >= (open ? 0.9 : MIN + 0.1) && (open || w.slice(at, h.i).filter(strong).length > 1)) { pieces(w.slice(at, h.i)).forEach((q, k) => plain(q, open && k === 0)); at = h.i; }
      add(w[at], h.scene(w[at].s)); at = h.j;
    }
    if (n === 0 && at === 0 && dur(0, w.length) > 4.6) { const k = w.findIndex((x, i) => x.e - w[0].s > (x.p ? 1.8 : 2.6) && i < w.length - 1 && (/^(that|where|which|and|even|so|because|with|to|for)$/.test(w[i + 1]?.low ?? '') || /[,;:]/.test(x.p))); if (k > 0 && dur(k + 1, w.length) > 1.4) { plain(w.slice(0, k + 1), true); at = k + 1; } }
    if (at < w.length) { if (!scenes.length || dur(at, w.length) >= MIN || at === 0) pieces(w.slice(at)).forEach((q, k) => plain(q, n === 0 && at === 0 && k === 0)); }
  });
  // a scene too short to read joins the one before it
  const end = r2(srcDur), keep: Scene[] = [];
  scenes.forEach((s, i) => { const stop = scenes[i + 1]?.start ?? end; if (keep.length && stop - s.start < 0.85) return; if (!keep.length || s.start > keep.at(-1)!.start) keep.push(s); });
  const all = calm(fill(keep, T, zoom), end, T.map((x, i) => ({ s: x.s, clause: i > 0 && /[.?!;:]/.test(T[i - 1].p) })) /* a sentence starts here; a list's commas don't count */, clock).map((s) => (s.on === 'page' && s.graphic ? early(s, s) : s)); // lengths as they play, after the pauses are cut; a graphic's first item is there from its first frame
  const cut = onPauses(halves(all, T, end, clock, pace.longest, (ws, was) => { const line = type(ws); return was.on === 'page' || ws.at(-1) === T.at(-1) || !line ? { on: 'face', zoom: zoom(), ...titled(ws) } : line; }), T, end, clock);
  const fin = cut.at(-1); if (fin?.graphic?.kind === 'text' && !fin.graphic.tone && cut.length > 1) { const t = titled(T.filter((x) => x.s >= fin.start - 0.1)); if (t.title) cut[cut.length - 1] = { start: fin.start, on: 'face', zoom: zoom(), ...t }; } // he has the last word
  charts(cut);
  for (const c of placeClips(cut, o.clips ?? [], end, clock)) clips[c.name] = c;
  return { name: 'Smart AI edit', by: 'smart', pages: pace.pages, clips, ...finish(cut, T, end, o.effects) };
}
/**
 * Figures of one kind, scene after scene, each with its own name: one chart that grows a column with each figure, in place of one counter after another.
 * Not for a series of the same thing (its names would repeat), and not when one column would be too small to see.
 */
export function charts(cut: Scene[]): void {
  type Count = Extract<Graphic, { kind: 'count' }>; const one = (s?: Scene): Count | null => (s?.graphic?.kind === 'count' && !s.graphic.of && !s.graphic.timer && !s.graphic.way && s.graphic.from == null && s.graphic.label && s.graphic.value > 0 ? s.graphic : null);
  for (let i = 0; i < cut.length; i++) {
    const a = one(cut[i]); if (!a) continue; const at = [i], run = [a]; // the next figure may have one scene before it that leads in ("OpenAI's GPT scored…")
    for (let j = i + 1, gap = 0; j < cut.length && run.length < 4 && gap < 2; j++) { const b = one(cut[j]); if (b && b.pre === a.pre && b.post === a.post) { at.push(j); run.push(b); gap = 0; } else if (cut[j].graphic?.kind === 'count') break; else gap++; }
    const v = run.map((x) => x.value); if (run.length > 1 && new Set(run.map((x) => x.label.toLowerCase())).size === run.length && Math.min(...v) / Math.max(...v) > 0.04)
      run.forEach((x, k) => { const s = cut[at[k]]; s.graphic = { kind: 'bars', ...(a.pre && { pre: a.pre }), ...(a.post && { post: a.post }), items: run.slice(0, k + 1).map((y, q) => ({ text: y.label, value: y.value, at: q < k ? s.start : x.at, of: run.length })) }; });
    i = at.at(-1)!;
  }
}
/** The last step for every generated plan: nothing lands too late to be read, every moment is inside its scene, the words are ready for a recipe's type, and the sounds sit on the moments. */
export function finish(cut: Scene[], T: Tok[], end: number, effects?: boolean): Pick<Plan, 'look' | 'end' | 'scenes' | 'sounds' | 'pics' | 'files'> {
  cut.forEach((s, i) => { const stop = cut[i + 1]?.start ?? end; seen(s, stop); fit(s, s.start, stop); if (s.title || s.graphic?.kind === 'text') s.said = saidOf(T.filter((x) => x.s >= s.start - 0.1 && x.s < stop - 0.1)); fit(s.said, s.start, stop); });
  return { look: 'pack', end, scenes: cut, sounds: effects === false ? [] : sounds(cut), pics: {}, files: {} };
}
/** The speaker's title for some words: their own clause when it is short, else the hardest ones. */
export const titled = (ws: Tok[]): Partial<Scene> => { const from = last(ws.slice(0, -1), (x) => /[.?!]/.test(x.p)) + 1, q = ws.at(-1)?.p === '?' && ws.length - from > 2 && ws.length - from <= 9; if (q) return { title: { pos: 'middle', lines: lines(ws.slice(from), 3) } }; const g = whole(ws, punch(ws, gist(ws, 4))); return g.length > 1 ? { title: { pos: 'middle', lines: lines(g, 3) } } : {}; };
/** What is said, in groups of up to seven words: a new group at a clause, or at a joining word once there are five. No group of one is left over. */
function saidOf(ws: Tok[]): TypeWord[] {
  const cuts = new Set<number>(); let n = 0;
  ws.forEach((x, i) => { if (n >= 7 || (n >= 3 && ws[i - 1].p) || (n >= 5 && /^(and|but|so|which|because|that|then|who|where|when|to|for|with|if|of|in|on)$/.test(x.low))) { if (ws.length - i > 1) { cuts.add(i); n = 0; } } n++; });
  return ws.map((x, i) => ({ text: x.t + (x.p === '?' ? '?' : ''), at: x.s, ...(cuts.has(i) && { cut: true as const }) }));
}
/** When the last thing of a scene has landed. */
const landed = (s: Scene): number => { const g = s.graphic; if (!g) return Math.max(s.start, ...(s.title?.lines.map((l) => l.at) ?? [])); return 'items' in g ? Math.max(...g.items.map((c) => c.at)) : g.kind === 'text' || g.kind === 'chat' ? g.words.at(-1)!.at : g.kind === 'count' ? g.to : g.kind === 'flow' || (g.kind === 'versus' && g.b) ? g.b!.at : g.kind === 'versus' ? g.strike ?? g.a.at : g.kind === 'search' ? g.send + 0.6 : g.kind === 'site' ? s.start + 1.6 : g.at + 0.6; };
/**
 * No long still: a shot over the limit gives its second half to a new one, cut where a clause or a joining word starts (else at a breath), nearest the
 * middle. Both halves keep the shortest length, and everything the first one shows has landed before the cut.
 */
function halves(list: Scene[], T: Tok[], end: number, clock: (t: number) => number, longest: number, next: (ws: Tok[], was: Scene) => Partial<Scene>): Scene[] {
  const out = [...list], fin = clock(end);
  for (let i = 0, guard = 0; i < out.length && guard < 300; guard++) {
    const s = out[i], stop = out[i + 1]?.start ?? end, a = clock(s.start), len = clock(stop) - a, him = s.on === 'face' && !s.tag, busy = him ? a : clock(landed(s)) + 0.8; // his own title is written again for each half
    if (s.comment || s.phone || s.kept || len <= longest + 0.2) { i++; continue; }
    const first = a < 0.1 ? HOLD.edge : HOLD.mid, after = clock(stop) > fin - 0.1 ? HOLD.edge : HOLD.mid;
    const spots = T.map((x, k) => ({ x, k, t: clock(x.s - 0.08), p: T[k - 1] })).filter((q) => q.p && q.x.s > s.start && q.x.s < stop && q.t - a >= first && clock(stop) - q.t >= after && q.t >= busy)
      .map((q) => ({ ...q, cost: Math.abs(q.t - a - len / 2) + (q.p.p ? 0 : q.x.s - q.p.e >= 0.12 ? 0.3 : /^(and|but|so|which|because|that|then|who|where|when|if)$/.test(q.x.low) ? 0.9 : 3) }));
    const best = spots.sort((p, q) => p.cost - q.cost)[0]; if (!best) { i++; continue; }
    const ws = T.slice(best.k).filter((x) => x.s < stop), half = next(ws, s); if (i === out.length - 1 && !half.title) { i++; continue; } // the last line always has its title
    if (him) out[i] = { ...s, title: undefined, ...titled(T.filter((x) => x.s >= s.start - 0.1 && x.s < best.x.s)) };
    out.splice(i + 1, 0, { start: r2(best.x.s - 0.08), on: 'face', ...half } as Scene);
    if (len / 2 <= longest) i++;
  }
  return out;
}
/** A new phrase starts at word k: after a mark, a breath, or a pause that was cut out. */
export const breaks = (T: Tok[], k: number, clock: (t: number) => number): boolean => !!T[k - 1].p || T[k].s - T[k - 1].e >= 0.12 || clock(T[k].s) - clock(T[k - 1].e) < T[k].s - T[k - 1].e - 0.02;
/** Core rule: a shot changes on a pause or at a clause, not in the middle of a phrase. A change that doesn't moves to the nearest place that is one, as long as both shots keep their length and what they show. */
function onPauses(list: Scene[], T: Tok[], end: number, clock: (t: number) => number): Scene[] {
  const out = [...list], spots = T.flatMap((x, k) => (k && breaks(T, k, clock) ? [r2(x.s - 0.08)] : []));
  for (let i = 1; i < out.length; i++) {
    const s = out[i], prev = out[i - 1], stop = out[i + 1]?.start ?? end; if (s.phone || s.comment || s.kept || spots.some((t) => Math.abs(t - s.start) < 0.06)) continue;
    const g = s.graphic, second = g && ('items' in g ? g.items[1]?.at : g.kind === 'text' || g.kind === 'chat' ? g.words[2]?.at : 'at' in g ? g.at + 0.5 : undefined);
    const ok = spots.filter((t) => Math.abs(t - s.start) <= 1.3 && clock(t) - clock(prev.start) >= (i === 1 ? HOLD.edge : HOLD.mid) * 0.9 && clock(stop) - clock(t) >= (i === out.length - 1 ? HOLD.edge : HOLD.mid) * 0.9 && (t > s.start ? t <= (second ?? Infinity) : t >= landed(prev) + (prev.graphic ? 0.5 : -9)));
    const to = ok.sort((a, b) => Math.abs(a - s.start) - Math.abs(b - s.start))[0]; if (to == null) continue;
    const retitle = (x: Scene, a: number, b: number): Scene => (x.on === 'face' && !x.tag && x.title ? { ...x, title: titled(T.filter((w) => w.s >= a - 0.05 && w.s < b - 0.05)).title ?? undefined } : x);
    out[i] = retitle(g ? early(s, { ...prev, title: undefined, start: to }) : { ...s, start: to }, to, stop); out[i - 1] = retitle(prev, prev.start, to);
  }
  return out;
}
/** Library clips: best match first, at most one every 8 seconds and a fifth of the video, 1.8 to 4.6 s long, never on the opening or the last line. */
function placeClips(list: Scene[], hits: ClipHit[], end: number, clock: (t: number) => number): LibRow[] {
  const put: { at: number; row: LibRow }[] = [], total = clock(end); let time = 0;
  for (const h of [...hits].sort((a, b) => b.score - a.score)) {
    const mid = (h.s + h.e) / 2, i = list.findIndex((s, k) => mid >= s.start && mid < (list[k + 1]?.start ?? end)), s = list[i]; if (i < 1 || i === list.length - 1) continue;
    const stop = list[i + 1].start, a = clock(s.start), len = clock(stop) - a, over = Math.min(stop, h.e) - Math.max(s.start, h.s);
    if (s.comment || s.phone || s.tag || s.on === 'clip' || (s.graphic && !['idea', 'text', 'mock'].includes(s.graphic.kind)) || over < 0.6 * (stop - s.start) || len < 1.8 || len > 4.6 || time + len > total / 5) continue;
    if (put.some((p) => Math.abs(p.at - a) < 8 || p.row.id === h.row.id)) continue;
    list[i] = { start: s.start, on: 'clip', clip: h.row.name }; put.push({ at: a, row: h.row }); time += len;
  }
  return put.map((p) => p.row);
}
/** The words' own clause says not / never / isn't, and they leave it out: they would claim the opposite. */
function denied(ws: Tok[], a: number, b: number): boolean {
  let i = a, j = b; while (i > 0 && !ws[i - 1].p) i--; while (j < ws.length && !ws[j - 1].p) j++;
  return ws.slice(i, j).some((x) => NOT.test(x.low)) && !ws.slice(a, b).some((x) => NOT.test(x.low));
}
/** The 2 to 4 words of a line that hit hardest: heavy words, close to where a clause ends. */
function punch(ws: Tok[], other: Tok[]): Tok[] {
  let best = other, top = -Infinity; const lastMark = last(ws.slice(0, -1), (x) => !!x.p);
  for (let a = 0; a < ws.length; a++) for (let n = 2; n <= (NOT.test(ws[a].low) ? 5 : 4) && a + n <= ws.length; n++) {
    const g = ws.slice(a, a + n); if (g.slice(0, -1).some((x) => x.p)) break;
    if (!(strong(g[0]) || NOT.test(g[0].low)) || !strong(g.at(-1)!)) continue;
    const s = g.reduce((v, x) => v + (strong(x) ? Math.max(1, wordWeight(x.t, { start: true })) : NOT.test(x.low) ? 4 : -1), 0) / Math.sqrt(n) + (g.at(-1)!.p ? 3 : 0) + (a > lastMark ? 1.5 : 0) - (denied(ws, a, a + n) ? 30 : 0);
    if (s > top) { top = s; best = g; }
  }
  if (best.some((x) => NOT.test(x.low)) && !best.at(-1)!.p) { const e = ws.indexOf(best.at(-1)!) + 1; let j = e; while (j < ws.length && !ws[j - 1].p) j++; if (j - e <= 3) best = ws.slice(ws.indexOf(best[0]), j); } // "did not earn more" is not "not earn"
  return !best.length || denied(ws, ws.indexOf(best[0]), ws.indexOf(best[0]) + best.length) ? [] : best; // no title beats a false one
}
/** When a graphic first has something on it: an empty phone or an empty list before that is a blank screen. */
function shown(s: Scene): number {
  const g = s.graphic;
  if (s.phone) return s.phone.hello ? s.start : s.phone.type?.[0]?.at ?? s.start;
  if (g?.kind === 'text') return g.words[0].at;
  if (g?.kind === 'chat') return s.start; // the three dots are there first
  return g && 'items' in g && (g.kind !== 'checks' || g.items.length > 1) ? g.items[0].at : s.start;
}
/** The speaker fills the blank: he says the words before a graphic starts, and it comes in on its own first word. */
function fill(list: Scene[], T: Tok[], zoom: () => number): Scene[] {
  return list.flatMap((s, i) => {
    const at = r2(shown(s) - 0.12); if (i === 0 || at - s.start < 1) return [s];
    const ws = T.filter((x) => x.s >= s.start - 0.05 && x.s < at - 0.05), g = whole(ws, punch(ws, gist(ws, 4)));
    return [{ start: s.start, on: 'face' as const, zoom: zoom(), ...(g.length > 1 && { title: { pos: 'middle' as const, lines: lines(g, 3) } }) }, { ...s, start: at }];
  });
}
/** The hook (first seconds) and the call to action (last seconds) hold longer; the middle never cuts faster than this either. */
const HOLD = { edge: 2.4, mid: 2.0 };
/**
 * No quick shots: a scene shorter than its stretch's minimum joins a neighbour, and the stronger scene stays (a comment box or phone,
 * then a graphic, then a titled speaker, then him alone). A weaker short scene holds the one before it longer; a stronger one starts
 * the next scene early, and that scene's first item comes in at once, so the page is never empty. He always opens the video.
 */
function calm(list: Scene[], end: number, starts: { s: number; clause: boolean }[], clock: (t: number) => number = (t) => t): Scene[] {
  const weight = (s: Scene) => { const g = s.graphic; if (s.comment || s.phone) return 6; if (!g) return s.title ? 1.5 : 1; return ['count', 'versus', 'trend', 'flow', 'bars', 'chat', 'notify'].includes(g.kind) ? 5 : 'items' in g ? 4 : g.kind === 'text' ? 3 : 2; };
  const fin0 = clock(end), min = (s: Scene) => (clock(s.start) < Math.min(4, fin0 * 0.25) || clock(s.start) > fin0 - Math.min(10, fin0 * 0.3) ? HOLD.edge : HOLD.mid) * Math.min(1, fin0 / 30); // a short video's hook and ending are short too, and so are its scenes
  const clauseAt = (t: number) => t <= 0.01 || !!starts.find((x) => Math.abs(x.s - 0.08 - t) < 0.03)?.clause;
  const out = [...list], len = (k: number) => clock(out[k + 1]?.start ?? end) - clock(out[k].start);
  // one whole sentence or clause, a little under the minimum, stays: cutting into it would put its words under another picture
  const ends = (k: number) => k + 1 >= out.length || clauseAt(out[k + 1].start);
  // a whole sentence stays (cutting it would put its words under another picture), and so does the payoff graphic just before the closing line
  const whole = (k: number) => len(k) >= min(out[k]) * 0.8 && ends(k) && (clauseAt(out[k].start) || (!!out[k].graphic && k + 2 === out.length));
  const short = (k: number) => len(k) < min(out[k]) - 0.01 && !whole(k);
  for (let guard = 0; guard < 300; guard++) {
    const i = out.findIndex((_, k) => out.length > 1 && short(k));
    if (i < 0) break;
    const need = min(out[i]) - len(i), next = out[i + 1], prev = out[i - 1], last = out.length - 1;
    // 0. him twice in a row: one scene, so no line of his is cut in two
    if (!out[i].graphic && !out[i].comment && i > 0 && !prev.graphic && !prev.comment) { out.splice(i, 1); continue; }
    // 1. borrow: move a cut to just before a word, when the neighbour stays long enough; the closing line is never shortened
    // where a cut may go: just before a word, best of all where a clause begins (after a comma or a full stop), if one is near
    const fwd = next ? starts.filter((x) => x.s - 0.08 >= next.start + need - 0.001) : [], back = starts.filter((x) => x.s - 0.08 <= out[i].start - need + 0.001).reverse();
    const after = fwd.find((x) => x.clause && x.s - (fwd[0]?.s ?? 0) <= 0.7)?.s, before = back.find((x) => x.clause && (back[0]?.s ?? 0) - x.s <= 0.7)?.s; // a clause start, or no move
    if (next && i + 1 !== last && after != null && clock(out[i + 2]?.start ?? end) - clock(after - 0.08) >= min(next)) { out[i + 1] = { ...next, start: r2(after - 0.08) }; continue; }
    if (i > 0 && before != null && clock(before - 0.08) - clock(prev.start) >= min(prev)) { out[i] = early(out[i], { ...out[i], start: r2(before - 0.08) }); continue; }
    // 2. merge with a neighbour: a lead-in goes with the graphic after it, him with him, else the stronger scene stays
    let j: number;
    if (!out[i].graphic) j = i === 0 ? 1 : !prev.graphic ? i - 1 : next?.graphic && i + 1 !== last ? i + 1 : i - 1;
    else j = !next ? i - 1 : i === 0 ? 1 : len(i - 1) <= len(i + 1) ? i - 1 : i + 1;
    const [a, b] = j < i ? [j, i] : [i, j];
    const leadIn = a === i && !out[a].graphic && !!out[b].graphic;
    const keepB = a !== 0 && (b === last || leadIn || weight(out[b]) > weight(out[a])); // he always opens
    out.splice(a, 2, keepB ? early(out[b], out[a]) : out[a]);
  }
  const fin = out.at(-1); // the call to action: his last line, big and centred
  if (fin && fin.on === 'face' && fin.title && !fin.comment) out[out.length - 1] = { ...fin, title: { ...fin.title, pos: 'middle' } };
  return out;
}
/** A scene starting where an earlier one did: something of it is on screen from its first frame. A title it swallowed becomes a list's heading. */
export function early(s: Scene, from: Scene): Scene {
  const at = from.start + 0.1, g = s.graphic;
  const head = from.title && g && (g.kind === 'tiles' || g.kind === 'hub') && !g.head ? from.title.lines.map((l) => l.text).join(' ').toLowerCase().replace(/[,.:;]+$/, '').replace(/(\s+(is|are|the|a|an|of|to|and|that|be|was))+$/, '').replace(/^./, (c) => c.toUpperCase()) : undefined; // a lead-in heads its list without its last small words
  const lead = <T extends { at: number }>(c: T) => ({ ...c, at: Math.min(c.at, at) });
  const g2: Graphic | undefined = !g ? g : g.kind === 'text' ? { ...g, words: [lead(g.words[0]), ...g.words.slice(1)] } : g.kind === 'bars' ? { ...g, items: [lead(g.items[0]), ...g.items.slice(1)] } : 'items' in g && g.items.length ? { ...g, items: [lead(g.items[0]), ...g.items.slice(1)], ...(head && { head }) } : g.kind === 'count' ? { ...g, at: Math.min(g.at, at) } : g;
  return { ...s, start: from.start, ...(g2 && { graphic: g2 }), ...(s.title && !g && { title: { ...s.title, lines: [lead(s.title.lines[0]), ...s.title.lines.slice(1)] } }) };
}
/** A title of one word says little: the rest of its clause comes with it, or the words just before it. */
function whole(ws: Tok[], g: Tok[]): Tok[] {
  if (g.length !== 1) return g;
  const i = ws.indexOf(g[0]), after = ws.slice(i + 1).findIndex((x) => /[,.?!:;]/.test(x.p)), end = /[,.?!:;]/.test(g[0].p) ? i + 1 : after < 0 ? ws.length : i + 2 + after;
  if (end - i > 1 && end - i <= 7) { let e = end; while (e - i > 1 && !strong(ws[e - 1])) e--; if (e - i > 1) return ws.slice(i, e); }
  let a = i; while (a > 0 && i - a < 2 && !/[,.?!:;]/.test(ws[a - 1].p)) a--;
  while (a < i && /^(is|are|was|were|be|to|of|and|or|that|it|this)$/.test(ws[a].low)) a++;
  return ws.slice(a, i + 1);
}
/** A word at the very end of its scene would leave its graphic no time on screen, so the graphic leads the word a little. */
function seen(s: Scene, stop: number): void {
  const g = s.graphic, len = stop - s.start, by = (at: number, room: number) => Math.max(s.start + 0.1, Math.min(at, stop - room));
  for (const l of s.title?.lines ?? []) { l.at = by(l.at, 0.8); if (l.mark != null) l.mark = Math.max(l.at + 0.15, by(l.mark, 0.55)); }
  if (!g) return;
  if (g.kind === 'text' || g.kind === 'chat') { g.words.forEach((x, i) => { x.at = by(x.at, 0.45 + (g.words.length - 1 - i) * 0.07); }); return; }
  if (g.kind === 'search') { g.send = by(g.send, 0.95); g.type.at = Math.min(g.type.at, g.send - 0.35); g.type.to = Math.min(g.type.to, g.send - 0.05); }
  else if (g.kind === 'site') { g.url.at = s.start + 0.12; g.url.to = s.start + Math.min(0.9, len * 0.4); }
  else if (g.kind === 'count') { g.at = by(g.at, 1.1); g.to = Math.min(stop - 0.3, g.at + Math.max(0.6, g.to - g.at)); }
  else if (g.kind === 'versus') { g.a.at = by(g.a.at, 1.2); if (g.b) g.b.at = by(g.b.at, 0.9); if (g.strike != null) g.strike = by(g.strike, 0.7); }
  else if (g.kind === 'flow') { g.a.at = by(g.a.at, 1.6); g.b.at = Math.min(by(g.b.at, 1.2), Math.max(s.start, Math.min(g.a.at, s.start + 0.15)) + 1); } // the lower half never waits empty
  else if ('items' in g) g.items.forEach((c, i) => { c.at = by(c.at, 0.55 + (g.items.length - 1 - i) * 0.12); });
  else g.at = by(g.at, 0.8);
}
/** Every moment stays inside its scene. */
function fit(x: unknown, a: number, b: number): void {
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) if (['at', 'to', 'mark', 'strike', 'send', 'tap'].includes(k) && typeof v === 'number') (x as Record<string, number>)[k] = r2(Math.min(b, Math.max(a, v))); else fit(v, a, b);
}
/** Built-in sounds on the moments something lands: page turns, items, sends. Never two within 0.18 s. */
function sounds(scenes: Scene[]): PlanSound[] {
  const all: PlanSound[] = scenes.flatMap((s, i): PlanSound[] => {
    const g = s.graphic, t = s.start, pop = (at: number, vol = 0.6): PlanSound => ({ at, fx: 'pop', vol }), click = (at: number): PlanSound => ({ at, fx: 'click', vol: 0.8 });
    return [...(i && s.on !== 'face' ? [{ at: r2(t + 0.02), fx: 'whoosh' as const, vol: 0.5 }] : []), ...(s.phone?.send ? [click(s.phone.send)] : []), ...(s.phone?.tap ? [click(s.phone.tap)] : []), ...(s.comment ? [click(s.comment.send)] : []), ...(s.notes ?? []).map((q) => pop(q.at)),
      ...(g && 'items' in g ? g.items.map((q) => pop(q.at)) : g?.kind === 'search' ? [click(g.send)] : g?.kind === 'count' ? [pop(g.to, 0.8)] : g?.kind === 'flow' ? [pop(g.b.at, 0.8)] : g?.kind === 'versus' ? [click(g.strike ?? g.b!.at)] : g?.kind === 'text' ? g.words.filter((q) => q.key).map((q) => pop(q.at, 0.8)) : [])];
  }).sort((a, b) => a.at - b.at);
  return all.filter((s, i) => i === 0 || s.at - all[i - 1].at > 0.18);
}
