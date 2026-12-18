// On-device auto B-roll: matches each beat's words to Drive clip names. No network; never Stock.
import type { LibRow } from './libindex.ts';
import type { NameFields } from './brollname.ts';
import { outToSrc, type Edit, type Seg } from './style.ts';
import { anchoredTime, timelineSegs, type Timeline, type Item } from './tracks.ts';

export interface Placement { shotKey: string; start: number; end: number; rowId: string; score: number }
type Row = LibRow & { fields: NameFields };

export const BETTER_PICKS_ENABLED = false;
/** autoBroll's reasons, also the toasts' copy (Create). */
export const NO_BROLL_INDEX = 'No B-roll index yet. Say "refresh library", or connect Drive.';
export const NO_BROLL_MATCH = 'No B-roll matched this edit.';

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
  if (!pool.length) return { placements: [], reason: NO_BROLL_INDEX };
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
  return placements.length ? { placements } : { placements, reason: NO_BROLL_MATCH };
}

/** The preview rendition's Drive media URL (no token in it; the preview pool fetches it with the user's token). */
export const previewUrlOf = (r: LibRow): string | undefined =>
  r.preview_id ? `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(r.preview_id)}?alt=media` : undefined;

// Same as tracks.ts's private endToSrc: an end time on a seg boundary stays in the seg it ends.
function endToSrc(segs: Seg[], t: number): number {
  for (const g of segs) if (t > g.outS && t <= g.outE + 1e-9) return g.srcS + (Math.min(t, g.outE) - g.outS);
  return outToSrc(segs, t);
}

/**
 * Placements -> real (hand-made) drive B-roll items on the first broll track, anchored to each shot's source range so
 * they follow cuts. Skips a shot that already has a B-roll item (auto or real, by shotKey) or overlaps a real one. Pure.
 */
export function placeAuto(tl: Timeline, placements: Placement[], rows: LibRow[]): Timeline {
  const ti = tl.tracks.findIndex((t) => t.kind === 'broll');
  if (ti < 0) return tl;
  const segs = timelineSegs(tl);
  const all = tl.tracks.filter((t) => t.kind === 'broll').flatMap((t) => t.items);
  const spans = all.filter((i) => i.props.auto !== true).map((i) => (i.anchor ? anchoredTime(tl, i.anchor, segs) : { start: i.start, end: i.end })).filter((r) => !!r);
  const keys = new Set(all.map((i) => i.props.shotKey));
  const added: Item[] = [];
  for (const p of placements) {
    const r = rows.find((x) => x.id === p.rowId);
    if (!r || keys.has(p.shotKey) || spans.some((s) => s.start < p.end - 1e-9 && s.end > p.start + 1e-9)) continue;
    const previewUrl = previewUrlOf(r);
    added.push({
      id: crypto.randomUUID(), start: p.start, end: p.end, anchor: { srcS: outToSrc(segs, p.start), srcE: endToSrc(segs, p.end) },
      asset: { kind: 'drive', id: r.id, ...(previewUrl && { previewUrl }) }, props: { mode: 'full', shotKey: p.shotKey, name: r.name, ...(r.size != null && { size: r.size }) }, // size: R31's export check
    });
    keys.add(p.shotKey);
    spans.push({ start: p.start, end: p.end });
  }
  if (!added.length) return tl;
  return { ...tl, tracks: tl.tracks.map((t, i) => (i === ti ? { ...t, items: [...t.items, ...added] } : t)) };
}
