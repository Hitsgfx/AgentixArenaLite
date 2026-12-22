// Word times that match the voice. Pure (no DOM, no model), used by the caption worker and at upload.
import type { Word } from './style.ts';

/**
 * Whisper reads one token while it listens to the next, and transformers.js (4.3.2) stamps the token it reads with that moment, so every word
 * came out one step late (0.1 to 0.9 s). This moves each time to the token it belongs to. skip: the start tokens, which have no time.
 */
export function onTime<T extends { data: any }>(stamps: T, skip: number): T {
  stamps.data.copyWithin(skip + 1, skip);
  return stamps;
}

/** The model lets a word begin with the pause before it. Here it begins when the voice does, and the word before ends when the voice stops. */
export function settle<W extends Pick<Word, 's' | 'e'>>(words: W[], quiet: [number, number][]): W[] {
  return words.map((w) => {
    let { s, e } = w;
    for (const [a, b] of quiet) {
      if (s >= a - Math.min(0.12, (b - a) / 2) && s < b && e > b) s = b;
      else if (s < a && e > a && e <= b) e = a;
    }
    return { ...w, s, e };
  });
}
