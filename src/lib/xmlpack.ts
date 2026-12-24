// Premiere package: a layered FCP7 XML (xmeml v4) whose media sits next to it in one ZIP. Every layer stays editable:
//   V1 Main video (the untouched file, cut where the shot changes) · V2 B-roll · V3 Background · V4 Text + graphics · V5 Captions
//   A1 Voice (the whole file, uncut, both channels) · A2 Music · A3 SFX
// Pure (no DOM) so node tests can run it; the browser side that renders the media is in xmlpack.browser.ts.
import type { Edit } from './style';
import { outToSrc } from './style.ts';
import { SCENE_TIMES } from './director.ts';

export const PKG_FPS = 30;
export const PKG_DIRS = { raw: 'Raw', broll: '01_Assets/B-roll', graphics: '01_Assets/Graphics', backgrounds: '01_Assets/Backgrounds', captions: '01_Assets/Captions', audio: '01_Assets/Audio', source: 'Source' };

export interface Range { s: number; e: number }

/** The same edit on the raw video's own clock: nothing cut out, every shot and word where it was spoken. A shot lasts until the next one. */
export function uncut(edit: Edit, srcDur: number): Edit {
  const at = (t: number) => outToSrc(edit.segs, t);
  const starts = edit.shots.map((s, i) => (i ? at(s.outS) : 0));
  return {
    ...edit, duration: srcDur, segs: [{ srcS: 0, srcE: srcDur, outS: 0, outE: srcDur }], hookEnd: at(edit.hookEnd),
    words: edit.words.map((w) => ({ ...w, s: at(w.s), e: Math.max(at(w.s), at(w.e - 1e-4)) })),
    shots: edit.shots.map((s, i) => ({ ...s, outS: starts[i], outE: starts[i + 1] ?? srcDur })),
    caps: edit.caps.map((c) => ({ ...c, outS: at(c.outS), outE: Math.max(at(c.outS), at(c.outE - 1e-4)), words: c.words.map((w) => ({ ...w, s: at(w.s), e: Math.max(at(w.s), at(w.e - 1e-4)) })) })),
  };
}

/** A placed clip on the raw video's clock: from where it starts to where it ends, or to its last frame if that comes first (Premiere can't hold it). */
export function clipRange(s: number, e: number, from: number, media: Pick<PkgMedia, 'kind' | 'dur'>): Range {
  return { s, e: media.kind === 'video' ? Math.min(e, s + Math.max(0, media.dur - from)) : e };
}

/** A clip covering a rectangle, centred on it. What spills over is hidden by the layout's page above it. */
export const coverPlace = (r: { x: number; y: number; w: number; h: number }, m: Pick<PkgMedia, 'w' | 'h'>): Place => ({ scale: Math.max(r.w / m.w, r.h / m.h) * 100, x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** One see-through still per state of a shot's graphics: a new one each time a line or card comes in (or at an extra moment). t: the moment to draw it, once it has landed. */
export function graphicStills(edit: Edit, extra: number[] = []): (Range & { t: number; shot: number; first: boolean })[] {
  return edit.shots.flatMap((s, shot) => {
    const at = new Set<number>(extra), len = s.outE - s.outS;
    if (s.scene) {
      const typing = s.scene.graphic?.kind === 'count'; // a counter is drawn once, at its final number
      const walk = (x: unknown): void => {
        if (Array.isArray(x)) return x.forEach(walk);
        if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (k !== 'start' && !typing && SCENE_TIMES.has(k) && typeof v === 'number') at.add(v); else walk(v); }
      };
      walk(s.scene);
    } else if (s.mg?.kind === 'hook') at.add(s.outS + s.mg.end);
    else if (s.mg?.kind === 'word') at.add(s.outS + Math.min(len - 0.05, 2.8)); // render.ts lockEnd: the captions take over again
    const cuts = [s.outS];
    for (const t of [...at].sort((a, b) => a - b)) if (t > cuts.at(-1)! + 0.25 && t < s.outE - 0.25) cuts.push(t);
    cuts.push(s.outE);
    return cuts.slice(0, -1).map((a, i) => {
      const e = cuts[i + 1], n = e - a;
      // drawn just before the next one starts to move (cards and arrows lean in early, words don't); an automatic layout fades out at its end, so it is drawn earlier
      return { s: a, e, shot, first: i === 0, t: s.scene ? Math.max(a + n / 2, e - (s.scene.graphic && s.scene.graphic.kind !== 'text' ? 0.16 : s.skin ? 0.1 : 0.03)) : a + Math.min(n * 0.65, 1.6) };
    });
  });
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

export interface PkgMedia { path: string; w: number; h: number; dur: number; kind: 'video' | 'image' | 'audio'; silent?: boolean; /** 1 = a mono voice. */ channels?: number }
/** Where the raw frame sits: percent size and its centre, in sequence pixels. */
export interface Place { scale: number; x: number; y: number }
export interface Still { media: PkgMedia; s: number; e: number; /** Comes in as keyframes: a small scale and fade, or only the fade when it reaches the frame's edge. */ enter?: 'pop' | 'fade' }
export interface PkgXmlOpts {
  /** Already on the raw video's clock (uncut). */
  edit: Edit; name: string; W: number; H: number;
  /** Absolute Mac folder the ZIP is unzipped into, e.g. /Users/me/Downloads (paths start with the package folder). Empty = Premiere asks once. */
  root: string;
  main: PkgMedia;
  /** One per shot: how the main video is framed at its start and at its end. */
  places: { from: Place; to: Place }[];
  /** place: where a clip that isn't full frame sits (a window of the layout, or the small corner picture). */
  brolls: { media: PkgMedia; s: number; e: number; in: number; place?: Place }[];
  backgrounds: Still[]; graphics: Still[]; captions: Still[];
  music?: PkgMedia; sfx?: PkgMedia;
  /** The captions as text, and a picture that says how to use them: both only in the Project panel. */
  srt?: { path: string; cues: { s: number; e: number; text: string }[]; help: PkgMedia };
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

/** One clip on the timeline, in frames: what both the XML and the Premiere project are written from. */
export interface Key { f: number; v: number }
export interface PkgClip {
  id: string; media: PkgMedia; start: number; end: number; in: number; label: string;
  /** Live Motion and Opacity; two keys = animated, f counted from the clip's start. */
  scale?: Key[]; pos?: { f: number; x: number; y: number }[]; opacity?: Key[];
}
export interface PkgTrack { name: string; clips: PkgClip[] }

export function layers(o: PkgXmlOpts): { end: number; video: PkgTrack[]; audio: PkgTrack[] } {
  const { edit } = o, end = f(edit.duration);
  const len = (s: Range) => f(s.e) > f(s.s);
  const main = edit.shots.flatMap((s, i): PkgClip[] => {
    const start = f(s.outS), stop = Math.min(end, f(s.outE)); if (stop <= start) return [];
    const p = o.places[i], last = stop - start, moves = Math.abs(p.to.scale - p.from.scale) > 0.05;
    return [{ id: `v1-${i + 1}`, media: o.main, start, end: stop, in: start, label: s.layout === 'punch' ? 'Mango' : 'Iris',
      scale: moves ? [{ f: 0, v: p.from.scale }, { f: last, v: p.to.scale }] : [{ f: 0, v: p.to.scale }],
      pos: moves ? [{ f: 0, x: p.from.x, y: p.from.y }, { f: last, x: p.to.x, y: p.to.y }] : [{ f: 0, x: p.to.x, y: p.to.y }] }];
  });
  const stills = (id: string, list: Still[], label: string) => list.filter(len).map((c, i): PkgClip => {
    const start = f(c.s), stop = Math.min(end, f(c.e)), n = Math.min(8, stop - start - 1);
    return { id: `${id}-${i + 1}`, media: c.media, start, end: stop, in: 0, label, ...(c.enter && n > 2 && { scale: [{ f: 0, v: c.enter === 'pop' ? 90 : 100 }, { f: n, v: 100 }], opacity: [{ f: 0, v: 0 }, { f: n, v: 100 }] }) };
  }).filter((c) => c.end > c.start);
  const clips = o.brolls.filter(len).map((c, i): PkgClip => ({ id: `v2-${i + 1}`, media: { ...c.media, silent: true }, start: f(c.s), end: Math.min(end, f(c.e)), in: f(c.in), label: 'Forest', scale: [{ f: 0, v: c.place?.scale ?? Math.max(o.W / c.media.w, o.H / c.media.h) * 100 }], ...(c.place && { pos: [{ f: 0, x: c.place.x, y: c.place.y }] }) }));
  const bed = (id: string, m: PkgMedia | undefined, label: string): PkgClip[] => (m ? [{ id, media: m, start: 0, end, in: 0, label }] : []);
  return {
    end,
    video: [{ name: 'V1 Main video', clips: main }, { name: 'V2 B-roll', clips }, { name: 'V3 Background', clips: stills('v3', o.backgrounds, 'Lavender') }, { name: 'V4 Text + graphics', clips: stills('v4', o.graphics, 'Violet') }, { name: 'V5 Captions', clips: stills('v5', o.captions, 'Rose') }],
    audio: [{ name: 'A1 Voice', clips: bed('a1-1', o.main.silent ? undefined : o.main, 'Iris') }, { name: 'A2 Music', clips: bed('a2-1', o.music, 'Caribbean') }, { name: 'A3 SFX', clips: bed('a3-1', o.sfx, 'Cerulean') }],
  };
}

export function buildLayeredXml(o: PkgXmlOpts): string {
  const { end, video, audio } = layers(o);
  const rate = `<rate><timebase>${PKG_FPS}</timebase><ntsc>FALSE</ntsc></rate>`;
  const ids = new Map<string, string>();
  const fileXml = (m: PkgMedia, dur: number) => {
    const had = ids.get(m.path); if (had) return `<file id="${had}"/>`;
    const id = `file-${ids.size + 1}`; ids.set(m.path, id);
    const vid = m.kind === 'audio' ? '' : `<video><samplecharacteristics>${rate}<width>${m.w}</width><height>${m.h}</height></samplecharacteristics></video>`;
    // B-roll is declared silent: stock clips often have no sound, and a declared-but-missing audio stream makes Premiere mark the file offline.
    const aud = m.kind === 'image' || m.silent ? '' : `<audio><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio>`;
    return `<file id="${id}"><name>${esc(base(m.path))}</name><pathurl>${pathUrl(o.root, m.path)}</pathurl>${rate}<duration>${dur}</duration><media>${vid}${aud}</media></file>`;
  };
  const len = (c: PkgClip) => (c.media.kind === 'image' ? c.end - c.start : Math.max(f(c.media.dur), c.in + c.end - c.start));
  const keyed = (id: string, name: string, c: PkgClip, ks: { f: number; v: string }[], range = '') => `<parameter authoringApp="PremierePro"><parameterid>${id}</parameterid><name>${name}</name>${range}<value>${ks[0].v}</value>${ks.length > 1 ? ks.map((k) => `<keyframe><when>${c.in + k.f}</when><value>${k.v}</value></keyframe>`).join('') : ''}</parameter>`;
  const effect = (name: string, id: string, params: string) => `<filter><effect><name>${name}</name><effectid>${id}</effectid><effectcategory>motion</effectcategory><effecttype>motion</effecttype><mediatype>video</mediatype>${params}</effect></filter>`;
  const fx = (c: PkgClip) => {
    // xmeml's centre is an offset from the middle, counted in source frames
    const pos = c.pos?.map((k) => ({ f: k.f, v: `<horiz>${((k.x - o.W / 2) / c.media.w).toFixed(6)}</horiz><vert>${((k.y - o.H / 2) / c.media.h).toFixed(6)}</vert>` }));
    const m = (c.scale ? keyed('scale', 'Scale', c, c.scale.map((k) => ({ f: k.f, v: k.v.toFixed(3) })), '<valuemin>0</valuemin><valuemax>1000</valuemax>') : '') + (pos ? keyed('center', 'Center', c, pos) : '');
    return (m && effect('Basic Motion', 'basic', m)) + (c.opacity ? effect('Opacity', 'opacity', keyed('opacity', 'opacity', c, c.opacity.map((k) => ({ f: k.f, v: String(k.v) })), '<valuemin>0</valuemin><valuemax>100</valuemax>')) : '');
  };
  const item = (c: PkgClip, extra: string, id = c.id) => `<clipitem id="${id}"><name>${esc(base(c.media.path))}</name><enabled>TRUE</enabled><duration>${len(c)}</duration>${rate}<start>${c.start}</start><end>${c.end}</end><in>${c.in}</in><out>${c.in + c.end - c.start}</out>${c.media.kind === 'image' ? '<alphatype>straight</alphatype>' : ''}${fileXml(c.media, len(c))}${extra}<labels><label2>${c.label}</label2></labels></clipitem>`;
  const track = (name: string, clips: string[], attr = '', tail = '') => `<track MZ.TrackName="${esc(name)}"${attr}><enabled>TRUE</enabled><locked>FALSE</locked>${clips.join('')}${tail}</track>`;
  // stereo: Premiere writes one track per channel and joins the pair by these attributes
  const stereo = (t: PkgTrack) => [1, 2].map((ch) => track(t.name, t.clips.map((c, i) => item(c, `<sourcetrack><mediatype>audio</mediatype><trackindex>${ch}</trackindex></sourcetrack>${[1, 2].map((n) => `<link><linkclipref>${c.id}-ch${n}</linkclipref><mediatype>audio</mediatype><trackindex>${n}</trackindex><clipindex>${i + 1}</clipindex><groupindex>1</groupindex></link>`).join('')}`, `${c.id}-ch${ch}`)), ` currentExplodedTrackIndex="${ch - 1}" totalExplodedTrackCount="2" premiereTrackType="Stereo"`, `<outputchannelindex>${ch}</outputchannelindex>`)).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE xmeml>
<xmeml version="4"><sequence id="seq-1"><name>${esc(o.name)}</name><duration>${end}</duration>${rate}<media><video><format><samplecharacteristics>${rate}<width>${o.W}</width><height>${o.H}</height><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics></format>${video.map((t) => track(t.name, t.clips.map((c) => item(c, fx(c))))).join('')}</video><audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics></format>${audio.map(stereo).join('')}</audio></media></sequence></xmeml>`;
}

export const readme = (name: string, project: string, root: string) => `${name} — Premiere package from Agentix Arena

1. Unzip this file. You get the folder "${name}". Keep everything inside it together.
2. Open ${project} (Premiere 27 or newer).
   Older Premiere: File > Import > ${name}/${PKG_DIRS.source}/${name}.xml
${root ? `3. Everything links by itself when you unzip into:\n   ${root}\n   Anywhere else, Premiere asks for the video: press Locate and pick it in this folder.` : '3. Premiere asks for the video and sound: press Locate and pick them inside this folder.\n   (Set "Mac folder" in the Arena export panel to skip this next time.)'}

Layers, top to bottom
  V5 Captions         01_Assets/Captions/ (see-through PNG per word)
  V4 Text + graphics  01_Assets/Graphics/ (see-through PNG per title or graphic; Scale and Opacity keyframes)
  V3 Background       01_Assets/Backgrounds/ (behind full-screen graphics)
  V2 B-roll           01_Assets/B-roll/
  V1 Main video       Raw/ (your original file, cut where the shot changes; Scale and Position are live)
  A1 Voice            Raw/ (the whole original audio, not cut)
  A2 Music            01_Assets/Audio/
  A3 SFX              01_Assets/Audio/
To retype the captions: Project panel > bin "08 Text edit" > drag the .srt onto the timeline, then hide V5 Captions (its eye icon).
The same file: ${PKG_DIRS.source}/${name}.srt.
`;
