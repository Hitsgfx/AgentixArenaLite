// Which word of a line deserves to be big. One rule for titles, captions and kinetic type. Pure.

/** Everyday verbs, describing words and fillers: real words, but rarely what a line is about. */
const WEAK = new Set(('understand understood prefer turn turns turned turning give gives giving given make makes making made take takes taking took keep keeps keeping use uses used using want wants need needs needed '
  + 'find finds found start starts started stop stops show shows showed tell tells told say says said ask asks come comes coming goes gone went look looks looking feel feels feeling seem seems become becomes '
  + 'try tries tried trying work works working help helps helped helping change changes changed happen happens happened think thinking thought believe guess learn read reread reading rereading write '
  + 'good better best great amazing awesome simple easy hard different same colorful beautiful clean clear big bigger small huge little long short fast faster quick quickly new real true whole entire exact exactly '
  + 'something anything everything nothing someone anyone everyone somewhere always never often already still maybe probably basically literally honestly instead without within between through around '
  + 'even today tomorrow yesterday while though although because people person stuff kind sort side bit lot lots').split(' '));

/** Bigger = more worth showing. Names and numbers first, then plain nouns; a clause usually ends on its point. */
export function wordWeight(word: string, at: { start?: boolean; end?: boolean } = {}): number {
  const c = word.replace(/[^\p{L}\p{N}]/gu, ''), low = c.toLowerCase();
  let s = Math.min(c.length, 9);
  if (/\d/.test(c)) s += 6;
  if (/\p{Ll}\p{Lu}/u.test(c) || (!at.start && /^\p{Lu}/u.test(c))) s += 4;
  if (WEAK.has(low)) s -= 7;
  else if (c.length > 5 && /(ly|ing|ful)$/.test(low)) s -= 2;
  if (at.end) s += 2;
  return s;
}

/** Words that name a place in a series: "Part 1" or "step 2" is a label, not a figure. */
const SERIES = /^(part|step|tip|number|no|day|week|month|chapter|episode|ep|level|phase|version|rule|reason|way|page|season|lesson|module|round|act|scene|point|option|method|hack|trick|idea|mistake|question|section|stage)$/i;
/** Names that take a version even as the first word of a line, where a capital letter says nothing. */
const MODEL = /^(claude|opus|sonnet|haiku|fable|gemini|gemma|grok|llama|mistral|qwen|kimi|deepseek|midjourney|veo|sora|kling|seedance|runway|pixel|galaxy|windows|android)$/i;
/** True when a bare number is the version in a name: "Opus 5.6", "Gemini 4 Neon", "GPT 5". prevStarts: the name opens its sentence. */
export function versionNumber(prev: string | undefined, n: string, prevStarts: boolean): boolean {
  if (!prev || !/^\d{1,2}(\.\d+)*$/.test(n) || +n.split('.')[0] >= 20) return false;
  return MODEL.test(prev) || /^version$/i.test(prev) || /\p{Lu}.*\p{Lu}/u.test(prev) || (!prevStarts && /^\p{Lu}/u.test(prev));
}
/** True when a bare number is a label, a year or a product version, so it must not become a big statistic. */
export function labelNumber(prev: string | undefined, raw: string, prevStarts: boolean): boolean {
  const n = raw.replace(/^[^\p{L}\p{N}$₹]+|[^\p{L}\p{N}%]+$/gu, '');
  if (versionNumber(prev, n, prevStarts)) return true;
  if (!/^\d+$/.test(n)) return false; // $, %, k, decimals and separators are always figures
  return SERIES.test(prev ?? '') || (!!prev && !prevStarts && /^\p{Lu}/u.test(prev)) || /^(19|20)\d\d$/.test(n) || /[.?!]$/.test(raw.trim());
}

/** "say slash mind map" is a command and reads /mind map; "slash your costs" is a verb and stays. A command follows say / type / tell X…, or a pause after one. */
const SAYS = /^(say|says|saying|type|typing|tell|ask|enter|write|use|run|try|command|prompt|called|forward)$/, AFTER_VERB = /^(your|the|our|my|their|his|her|its|a|an|this|that|these|those|all|any|it|them|through|and|or|in|by)$/;
export function joinSlash<T extends { w: string; e: number }>(words: T[]): T[] {
  const low = (w?: T) => (w?.w ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), out: T[] = [];
  for (let i = 0; i < words.length; i++) {
    if (out.length && /^[-.][a-z]{2,}/i.test(words[i].w.trim()) && !/[.?!,]$/.test(out.at(-1)!.w.trim())) { const last = out.pop()!; out.push({ ...last, w: last.w.trimEnd() + words[i].w.trim(), e: words[i].e }); continue; } // "pesticide" "-free", "openarena" ".ai"
    if (out.length && /^(\.\d|,\d{3}(?!\d)|%)/.test(words[i].w.trim()) && /\d$/.test(out.at(-1)!.w.trim())) { const last = out.pop()!; out.push({ ...last, w: last.w.trimEnd() + words[i].w.trim(), e: words[i].e }); continue; } // "5" ".6", "100" ",000", "20" "%": the caption AI splits figures
    const w = words[i], next = words[i + 1], prev = words[i - 1];
    const near = words.slice(Math.max(0, i - 4), i), cue = near.some((x, k) => SAYS.test(low(x)) && !near.slice(k).some((y) => /[.?!]["”’]?$/.test(y.w.trim())));
    const told = /^(tell|ask)$/.test(low(words[i - 2])) && low(prev) !== 'to';
    if (low(w) === 'slash' && !/[.?!]$/.test(w.w.trim()) && next && !AFTER_VERB.test(low(next)) && prev && (SAYS.test(low(prev)) || told || (cue && /[,:;]["”’]?$/.test(prev.w.trim())))) {
      if (low(prev) === 'forward') out.pop();
      out.push({ ...w, w: '/' + next.w.trim().replace(/^[^\p{L}\p{N}]+/u, ''), e: next.e }); i++;
    } else out.push(w);
  }
  return out;
}

/** Little words that never stand for a line on their own. */
export const FILL = new Set('a an the and or but so to of in on at for with from into is are was were be been it its this that these those you your i my we our us me they them their he she his her will can could would should just then if as by do does did get got than still any each some how what when where which who why there here have has had not no even also too very really actually about up out only more most all now one ever let lets gonna going want like okay well because while before after many much tells tell exactly really'.split(' '));
