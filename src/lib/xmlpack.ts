// Premiere package: a layered FCP7 XML (xmeml v4) whose media sits next to it in one ZIP.
//   V1 Main video · V2 B-roll · V3 Text/MG graphics · V4 Captions · A1 Voice · A2 Music · A3 SFX
// Pure (no DOM) so node tests can run it; the browser side that renders the media is in xmlpack.browser.ts.
import type { Edit } from './style';

export const PKG_FPS = 30;
export const PKG_DIRS = { raw: 'Raw', broll: '01_Assets/B-roll', graphics: '01_Assets/Graphics', captions: '01_Assets/Captions', audio: '01_Assets/Audio', source: 'Source' };

/** Layouts Premiere can rebuild from the raw clips alone; every other shot comes from the rendered graphics file. */
const NATIVE = new Set(['full', 'punch', 'broll']);
/** An AI edit's scene that draws something: a page graphic, a title, a tag… (a plain speaker or clip scene draws nothing). */
const drawsScene = (s: Edit['shots'][number]) => { const c = s.scene; return !!c && (c.on === 'page' || !!(c.title || c.tag || c.phone || c.comment || c.dim)); };

export interface Range { s: number; e: number }

/** Output-time ranges that need the rendered look on V3: MG text, card/split/arch… layouts, split B-roll, or anything when keyed / Great motion. */
export function graphicRanges(edit: Edit, o: { keyed?: boolean; great?: boolean; overlays?: Range[] } = {}): Range[] {
  const raw: Range[] = [];
  for (const s of edit.shots) {
    const native = NATIVE.has(s.layout) && !s.mg && !drawsScene(s) && !(s.layout === 'broll' && s.broll?.mode === 'split');
    if (o.keyed || o.great || !native) raw.push({ s: s.outS, e: s.outE });
  }
  for (const r of o.overlays ?? []) raw.push({ s: Math.max(0, r.s), e: Math.min(edit.duration, r.e) });
  raw.sort((a, b) => a.s - b.s);
  const out: Range[] = [];
  for (const r of raw) {
    if (r.e - r.s < 1 / PKG_FPS) continue;
    const last = out[out.length - 1];
    if (last && r.s <= last.e + 1e-3) last.e = Math.max(last.e, r.e);
    else out.push({ ...r });
  }
  return out;
}

/** One caption still per word state: [s, e) is how long it shows, t is the moment to draw it (after the word's pop settles). */
export function capStills(edit: Edit): (Range & { t: number })[] {
  const out: (Range & { t: number })[] = [];
  for (const c of edit.caps) {
    const cuts = [c.outS, ...c.words.map((w) => w.s).filter((s) => s > c.outS + 1e-3 && s < c.outE - 1e-3), c.outE];
    for (let i = 0; i < cuts.length - 1; i++) {
      const s = cuts[i], e = cuts[i + 1];
      if (e - s < 1 / PKG_FPS) continue;
      out.push({ s, e, t: s + Math.min(0.2, (e - s) / 2) });
    }
  }
  return out;
}

export interface PkgMedia { path: string; w: number; h: number; dur: number; kind: 'video' | 'image' | 'audio'; silent?: boolean }
export interface PkgXmlOpts {
  edit: Edit; name: string; W: number; H: number;
  /** Absolute Mac folder the ZIP is unzipped into, e.g. /Users/me/Downloads (paths start with the package folder). Empty = Premiere asks once. */
  root: string;
  main: PkgMedia;
  brolls: Map<string, PkgMedia>; // BrollAsset id → file in the package
  graphics?: { media: PkgMedia; ranges: Range[] };
  captions?: { media: PkgMedia; s: number; e: number }[];
  music?: PkgMedia; sfx?: PkgMedia;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f = (t: number) => Math.round(t * PKG_FPS);
const base = (p: string) => p.split('/').pop()!;

export function pathUrl(root: string, rel: string): string {
  const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
  if (!root.trim()) return `file://localhost/${encodeURIComponent(base(rel))}`;
  const abs = `${root.trim().replace(/\/+$/, '')}/${rel}`;
  return `file://localhost${enc(abs.startsWith('/') ? abs : '/' + abs)}`;
}

export function buildLayeredXml(o: PkgXmlOpts): string {
  const { edit } = o;
  const rate = `<rate><timebase>${PKG_FPS}</timebase><ntsc>FALSE</ntsc></rate>`;
  const seen = new Set<string>();
  const fileXml = (id: string, m: PkgMedia, dur: number) => {
    if (seen.has(id)) return `<file id="${id}"/>`;
    seen.add(id);
    const vid = m.kind === 'audio' ? '' : `<video><samplecharacteristics>${rate}<width>${m.w}</width><height>${m.h}</height></samplecharacteristics></video>`;
    const aud = m.kind === 'image' || m.silent ? '' : `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`;
    return `<file id="${id}"><name>${esc(base(m.path))}</name><pathurl>${pathUrl(o.root, m.path)}</pathurl>${rate}<duration>${dur}</duration><media>${vid}${aud}</media></file>`;
  };
  const scaleFx = (pct: number) => `<filter><effect><name>Basic Motion</name><effectid>basic</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype><parameter authoringApp="PremierePro"><parameterid>scale</parameterid><name>Scale</name><valuemin>0</valuemin><valuemax>1000</valuemax><value>${pct.toFixed(2)}</value></parameter></effect></filter>`;
  const label = (l: string) => `<labels><label2>${l}</label2></labels>`;
  const track = (name: string, clips: string[]) => `<track MZ.TrackName="${esc(name)}"><enabled>TRUE</enabled><locked>FALSE</locked>${clips.join('')}</track>`;
  const fill = (w: number, h: number) => Math.max(o.W / w, o.H / h) * 100;

  // V1 + A1: the kept source ranges; V1 split at shot edges so punch-ins get their own scale
  const mainDur = f(o.main.dur);
  const pieces: { outS: number; outE: number; srcS: number; zoom: number; punch: boolean }[] = [];
  for (const g of edit.segs) {
    let a = g.outS;
    while (a < g.outE - 1e-3) {
      const shot = edit.shots.find((s) => a >= s.outS - 1e-4 && a < s.outE) ?? edit.shots[edit.shots.length - 1];
      const b = Math.min(g.outE, shot.outE);
      if (b <= a) break;
      pieces.push({ outS: a, outE: b, srcS: g.srcS + (a - g.outS), zoom: shot.layout === 'punch' ? shot.zoom : 1, punch: shot.layout === 'punch' });
      a = b;
    }
  }
  const v1 = pieces.filter((p) => f(p.outE) > f(p.outS)).map((p, i) =>
    `<clipitem id="v1-${i + 1}"><name>${esc(base(o.main.path))}</name><enabled>TRUE</enabled><duration>${mainDur}</duration>${rate}<start>${f(p.outS)}</start><end>${f(p.outE)}</end><in>${f(p.srcS)}</in><out>${f(p.srcS) + f(p.outE) - f(p.outS)}</out>${fileXml('main', o.main, mainDur)}${scaleFx(fill(o.main.w, o.main.h) * p.zoom)}${label(p.punch ? 'Mango' : 'Iris')}</clipitem>`);
  const a1 = edit.segs.filter((g) => f(g.outE) > f(g.outS)).map((g, i) =>
    `<clipitem id="a1-${i + 1}"><name>${esc(base(o.main.path))}</name><enabled>TRUE</enabled><duration>${mainDur}</duration>${rate}<start>${f(g.outS)}</start><end>${f(g.outE)}</end><in>${f(g.srcS)}</in><out>${f(g.srcS) + f(g.outE) - f(g.outS)}</out>${fileXml('main', o.main, mainDur)}<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>${label('Iris')}</clipitem>`);

  // V2: full-frame B-roll shots, scaled to fill. Declared silent: stock clips often have no sound, and a declared-but-missing audio stream makes Premiere mark the file offline.
  const v2 = edit.shots.filter((s) => s.layout === 'broll' && s.broll && s.broll.mode !== 'split').map((s, i) => {
    const m = o.brolls.get(s.broll!.id);
    if (!m) return '';
    const len = f(s.outE) - f(s.outS);
    if (len <= 0) return '';
    const dur = m.kind === 'video' ? Math.max(len, f(m.dur)) : len;
    return `<clipitem id="v2-${i + 1}"><name>${esc(base(m.path))}</name><enabled>TRUE</enabled><duration>${dur}</duration>${rate}<start>${f(s.outS)}</start><end>${f(s.outE)}</end><in>0</in><out>${len}</out>${fileXml(`broll-${s.broll!.id.slice(0, 12)}`, { ...m, silent: true }, dur)}${scaleFx(fill(m.w, m.h))}${label('Forest')}</clipitem>`;
  }).filter(Boolean);

  // V3: the rendered look, cut to the ranges that need it (file time = sequence time)
  const v3 = o.graphics ? o.graphics.ranges.filter((r) => f(r.e) > f(r.s)).map((r, i) => {
    const m = o.graphics!.media;
    return `<clipitem id="v3-${i + 1}"><name>${esc(base(m.path))}</name><enabled>TRUE</enabled><duration>${f(m.dur)}</duration>${rate}<start>${f(r.s)}</start><end>${f(r.e)}</end><in>${f(r.s)}</in><out>${f(r.e)}</out>${fileXml('graphics', m, f(m.dur))}${label('Violet')}</clipitem>`;
  }) : [];

  // V4: one transparent PNG per caption word state
  const v4 = (o.captions ?? []).filter((c) => f(c.e) > f(c.s)).map((c, i) => {
    const len = f(c.e) - f(c.s);
    return `<clipitem id="v4-${i + 1}"><name>${esc(base(c.media.path))}</name><enabled>TRUE</enabled><duration>${len}</duration>${rate}<start>${f(c.s)}</start><end>${f(c.e)}</end><in>0</in><out>${len}</out><alphatype>straight</alphatype>${fileXml(`cap-${i + 1}`, c.media, len)}${label('Rose')}</clipitem>`;
  });

  const end = f(edit.duration);
  const bed = (id: string, m: PkgMedia | undefined, lab: string) => m ? [`<clipitem id="${id}"><name>${esc(base(m.path))}</name><enabled>TRUE</enabled><duration>${end}</duration>${rate}<start>0</start><end>${end}</end><in>0</in><out>${end}</out>${fileXml(id + '-file', m, end)}<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>${label(lab)}</clipitem>`] : [];

  const markers = edit.shots.filter((s) => s.mg).map((s) => {
    const mg = s.mg!;
    const txt = mg.kind === 'stat' ? `${mg.value} ${mg.label}` : mg.kind === 'list' ? `${mg.title}: ${mg.items.join(', ')}` : 'text' in mg ? mg.text : '';
    return `<marker><name>${esc(`MG ${s.layout.toUpperCase()} · ${mg.kind}`)}</name><comment>${esc(txt)}</comment><in>${f(s.outS)}</in><out>${f(s.outE)}</out></marker>`;
  });

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4"><sequence id="seq-1"><name>${esc(o.name)}</name><duration>${end}</duration>${rate}${markers.join('')}<media><video><format><samplecharacteristics>${rate}<width>${o.W}</width><height>${o.H}</height><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>${track('V1 Main video', v1)}${track('V2 B-roll', v2)}${track('V3 Text + MG', v3)}${track('V4 Captions', v4)}</video><audio>${track('A1 Voice', a1)}${track('A2 Music', bed('a2-1', o.music, 'Caribbean'))}${track('A3 SFX', bed('a3-1', o.sfx, 'Cerulean'))}</audio></media></sequence></xmeml>`;
}

export const readme = (name: string, root: string) => `${name} — Premiere package from Agentix Arena

1. Unzip this file. You get the folder "${name}".
2. In Premiere: File > Import > ${name}/${PKG_DIRS.source}/${name}.xml
${root ? `3. Media links by itself when you unzip into:\n   ${root}\n   If you unzipped somewhere else, Premiere asks for the first file: pick it inside this folder and the rest link.` : '3. Premiere asks for the first file: pick it inside this folder and the rest link.\n   (Set "Mac folder" in the Arena export panel to skip this next time.)'}

Layers
  V1 Main video     Raw/ (cuts + punch-in scale)
  V2 B-roll         01_Assets/B-roll/
  V3 Text + MG      01_Assets/Graphics/ (the Arena look, only where it is needed)
  V4 Captions       01_Assets/Captions/ (transparent PNG per word)
  A1 Voice          Raw/
  A2 Music          01_Assets/Audio/
  A3 SFX            01_Assets/Audio/
Captions also as .srt in Source/.
`;
