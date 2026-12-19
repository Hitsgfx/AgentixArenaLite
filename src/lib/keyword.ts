// Which word of a line deserves to be big. One rule for titles, captions and kinetic type. Pure.

/** Everyday verbs, describing words and fillers: real words, but rarely what a line is about. */
const WEAK = new Set(('understand understood prefer turn turns turned turning give gives giving given make makes making made take takes taking took keep keeps keeping use uses used using want wants need needs needed '
  + 'find finds found start starts started stop stops show shows showed tell tells told say says said ask asks come comes coming goes gone went look looks looking feel feels feeling seem seems become becomes '
  + 'try tries tried trying work works working help helps helped helping change changes changed happen happens happened think thinking thought believe guess learn read reread reading rereading write '
  + 'good better best great amazing awesome simple easy hard different same colorful beautiful clean clear big bigger small huge little long short fast faster quick quickly new real true whole entire exact exactly '
  + 'something anything everything nothing someone anyone everyone somewhere always never often already still maybe probably basically literally honestly instead without within between through around '
  + 'today tomorrow yesterday while though although because people person stuff kind sort side bit lot lots').split(' '));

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
/** True when a bare number is a label, a year or a product version, so it must not become a big statistic. */
export function labelNumber(prev: string | undefined, raw: string, prevStarts: boolean): boolean {
  const n = raw.replace(/^[^\p{L}\p{N}$₹]+|[^\p{L}\p{N}%]+$/gu, '');
  if (!/^\d+$/.test(n)) return false; // $, %, k, decimals and separators are always figures
  return SERIES.test(prev ?? '') || (!!prev && !prevStarts && /^\p{Lu}/u.test(prev)) || /^(19|20)\d\d$/.test(n) || /[.?!]$/.test(raw.trim());
}
