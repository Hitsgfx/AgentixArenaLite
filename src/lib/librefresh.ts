// Refresh rules for the Drive library index: folder → tab, auto tags, merge that keeps hand tags, CSV out, BPM.
// Pure. Its only runtime import is the sibling libindex.ts (also pure), so `node --test` and the script load it.
import type { LibRow, LibTab } from './libindex.ts';
import { INDEX_COLUMNS, parseCsv } from './libindex.ts';

export const FOLDER_TABS: Record<string, LibTab> = {
  'B-Rolls': 'broll', 'SFX': 'sfx', 'Background Audio': 'music',
  'Static Images for Green Screen swap': 'backgrounds', 'Lower Third': 'lower', 'Video Templates': 'templates',
};

// strips trailing count suffixes (n) / [n] (repeatedly) and collapses double spaces
const bare = (seg: string) => seg.replace(/(\s*[(\[]\d+[)\]])+\s*$/, '').replace(/\s+/g, ' ').trim();

export function tabOf(folderPath: string): LibTab | null {
  const top = bare(folderPath.split('/')[0]);
  return Object.hasOwn(FOLDER_TABS, top) ? FOLDER_TABS[top] : null;
}

export const EXCLUDED_FOLDERS = ['Subtitles', 'Images Ai model Training'];

// Folder names from the drive root down. A tab folder counts only at the root or inside one container folder.
export function libraryPath(segs: string[]): string {
  if (segs.some((s) => EXCLUDED_FOLDERS.includes(bare(s)))) return '';
  if (segs.length && tabOf(segs[0])) return segs.join('/');
  if (segs.length > 1 && tabOf(segs[1])) return segs.slice(1).join('/');
  return '';
}

const KIND: [RegExp, string, readonly LibTab[]][] = [
  [/\.(mp4|m4v|mov|webm)$/i, 'video/mp4', ['broll', 'lower']], [/\.(mp3|wav|m4a|aac)$/i, 'audio/mpeg', ['music', 'sfx']], [/\.(png|jpe?g|webp)$/i, 'image/png', ['backgrounds']],
];
/**
 * A file found through a folder link as a library row. The library's own folder names pick the tab; elsewhere a video is B-roll, a sound
 * is music and a picture is left out. null = not for the library. Size and length are unknown, and the file is its own preview.
 */
export function linkRow(f: { id: string; name: string }, folderPath: string): LibRow | null {
  const k = isJunk(f.name) ? undefined : KIND.find(([re]) => re.test(f.name)), named = tabOf(folderPath);
  const tab = k && (named ? k[2].find((t) => t === named) : k[2][0] !== 'backgrounds' && k[2][0]);
  if (!k || !tab) return null;
  const where = `${folderPath}/${f.name}`;
  const shape = /(^|[^0-9])(9x16|16x9|1x1)([^0-9]|$)/i.exec(f.name)?.[2].toLowerCase();
  return {
    id: f.id, name: f.name, tab, folder_path: folderPath, mime: k[1], size: null, duration_s: null, width: null, height: null,
    orientation: shape === '9x16' || (!shape && /\bvertical\b/i.test(where)) ? 'portrait' : shape === '16x9' || (!shape && /\bhorizontal\b/i.test(where)) ? 'landscape' : shape ? 'square' : '',
    thumb_id: f.id, preview_id: tab === 'broll' || tab === 'lower' ? f.id : '', subject: bare(folderPath.split('/').pop() ?? '').replace(/^(P\d|OPT|BROLL)_/, '').replace(/[-_]+/g, ' '), mood: '', colour: '', bpm: null, people: null, license: '', updated: '',
  };
}
/** Top folders a link never reads: editing projects and picture sets the editor has no use for. */
export const skipFolder = (name: string) => [...EXCLUDED_FOLDERS, 'Video Templates'].includes(bare(name));

export const isJunk = (name: string) => name.startsWith('._') || name.endsWith('.cfa') || name === '.DS_Store';

export function orientationOf(w: number | null, h: number | null): LibRow['orientation'] {
  if (!w || !h) return '';
  if (Math.abs(w - h) <= 0.05 * Math.max(w, h)) return 'square';
  return h > w ? 'portrait' : 'landscape';
}

const NOISE = new Set(['final', 'copy', 'edit', 'uhd', 'fhd', 'hevc', 'prores', 'avc', 'dnxhd', 'dnxhr', 'xvid', 'divx']);

export function subjectOf(name: string, folderPath: string): string {
  const text = [name.replace(/\.[^./]+$/, ''), ...folderPath.split('/').slice(1)].join(' ').toLowerCase();
  // tokens holding a digit (numbers, 1080p, 4k, h264) fail the letters-only test
  const words = text.split(/[^a-z0-9]+/).filter((w) => /^[a-z]{3,}$/.test(w) && !NOISE.has(w));
  return [...new Set(words)].join(';');
}

export const TAG_COLUMNS = ['subject', 'mood', 'colour', 'bpm', 'people', 'license'] as const;

const filled = (v: unknown) => (typeof v === 'string' ? v.trim() !== '' : v !== null && v !== undefined);

export function mergeRows(old: LibRow[], fresh: LibRow[]): LibRow[] {
  const prev = new Map(old.map((r) => [r.id, r]));
  return fresh.map((f) => {
    const o = prev.get(f.id);
    if (!o) return f;
    const m: LibRow = { ...f, preview_id: f.preview_id || o.preview_id };
    for (const c of TAG_COLUMNS) if (filled(o[c])) (m as unknown as Record<string, unknown>)[c] = o[c];
    return m;
  });
}

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : v === true ? 'yes' : v === false ? 'no' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(rows: LibRow[]): string {
  const lines = [INDEX_COLUMNS.join(','), ...rows.map((r) => INDEX_COLUMNS.map((c) => cell(r[c as keyof LibRow])).join(','))];
  return lines.join('\n') + '\n';
}

// Onset-energy autocorrelation over 60–180 BPM. Unnormalised sums favour the shorter lag on octave ties.
export function estimateBpm(mono: Float32Array, sr: number): number | null {
  if (mono.length < 4 * sr) return null;
  const hop = Math.max(1, Math.round(sr * 0.005)), fr = sr / hop, n = Math.floor(mono.length / hop);
  const on = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let j = i * hop; j < (i + 1) * hop; j++) e += mono[j] * mono[j];
    on[i] = Math.max(0, e - last); last = e;
  }
  const lo = Math.floor((60 * fr) / 180), hi = Math.ceil((60 * fr) / 60);
  const ac = (L: number) => { let s = 0; for (let i = 0; i + L < n; i++) s += on[i] * on[i + L]; return s; };
  let best = -1, bestV = 0;
  for (let L = lo; L <= hi; L++) { const v = ac(L); if (v > bestV) { bestV = v; best = L; } }
  if (best < 0) return null;
  const a = ac(best - 1), b = bestV, c = ac(best + 1), d = a - 2 * b + c;
  const lag = best + (d < 0 ? (0.5 * (a - c)) / d : 0); // parabolic peak refinement
  return Math.round((60 * fr) / lag);
}

// Average thumbnail RGB → one of 12 colour names, by lightness/saturation first, then hue band.
export function colourName(r: number, g: number, b: number): string {
  const R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2, d = max - min, s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (l < 0.12) return 'black';
  if (l > 0.9) return 'white';
  if (s < 0.15) return l > 0.75 ? 'white' : l < 0.2 ? 'black' : 'grey';
  let h = d === 0 ? 0 : max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h >= 15 && h < 45 && l < 0.4) return 'brown';
  const bands: [number, string][] = [[15, 'red'], [40, 'orange'], [70, 'yellow'], [160, 'green'], [195, 'teal'], [255, 'blue'], [290, 'purple'], [345, 'pink'], [360, 'red']];
  return bands.find(([top]) => h < top)![1];
}

// Save guards: refuse to drop >20% of the sheet's rows (unless forced) or to write over a sheet missing key headers.
export function dropGuard(oldCount: number, keptCount: number, force: boolean): string | null {
  const dropped = oldCount - keptCount;
  if (force || !oldCount || dropped <= 0.2 * oldCount) return null;
  return `Refusing to save: ${dropped} of ${oldCount} sheet rows are gone from Drive (over 20%). Re-run with --force if that is expected.`;
}

export function headerProblem(csv: string): string | null {
  const head = parseCsv(csv.replace(/^\uFEFF/, ''))[0];
  if (!head) return null;
  const have = new Set(head.map((h) => h.trim()));
  const missing = ['id', 'tab', ...TAG_COLUMNS].filter((c) => !have.has(c));
  return missing.length ? `Refusing to save: the sheet has no ${missing.join(', ')} column (renamed?).` : null;
}

export function nameMismatches(written: LibRow[], read: LibRow[]): number {
  const got = new Map(read.map((r) => [r.id, r.name]));
  return written.filter((r) => got.get(r.id) !== r.name).length;
}

// Counts failures; `stopped` after 5 in a row. fail() returns true only for the first failure, so callers log it once.
export function failGate() {
  let streak = 0;
  const g = {
    failed: 0, first: '',
    get stopped() { return streak >= 5; },
    ok() { streak = 0; },
    fail(msg: string) { g.failed++; streak++; if (g.first) return false; g.first = msg; return true; },
  };
  return g;
}
