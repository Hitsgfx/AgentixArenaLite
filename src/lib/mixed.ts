// Mixed type: one heavy key word with light italic serif words around it, each word arriving from a blur as it is spoken.
// Used by the Mixed caption template (on footage) and by poster scenes (a whole phrase, bigger).
import type { Pack } from './packs';
import type { Word } from './style';
import { setText, resetTracking, layWords, hexA } from './text.ts';
import { clamp01, outExpo } from './ease.ts';
import { wordWeight } from './keyword.ts';

export interface MixFont { font: string; weight: number; italic?: boolean; upper?: boolean }
export interface MixStyle { key: MixFont; small: MixFont; keyColor: string; smallColor: string; glow?: string; shadow?: string }
export interface MixLine { key: boolean; size: number; y: number; words: { i: number; x: number; w: number }[]; w: number }
export interface MixLay { lines: MixLine[]; w: number; h: number; text: string[] }

export const mixFonts = (pack: Pack): Pick<MixStyle, 'key' | 'small'> => ({
  key: /Serif|Cormorant|Fraunces/.test(pack.display) ? { font: 'Manrope', weight: 800 } : { font: pack.display, weight: pack.displayWeight, upper: pack.displayCase === 'upper' },
  small: { font: 'Instrument Serif', weight: 400, italic: true },
});

/** Words that carry no meaning on their own: never big, never a chip. */
export const FILLER = /^(a|an|the|and|or|but|so|to|of|in|on|at|for|with|is|are|was|were|be|it|its|i|im|ive|we|us|our|me|my|he|she|his|her|who|how|why|about|after|again|because|before|being|could|every|first|from|have|here|heres|into|just|like|more|most|over|really|should|some|that|thats|their|them|then|there|theres|these|they|thing|things|this|those|very|want|well|what|when|where|which|while|will|with|would|you|your|youre|any|all|no|not|ill|youll|weve|dont|didnt|doesnt|cant|wont|can|one|each|both|than|do|does|did|done|has|had|am|as|if|up|out|off)$/i;

/** Index of the word to make big: the one that says most (wordWeight); numbers first, unless the scene already shows one. */
export function keyIndex(words: string[], numbers = true): number {
  let hi = 0, best = -Infinity;
  words.forEach((w, i) => { const c = w.replace(/[^\p{L}\p{N}]/gu, ''); const s = /\d/.test(c) ? (numbers ? 40 : -30) : FILLER.test(c) ? c.length / 100 - 20 : wordWeight(w, { start: i === 0, end: i === words.length - 1 }); if (s > best) { best = s; hi = i; } });
  return hi;
}

/** gap: free space above and below the key line, as a share of its size (room for a drawn circle). Centred lines around y = 0: words before the key, the key on its own line, words after it. */
export function mixLayout(ctx: CanvasRenderingContext2D, words: string[], st: MixStyle, maxW: number, maxKey: number, minSmall: number, numbers = true, gap = 0): MixLay {
  const hi = keyIndex(words, numbers);
  const text = words.map((w, i) => { if (i !== hi) return w.trim(); const s = w.trim().replace(/[.,;:!?]+$/, ''); return st.key.upper ? s.toUpperCase() : s; });
  setText(ctx, st.key, maxKey);
  const kw = ctx.measureText(text[hi] ?? '').width;
  const keySize = kw > maxW ? (maxKey * maxW) / kw : maxKey;
  const small = Math.max(minSmall, Math.min(keySize * 0.46, maxKey * 0.46));
  const lines: MixLine[] = [];
  const addSmall = (from: number, to: number) => {
    if (to <= from) return;
    setText(ctx, st.small, small);
    const lay = layWords(ctx, text.slice(from, to), maxW);
    lay.lines.forEach((ln, li) => {
      let x = -lay.lineW[li] / 2;
      lines.push({ key: false, size: small, y: 0, w: lay.lineW[li], words: ln.map((j) => { const o = { i: from + j, x, w: lay.widths[j] }; x += lay.widths[j] + lay.space; return o; }) });
    });
  };
  addSmall(0, hi);
  if (text[hi]) { const w = Math.min(kw, maxW); lines.push({ key: true, size: keySize, y: 0, w, words: [{ i: hi, x: -w / 2, w }] }); }
  addSmall(hi + 1, text.length);
  resetTracking(ctx);
  const lh = (l: MixLine) => l.size * (l.key ? 0.98 + 2 * gap : 1.12);
  const h = lines.reduce((a, l) => a + lh(l), 0);
  let y = -h / 2;
  for (const l of lines) { l.y = y + (l.key ? l.size * (0.764 + gap) : lh(l) * 0.78); y += lh(l); }
  return { lines, w: Math.max(0, ...lines.map((l) => l.w)), h, text };
}

/** t and the words' s are on the same clock. out: 1 while up, falling to 0 as the block leaves. */
export function drawMixed(ctx: CanvasRenderingContext2D, lay: MixLay, words: Pick<Word, 's'>[], t: number, st: MixStyle, u: number, out = 1) {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  const base = ctx.globalAlpha;
  for (const l of lay.lines) {
    setText(ctx, l.key ? st.key : st.small, l.size);
    for (const w of l.words) {
      const p = outExpo(clamp01((t - (words[w.i]?.s ?? 0) + 0.06) / 0.45));
      const a = Math.min(p, out);
      if (a <= 0.01) continue;
      const blur = 14 * (1 - a) * u;
      ctx.globalAlpha = base * a;
      ctx.filter = blur > 0.5 ? `blur(${blur.toFixed(1)}px)` : 'none';
      const glow = l.key && st.glow;
      ctx.shadowColor = glow ? hexA(st.glow!, 0.85) : st.shadow ?? 'transparent';
      ctx.shadowBlur = glow ? 34 * u : st.shadow ? 16 * u : 0;
      ctx.fillStyle = l.key ? st.keyColor : st.smallColor;
      ctx.fillText(lay.text[w.i], w.x, l.y + (1 - p) * l.size * 0.14);
    }
  }
  resetTracking(ctx);
  ctx.restore();
}

/** Spoken words in readable phrases: up to 6 words, ending at punctuation. */
export function phrases<T extends { w: string }>(words: T[], max = 6): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= max || (cur.length >= 2 && /[.?!,;:]$/.test(w.w.trim()))) { out.push(cur); cur = []; }
  }
  // A lone last word joins the phrase before it.
  if (cur.length === 1 && out.length) out[out.length - 1].push(...cur); else if (cur.length) out.push(cur);
  return out;
}
