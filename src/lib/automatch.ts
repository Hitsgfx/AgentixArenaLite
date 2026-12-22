// On-device auto B-roll: matches each beat's words to Drive clip names. No network; never Stock.
import type { LibRow } from './libindex.ts';
import type { NameFields } from './brollname.ts';
import { outToSrc, type Edit, type Seg, type Shot } from './style.ts';
import { detectTheme, packById } from './packs.ts';
import { anchoredTime, timelineSegs, liveTrack, type Timeline, type Item } from './tracks.ts';
import { CLIP_IN, CLIP_WINS } from './layouts.ts';

export interface Placement { shotKey: string; start: number; end: number; rowId: string; score: number;
  /** The layout whose window the clip plays in (layouts.ts clipWindows); unset = full frame. */
  win?: string;
  /** The shot's big word the clip covers; placeAuto drops it. */
  word?: true }
type Row = LibRow & { fields: NameFields };

export const BETTER_PICKS_ENABLED = false;
/** autoBroll's reasons, also the toasts' copy (Create). */
export const NO_BROLL_INDEX = 'No B-roll library yet. Open Library → B-roll and paste a Drive folder link.';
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

const STOP = new Set('the and for with that this you your are was were have has had not but can will just from they them our its into out all how what when who why get got his her she him there their then than too very about over really like know think going one now some more also here been would could because which where these those other only even well yeah okay make people time turn turns turning key keys topic topics thing things part give gives make makes making start new tell say clean'.split(' '));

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
const tokens = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));

/** How well a clip's name and folder fit what the whole video is about: 0, or 1 to 2. */
function topicScore(topic: Set<string>, row: Row): number {
  const hits = new Set(tokens(`${row.name} ${row.folder_path}`).map(stem).filter((w) => topic.has(w))).size;
  return hits ? Math.min(2, 0.75 + hits * 0.25) : 0;
}
/** The subject words of the script's theme; empty when the script has none. */
function topicOf(edit: Edit): Set<string> {
  const { packId, scores } = detectTheme(edit.shots.map((s) => s.text).join(' '));
  const p = packById(packId);
  return new Set(scores[packId] ? [...p.lex, ...tokens(p.subject)].map(stem) : []);
}
const hash = (t: string) => { let h = 7; for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

/**
 * Clips for an edit. A plain shot takes the clip whose name shares its spoken words. A B-roll spot (hint.pick) with no such clip, or a
 * phone, takes one on the video's subject instead, so every template shows B-roll. Numbers, lists and cards keep their graphics (R46).
 */
export function autoBroll(
  edit: Edit, rows: Row[], o: { minShot?: number; aspect?: keyof typeof ORI } = {},
): { placements: Placement[]; reason?: string } {
  const pool = rows.filter((r) => r.tab === 'broll').sort((a, b) => (a.id < b.id ? -1 : 1));
  if (!pool.length) return { placements: [], reason: NO_BROLL_INDEX };
  const minShot = o.minShot ?? 1.5, want = o.aspect && ORI[o.aspect], topic = topicOf(edit);
  const onTopic = new Map(pool.map((r) => [r.id, topic.size ? topicScore(topic, r) : 0]));
  const used = new Set<string>(), placements: Placement[] = [];
  const phones = edit.shots.some((s) => CLIP_WINS.includes(s.layout));
  const spot = (sh: Shot) => {
    if (sh.scene) return null; // a scene plan names its own clips
    if (CLIP_WINS.includes(sh.layout) && sh.mg?.kind === 'keyword') return { start: sh.outS + CLIP_IN, loose: true, win: sh.layout }; // after the speaker has been seen in it
    if (sh.layout === 'glass' && sh.mg?.kind === 'keyword') return { start: sh.outS, loose: true }; // under the glass panel
    if (phones) return null; // clips stay in the windows, so the full-frame shots keep the speaker
    return !sh.mg || (sh.mg.kind === 'word' && sh.hint?.pick) ? { start: sh.outS, loose: !!sh.hint?.pick, ...(sh.mg && { word: true as const }) } : null;
  };
  for (const sh of edit.shots) {
    const at = spot(sh);
    if (!at || sh.outE - at.start < minShot) continue;
    const words = `${sh.text} ${sh.kw}`.split(/[^A-Za-z0-9']+/).filter(Boolean);
    let best: Row | undefined, bs = 0, bt = 0;
    for (const r of pool) {
      if (used.has(r.id)) continue;
      const s = scoreRow(words, r), about = onTopic.get(r.id)!;
      if (s < 1 && !(at.loose && about)) continue;
      const t = s + about + (want && r.orientation === want ? 0.01 : 0); // aspect only breaks ties
      const tie = s < 1 ? hash(sh.key + r.id + edit.duration) : 0; // subject-only clips vary from video to video
      if (t > bs || (t === bs && tie > bt)) { best = r; bs = t; bt = tie; }
    }
    if (best) { used.add(best.id); placements.push({ shotKey: sh.key, start: at.start, end: sh.outE, rowId: best.id, score: bs, ...('win' in at && { win: at.win }), ...('word' in at && { word: at.word }) }); }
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
 * Placements -> real (hand-made) drive B-roll items on the first live broll track (liveTrack), anchored to each shot's source range so
 * they follow cuts. Skips a shot that already has a B-roll item (auto or real, by shotKey) or overlaps a real one. Pure.
 */
export function placeAuto(tl: Timeline, placements: Placement[], rows: LibRow[]): Timeline {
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
      asset: { kind: 'drive', id: r.id, ...(previewUrl && { previewUrl }) }, props: { mode: 'full', ...(p.win && { win: p.win }), shotKey: p.shotKey, name: r.name, ...(r.size != null && { size: r.size }) }, // size: R31's export check
    });
    keys.add(p.shotKey);
    spans.push({ start: p.start, end: p.end });
  }
  if (!added.length) return tl;
  // A full-frame clip covers the shot's big word, and captions wait while that word is up: drop the word so nothing goes unread.
  const words = placements.filter((p) => p.word && added.some((i) => i.props.shotKey === p.shotKey)).map((p) => [p.shotKey, { ...tl.shotEdits[p.shotKey], mg: null }]);
  return liveTrack(words.length ? { ...tl, shotEdits: { ...tl.shotEdits, ...Object.fromEntries(words) } } : tl, 'broll', added);
}

/** One clip on the B-roll track over a shot, anchored to its speech, like placeAuto. Library → Use on a scene shot
 *  (Smart AI edit, Claude plan): those are drawn from their scene, so a shot-edit layout would never show the clip. */
export function placeClip(tl: Timeline, shotKey: string, start: number, end: number, asset: NonNullable<Item['asset']>, name: string): Timeline {
  const segs = timelineSegs(tl);
  return liveTrack(tl, 'broll', [{ id: crypto.randomUUID(), start, end, anchor: { srcS: outToSrc(segs, start), srcE: endToSrc(segs, end) }, asset, props: { mode: 'full', shotKey, name } }]);
}
