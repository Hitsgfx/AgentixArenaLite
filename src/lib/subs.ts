// Subtitle files: parse SRT/VTT, build SRT-compatible VTT and TXT. No imports from export.ts (it doesn't load under node --test).
import type { Edit, Word } from './style.ts';

export interface Cue { start: number; end: number; text: string }

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const sec = (m: RegExpMatchArray) => (+(m[1] ?? 0)) * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0') / 1000;

/** SRT or VTT (auto-detected; both parse the same way). Overlaps are clipped to the next cue's start. */
export function parseSubs(text: string): Cue[] {
  const raw: Cue[] = [];
  for (const block of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => l.includes('-->'));
    if (at < 0) continue; // WEBVTT header, NOTE, STYLE blocks
    const [a, b] = lines[at].split('-->');
    const ma = a.match(TIME), mb = b.trim().split(/\s+/)[0].match(TIME); // cue settings follow the end time
    if (!ma || !mb) continue;
    const t = lines.slice(at + 1).join('\n').replace(/<[^>]*>/g, '').trim();
    raw.push({ start: sec(ma), end: sec(mb), text: t });
  }
  raw.sort((x, y) => x.start - y.start);
  raw.forEach((c, i) => { if (i + 1 < raw.length && c.end > raw[i + 1].start) c.end = raw[i + 1].start; });
  return raw.filter((c) => c.text && c.end > c.start);
}

export function cuesToWords(cues: Cue[]): Word[] {
  return cues.flatMap((c) => {
    const ws = c.text.split(/\s+/).filter(Boolean), d = (c.end - c.start) / ws.length;
    return ws.map((w, i) => ({ w, s: c.start + i * d, e: c.start + (i + 1) * d }));
  });
}

const ts = (t: number) => {
  const ms = Math.round(t * 1000);
  const p = (n: number, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor((ms % 3600000) / 60000))}:${p(Math.floor((ms % 60000) / 1000))}.${p(ms % 1000, 3)}`;
};
// Same grouping as buildSrt: one cue per edit.caps group.
const capText = (c: Edit['caps'][number]) => c.words.map((w) => w.w.trim()).join(' ');

export const buildVtt = (edit: Edit): string =>
  'WEBVTT\n\n' + edit.caps.map((c) => `${ts(c.outS)} --> ${ts(c.outE)}\n${capText(c)}\n`).join('\n');

export const buildTxt = (edit: Edit): string => edit.caps.map((c) => capText(c) + '\n').join('');
