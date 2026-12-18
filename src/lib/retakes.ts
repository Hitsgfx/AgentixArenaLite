// Simple retakes: the speaker says the same 3+ words again within a few seconds; the first take goes.
import { clean, type Seg, type Word } from './style.ts';

const FILLER = new Set(['um', 'uh', 'er', 'erm', 'ah', 'like']);
/** At most two filler words ("um", "uh", "like", "you know") may sit between a first take and its retake. */
const fillerGap = (g: string[]) => g.length <= 2 && (g.every((w) => FILLER.has(w)) || g.join(' ') === 'you know');

/**
 * Source ranges [a, b] to drop, from the end of the word before a first take to the end of its last word before the second take.
 * A retake repeats the WHOLE first take right after it (only fillers between), so "one of the best and one of the worst" stays;
 * one word said over and over ("no no no no no no") is emphasis, not a retake.
 */
function retakeRanges(words: Word[], minWords: number, withinS: number): [number, number][] {
  const key = words.map((w) => clean(w.w).toLowerCase());
  const out: [number, number][] = [];
  for (let i = 0; i < words.length; i++) {
    // the second take starts at j: within withinS of the first take's start (start to start), not overlapping it
    for (let j = i + minWords; j < words.length && words[j].s - words[i].s <= withinS; j++) {
      let n = 0;
      while (j + n < words.length && i + n < j && key[i + n] && key[i + n] === key[j + n]) n++;
      if (n < minWords || !fillerGap(key.slice(i + n, j)) || new Set(key.slice(i, i + n)).size < 2) continue;
      out.push([i > 0 ? words[i - 1].e : 0, words[j - 1].e]);
      i = j - 1; // the second take may itself be retaken
      break;
    }
  }
  return out;
}

/** segs with every first take removed (out times repacked from 0); slivers under 0.08 s go; never empty. */
export function cutRetakes(words: Word[], segs: Seg[], o: { minWords?: number; withinS?: number } = {}): Seg[] {
  const cuts = retakeRanges(words, o.minWords ?? 3, o.withinS ?? 4);
  if (!cuts.length) return segs;
  let parts = segs.map((g): [number, number] => [g.srcS, g.srcE]);
  for (const [a, b] of cuts) parts = parts.flatMap(([s, e]): [number, number][] => (b <= s || a >= e ? [[s, e]] : [[s, Math.min(e, a)], [Math.max(s, b), e]]));
  let t = 0;
  const out = parts.filter(([s, e]) => e - s >= 0.08).map(([s, e]) => { const g = { srcS: s, srcE: e, outS: t, outE: t + (e - s) }; t = g.outE; return g; });
  return out.length ? out : segs;
}
