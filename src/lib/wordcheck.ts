// Check words: finds words the transcription probably misheard, by rules and by comparing with the real script, and fixes them in the words
// themselves, so captions and graphics both follow. It only suggests; nothing changes until the user says so. Pure.
import type { Word } from './style.ts';
import type { Timeline } from './tracks.ts';

export interface Suspect { i: number; /** How many heard words it covers. */ n: number; heard: string; guess: string; why: string }

const bare = (w: string) => w.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']/gu, '');
const DIGIT: Record<string, string> = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', fifteen: '15', twenty: '20', thirty: '30', fifty: '50', hundred: '100' };
const norm = (w: string) => { const b = bare(w); return DIGIT[b] ?? b; };

/** Words that sound alike. heard is suspicious only when the script is about the words in near. */
const SOUNDS: [string, string, string][] = [
  ['seating', 'seeding', 'farm farming plant plants crop crops grow growing soil garden harvest greens lettuce'], ['seeded', 'seated', 'table chair restaurant guests'],
  ['flower', 'flour', 'bake baking dough bread cake oven recipe cup butter sugar'], ['flour', 'flower', 'garden petals bouquet bloom vase'],
  ['week', 'weak', 'muscle muscles strong stronger strength knees core'], ['weak', 'week', 'monday friday month months days schedule every per next last'],
  ['claud', 'Claude', 'ai chatgpt prompt gpt gemini anthropic chat'], ['clod', 'Claude', 'ai chatgpt prompt gpt gemini anthropic chat'], ['cloud', 'Claude', 'chatgpt gpt gemini anthropic prompt'],
  ['jim', 'gym', 'workout muscle training squat lift weights fitness'], ['way', 'whey', 'protein shake scoop muscle creatine'], ['wait', 'weight', 'lose kilos pounds fat diet muscle squat'],
  ['meet', 'meat', 'cook beef chicken grill steak pan'], ['meat', 'meet', 'team client customer call calendar'], ['stake', 'steak', 'cook beef grill pan butter medium'],
  ['site', 'sight', 'eyes vision glasses'], ['sight', 'site', 'web website page google browser link'], ['brake', 'break', 'rest coffee record habit'], ['break', 'brake', 'car wheel pedal drive'],
  ['coarse', 'course', 'online students lesson teach learn module'], ['serial', 'cereal', 'breakfast milk bowl'], ['route', 'root', 'plant tree soil cause'], ['plain', 'plane', 'flight airport pilot fly ticket'],
  ['reel', 'real', 'estate'], ['real', 'reel', 'instagram reels views tiktok shorts'], ['add', 'ad', 'facebook campaign budget clicks sponsored creative'], ['adds', 'ads', 'facebook campaign budget clicks sponsored run'],
  ['prophet', 'profit', 'business revenue sales margin money'], ['profits', 'prophets', 'bible church'], ['lone', 'loan', 'bank mortgage interest debt'], ['tacks', 'tax', 'income irs return pay money'], ['attacks', 'a tax', 'irs deduction return'],
  ['bear', 'bare', 'skin feet'], ['bare', 'bear', 'market stocks bull'], ['bored', 'board', 'directors chess surf whiteboard'], ['sell', 'cell', 'phone biology'], ['heel', 'heal', 'wound injury recover recovery'],
  ['pore', 'pour', 'glass water cup pan batter'], ['principle', 'principal', 'loan mortgage interest'], ['sale', 'sail', 'boat wind ocean'], ['sail', 'sale', 'buy price discount store'], ['died', 'dyed', 'hair fabric color colour'], ['aunt', 'ant', 'insect colony'],
  ['male', 'mail', 'inbox letter post'], ['peace', 'piece', 'cake puzzle of'], ['whole sale', 'wholesale', 'buy price supplier stock'], ['sweet', 'suite', 'hotel office'],
];

/** Letters to change between two words (swaps count as one). */
function apart(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]); for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); }
  return d[a.length][b.length];
}
const root = (w: string) => w.replace(/(ing|ed|er|ers|es|s|ly|d)$/, '');

/** Words that do not fit: a sound-alike of a word this subject uses, a near miss of a word said more often, or the same word twice. */
export function suspects(words: Word[]): Suspect[] {
  const w = words.map((x) => bare(x.w)), count = new Map<string, number>(); w.forEach((x) => count.set(x, (count.get(x) ?? 0) + 1));
  const out: Suspect[] = [], said = words.map((x) => x.w.trim());
  const names = new Set(w.filter((_, i) => i > 0 && /^\p{Lu}/u.test(said[i]) && !/[.?!]$/.test(said[i - 1]))); // capital letter in mid-sentence
  w.forEach((x, i) => {
    if (!x) return;
    if (x === w[i - 1] && x.length > 1 && !/^(very|really|no|so|had|that|bye|ha|many|more|go)$/.test(x) && !/[.?!,]$/.test(said[i - 1])) { out.push({ i, n: 1, heard: said[i], guess: '', why: 'Said twice in a row' }); return; }
    for (const [heard, right, near] of SOUNDS) {
      const n = heard.split(' ').length; if (heard !== w.slice(i, i + n).join(' ') || count.get(right.toLowerCase())! >= 1 && heard !== 'cloud' && n === 1 && count.get(x)! > 2) continue;
      const fit = near.split(' ').filter((q) => count.has(q)), close = fit.some((q) => w.slice(Math.max(0, i - 8), i + 9).includes(q));
      if (fit.length >= 2 || close) { out.push({ i, n, heard: said.slice(i, i + n).join(' '), guess: /^\p{Lu}/u.test(said[i]) ? right[0].toUpperCase() + right.slice(1) : right, why: `Sounds like "${right}", and this is about ${fit.slice(0, 2).join(' and ')}` }); return; }
    }
    // Only a word written like a name can be a misheard name: "whose" is not "Whole" Foods.
    if (x.length >= 5 && /^\p{Lu}/u.test(said[i]) && i > 0 && !/[.?!]$/.test(said[i - 1]) && count.get(x) === 1) for (const [y, c] of count) if (c >= 2 && names.has(y) && !x.includes("'") && y.length >= 5 && y !== x && root(y) !== root(x) && !y.startsWith(x) && !x.startsWith(y) && apart(x, y) <= (x.length >= 8 ? 2 : 1)) { out.push({ i, n: 1, heard: said[i], guess: said[w.indexOf(y)].replace(/[^\p{L}\p{N}]+$/u, ''), why: `Nearly the same as the name "${said[w.indexOf(y)].replace(/[^\p{L}\p{N}]+$/u, '')}"` }); return; }
  });
  return out;
}

/** Where the transcript and the real script differ. null: this script is for another video. Extra or missing lines are left alone. */
export function compareScript(words: Word[], script: string): Suspect[] | null {
  const b = script.split(/\s+/).map((t) => t.replace(/^[^\p{L}\p{N}$₹/]+/u, '')).filter((t) => bare(t)), A = words.map((x) => norm(x.w)), B = b.map(norm), n = A.length, m = B.length;
  if (!n || !m) return null;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)); // the longest run of words both have, in order
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  if (L[0][0] < Math.min(n, m) * 0.4) return null;
  const out: Suspect[] = [], said = words.map((x) => x.w.trim()), plain = (t: string) => t.replace(/[^\p{L}\p{N}%]+$/u, '');
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && A[i] === B[j]) { const h = plain(said[i]), s = plain(b[j]); if (h !== s && /\p{Ll}\p{Lu}/u.test(s)) out.push({ i, n: 1, heard: said[i], guess: s, why: 'Written this way in your script' }); i++; j++; continue; }
    const i0 = i, j0 = j; while ((i < n || j < m) && !(i < n && j < m && A[i] === B[j])) { if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) i++; else j++; }
    const h = said.slice(i0, i), s = b.slice(j0, j); if (h.length && s.length && h.length <= 4 && s.length <= 4) out.push({ i: i0, n: h.length, heard: h.join(' '), guess: plain(s.join(' ')), why: 'Different in your script' });
  }
  return out;
}

/** The words with n of them from i replaced. An empty text takes them out. The sentence's own punctuation stays. */
export function replaceWords(words: Word[], i: number, n: number, text: string): Word[] {
  const old = words.slice(i, i + n); if (!old.length) return words;
  const parts = text.trim().split(/\s+/).filter(Boolean), mark = old.at(-1)!.w.trim().match(/[,.?!:;]+["”’]?$/)?.[0] ?? '', lead = old[0].w.match(/^\s*/)![0];
  if (!parts.length) { const prev = words[i - 1]; return [...words.slice(0, i - 1), ...(prev ? [{ ...prev, w: prev.w.trimEnd().replace(/[,.?!:;]+$/, '') + (mark || prev.w.trim().match(/[,.?!:;]+$/)?.[0] || '') }] : []), ...words.slice(i + n)]; }
  if (mark && !/[,.?!:;]["”’]?$/.test(parts.at(-1)!)) parts[parts.length - 1] += mark;
  const s = old[0].s, e = old.at(-1)!.e, step = (e - s) / parts.length;
  const repl = parts.map((w, k): Word => (parts.length === old.length ? { ...old[k], w: lead + w } : { w: lead + w, s: s + k * step, e: s + (k + 1) * step - 0.01 }));
  return [...words.slice(0, i), ...repl, ...words.slice(i + n)];
}

/** How many heard words one shown caption word stands for: "/mindmap" is "slash" + "mindmap", "pesticide-free", "5.6" and "100,000" are two as well. */
export function spanOf(words: Word[], i: number, shown: string): number {
  let n = shown.trim().startsWith('/') && bare(words[i]?.w ?? '') === 'slash' ? 2 : 1;
  while (/^([-.][a-z]{2,}|\.\d|,\d{3}(?!\d))/i.test(words[i + n]?.w.trim() ?? '') && bare(shown).includes(bare(words[i + n].w))) n++;
  return n;
}

/** Hand-made captions keep their own copy of the words: the same fix in them. */
export function fixItems(tl: Timeline, before: Word[], after: Word[]): Timeline {
  if (before.length !== after.length) return tl;
  const changed = before.flatMap((w, k) => (w.w === after[k].w ? [] : [[w, after[k]] as const])); if (!changed.length) return tl;
  return { ...tl, tracks: tl.tracks.map((t) => (t.kind !== 'caption' ? t : { ...t, items: t.items.map((it) => (!Array.isArray(it.props.words) ? it : { ...it, props: { ...it.props, words: (it.props.words as Word[]).map((w) => { const c = changed.find(([o]) => Math.abs(o.s - w.s) < 0.03 && bare(o.w) === bare(w.w)); return c ? { ...w, w: c[1].w } : w; }) } })) })) };
}

/** Shot changes made by hand are kept by word number ("w12"). When a fix joins or splits words, each moves to the word now at its time. */
export function moveEdits<T>(edits: Record<string, T>, before: Word[], after: Word[]): Record<string, T> {
  if (before.length === after.length) return edits;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(edits)) {
    const old = /^w\d+$/.test(k) ? before[+k.slice(1)] : undefined, at = old ? after.filter((w) => w.s <= old.s + 0.001).length - 1 : -1, to = at < 0 ? k : `w${at}`;
    out[to] ??= v;
  }
  return out;
}
