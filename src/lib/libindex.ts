// Library index model: CSV parsing, typed rows, filters. Pure, no runtime imports.
export type LibTab = 'broll' | 'music' | 'sfx' | 'backgrounds' | 'lower' | 'templates';
export const LIB_TABS: { id: LibTab; name: string }[] = [
  { id: 'broll', name: 'B-roll' }, { id: 'music', name: 'Music' }, { id: 'sfx', name: 'SFX' },
  { id: 'backgrounds', name: 'Backgrounds' }, { id: 'lower', name: 'Lower thirds' }, { id: 'templates', name: 'Template files' },
];
export const INDEX_COLUMNS: readonly string[] = [
  'id', 'name', 'tab', 'folder_path', 'mime', 'size', 'duration_s', 'width', 'height', 'orientation',
  'thumb_id', 'preview_id', 'subject', 'mood', 'colour', 'bpm', 'people', 'license', 'updated',
];

export interface LibRow {
  id: string; name: string; tab: LibTab; folder_path: string; mime: string;
  size: number | null; duration_s: number | null; width: number | null; height: number | null;
  orientation: 'portrait' | 'landscape' | 'square' | '';
  thumb_id: string; preview_id: string; subject: string; mood: string; colour: string;
  bpm: number | null; people: boolean | null; license: string; updated: string;
}

export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], f = '', q = false, any = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') { q = true; any = true; }
    else if (c === ',') { row.push(f); f = ''; any = true; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      if (any || f) { row.push(f); out.push(row); }
      row = []; f = ''; any = false;
    } else { f += c; any = true; }
  }
  if (any || f) { row.push(f); out.push(row); }
  return out;
}

const TABS = new Set<string>(LIB_TABS.map((t) => t.id));
const num = (s: string) => { const t = s.trim(); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
const bool = (s: string) => {
  const t = s.trim().toLowerCase();
  return ['yes', 'true', '1'].includes(t) ? true : ['no', 'false', '0'].includes(t) ? false : null;
};

export function rowsFromCsv(text: string): LibRow[] {
  const [head, ...body] = parseCsv(text.replace(/^﻿/, ''));
  if (!head) return [];
  const idx = new Map<string, number>();
  head.forEach((h, i) => { const k = h.trim(); if (INDEX_COLUMNS.includes(k) && !idx.has(k)) idx.set(k, i); });
  const out: LibRow[] = [];
  for (const cells of body) {
    const g = (k: string) => { const i = idx.get(k); return i === undefined ? '' : cells[i] ?? ''; };
    const id = g('id').trim(), tab = g('tab').trim();
    if (!id || !TABS.has(tab)) continue;
    const o = g('orientation').trim();
    out.push({
      id, name: g('name'), tab: tab as LibTab, folder_path: g('folder_path'), mime: g('mime'),
      size: num(g('size')), duration_s: num(g('duration_s')), width: num(g('width')), height: num(g('height')),
      orientation: o === 'portrait' || o === 'landscape' || o === 'square' ? o : '',
      thumb_id: g('thumb_id'), preview_id: g('preview_id'), subject: g('subject'), mood: g('mood'), colour: g('colour'),
      bpm: num(g('bpm')), people: bool(g('people')), license: g('license'), updated: g('updated'),
    });
  }
  return out;
}

export interface LibQuery {
  tab: LibTab; text?: string; mood?: string; subject?: string; orientation?: string;
  minS?: number; maxS?: number; minBpm?: number; maxBpm?: number;
}

const subjects = (r: LibRow) => r.subject.split(';').map((s) => s.trim()).filter(Boolean);

export function filterRows(rows: LibRow[], q: LibQuery): LibRow[] {
  const words = (q.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const lo = (v: number | null, min?: number, max?: number) =>
    (min === undefined && max === undefined) || (v !== null && (min === undefined || v >= min) && (max === undefined || v <= max));
  return rows.filter((r) => {
    if (r.tab !== q.tab) return false;
    if (q.mood && r.mood !== q.mood) return false;
    if (q.subject && !subjects(r).includes(q.subject)) return false;
    if (q.orientation && r.orientation !== q.orientation) return false;
    if (!lo(r.duration_s, q.minS, q.maxS) || !lo(r.bpm, q.minBpm, q.maxBpm)) return false;
    const hay = `${r.name} ${r.subject} ${r.folder_path}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function facets(rows: LibRow[], tab: LibTab): { mood: string[]; subject: string[]; orientation: string[] } {
  const top = (vals: string[]) => {
    const c = new Map<string, number>();
    for (const v of vals) if (v) c.set(v, (c.get(v) ?? 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([v]) => v); // stable: ties keep first-seen order
  };
  const t = rows.filter((r) => r.tab === tab);
  return { mood: top(t.map((r) => r.mood)), subject: top(t.flatMap(subjects)), orientation: top(t.map((r) => r.orientation)) };
}
