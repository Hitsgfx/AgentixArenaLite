// On-device auto B-roll: matches each beat's words to Drive clip names. No network; never Stock.
import type { LibRow } from './libindex.ts';
import type { NameFields } from './brollname.ts';
import type { Edit } from './style.ts';

export interface Placement { shotKey: string; start: number; end: number; rowId: string; score: number }
type Row = LibRow & { fields: NameFields };

export const BETTER_PICKS_ENABLED = false;

export function stem(w: string): string {
  const s = w.toLowerCase().replace(/[^a-z0-9]/g, '');
  return s.length > 3 ? s.replace(/(ing|ed|es|s)$/, '') : s;
}

export const SYNONYMS: Record<string, string[]> = {
  money: ['finance', 'cash', 'bank'], team: ['colleagues', 'meeting'], meeting: ['team', 'colleagues'],
  deal: ['handshake', 'contract'], client: ['customer'], customer: ['client'], business: ['office', 'work'],
  laptop: ['computer', 'typing'], write: ['typing', 'writing'], book: ['reading', 'library'], grow: ['growth', 'plant'],
};

const STOP = new Set('the and for with that this you your are was were have has had not but can will just from they them our its into out all how what when who why get got his her she him there their then than too very about over really like know think going one now some more also here been would could because which where these those other only even well yeah okay make people time'.split(' '));

export function scoreRow(beatWords: string[], row: Row): number {
  const hay = new Set(row.fields.words.map(stem));
  const core = new Set([row.fields.industry, row.fields.sub, row.fields.action].flatMap((f) => f.split(' ')).map(stem));
  let score = 0, direct = false;
  for (const w of beatWords) {
    if (w.length < 3 || STOP.has(w.toLowerCase())) continue;
    const s = stem(w);
    if (hay.has(s)) { direct = true; score += core.has(s) ? 2 : 1; }
    else if ((Object.hasOwn(SYNONYMS, w.toLowerCase()) ? SYNONYMS[w.toLowerCase()] : []).some((x) => hay.has(stem(x)))) score += 0.5;
  }
  return direct ? score : 0; // R26: a synonym alone never places a clip
}

const ORI = { '9:16': 'portrait', '4:5': 'portrait', '16:9': 'landscape', '1:1': 'square' } as const;

export function autoBroll(
  edit: Edit, rows: Row[], o: { minShot?: number; aspect?: keyof typeof ORI } = {},
): { placements: Placement[]; reason?: string } {
  const pool = rows.filter((r) => r.tab === 'broll').sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!pool.length) return { placements: [], reason: 'No B-roll index yet. Say "refresh library", or connect Drive.' };
  const minShot = o.minShot ?? 1.5, want = o.aspect && ORI[o.aspect];
  const used = new Set<string>(), placements: Placement[] = [];
  for (const sh of edit.shots) {
    if (sh.mg?.kind === 'hook' || sh.outE - sh.outS < minShot) continue;
    const words = `${sh.text} ${sh.kw}`.split(/[^A-Za-z0-9']+/).filter(Boolean);
    let best: Row | undefined, bs = 0;
    for (const r of pool) {
      if (used.has(r.id)) continue;
      const s = scoreRow(words, r);
      if (s < 1) continue;
      const t = s + (want && r.orientation === want ? 0.01 : 0); // aspect only breaks ties
      if (t > bs) { best = r; bs = t; }
    }
    if (best) { used.add(best.id); placements.push({ shotKey: sh.key, start: sh.outS, end: sh.outE, rowId: best.id, score: bs }); }
  }
  return placements.length ? { placements } : { placements, reason: 'No B-roll matched this edit.' };
}
