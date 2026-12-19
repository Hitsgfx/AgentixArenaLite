// Browser side of the Premiere package: renders the graphics MP4, caption PNGs and audio WAVs, then zips them with the XML.
import type { Edit } from './style';
import type { Pack } from './packs';
import type { Project } from './db';
import type { RenderOpts } from './render';
import { renderFrame } from './render';
import { exportMp4, buildSrt, textFonts } from './export';
import { buildBed, toWav, type SoundSettings } from './sound';
import { loadFonts } from './text';
import { makeZip, type ZipEntry } from './zip';
import { buildLayeredXml, graphicRanges, capStills, readme, PKG_DIRS, PKG_FPS, type PkgMedia, type Range } from './xmlpack';

export const MAC_FOLDER_KEY = 'agentix.macFolder';
export const getMacFolder = () => { try { return localStorage.getItem(MAC_FOLDER_KEY) ?? ''; } catch { return ''; } };
export const setMacFolder = (v: string) => { try { localStorage.setItem(MAC_FOLDER_KEY, v.trim()); } catch { /* private mode */ } };

const safe = (n: string) => n.replace(/[/\\:*?"<>|]+/g, '_').trim() || 'file';

export interface PackageOpts {
  project: Project; edit: Edit; pack: Pack; W: number; H: number; pkgName: string;
  look: Pick<RenderOpts, 'capStyle' | 'key' | 'bg' | 'photo' | 'text' | 'cutout' | 'motion' | 'textLayer' | 'fx' | 'fxText' | 'pics'>;
  sound: SoundSettings;
  upload: (sr: number) => Promise<AudioBuffer | null>;
  user: (sr: number) => Promise<{ t: number; buf: AudioBuffer }[]>;
  root: string;
  onProgress: (p: number, step: string) => void;
  signal?: AbortSignal;
}

export async function buildPackage(o: PackageOpts): Promise<{ zip: Blob; missing: string[] }> {
  const { project: p, edit, W, H } = o;
  if (!p.file) throw new Error('The video was removed from this project. Re-attach it first.');
  const pkg = safe(o.pkgName);
  const at = (dir: string, name: string) => `${pkg}/${dir}/${name}`;
  const entries: ZipEntry[] = [];
  const missing: string[] = [];

  // V1 / A1
  const main: PkgMedia = { path: at(PKG_DIRS.raw, safe(p.fileName)), w: p.srcW, h: p.srcH, dur: p.srcDur, kind: 'video' };
  entries.push({ path: main.path, data: p.file });

  // V2: B-roll files used by full-frame B-roll shots
  const brolls = new Map<string, PkgMedia>();
  const names = new Set<string>();
  for (const s of edit.shots) {
    if (s.layout !== 'broll' || !s.broll || s.broll.mode === 'split' || brolls.has(s.broll.id)) continue;
    const a = p.brolls?.find((x) => x.id === s.broll!.id);
    if (!a?.blob) { missing.push(a?.name ?? s.broll.id); continue; }
    let n = safe(a.name);
    for (let k = 2; names.has(n); k++) n = safe(a.name).replace(/(\.[^.]+)?$/, `_${k}$1`);
    names.add(n);
    const m: PkgMedia = { path: at(PKG_DIRS.broll, n), w: a.w, h: a.h, dur: a.dur, kind: a.kind };
    brolls.set(a.id, m);
    entries.push({ path: m.path, data: a.blob });
  }

  // V3: the rendered look (no captions, no sound) where Premiere can't rebuild it from the clips
  const overlays: Range[] = (p.timeline?.tracks ?? [])
    .filter((t) => !t.hidden && (t.kind === 'broll' || t.kind === 'media' || t.kind === 'text'))
    .flatMap((t) => t.items).filter((i) => i.props.auto !== true).map((i) => ({ s: i.start, e: i.end }));
  const ranges = graphicRanges(edit, { keyed: !!o.look.key, great: o.look.motion === 'great' || !!o.look.fx?.length, overlays });
  let graphics: { media: PkgMedia; ranges: Range[] } | undefined;
  if (ranges.length) {
    o.onProgress(0, 'Rendering graphics (V3)');
    const { blob } = await exportMp4({
      file: p.file, edit, pack: o.pack, W, H, face: p.face, captions: false, audio: null, bed: null,
      look: o.look, brolls: p.brolls, timeline: p.timeline, signal: o.signal, onProgress: (x) => o.onProgress(x * 0.7, 'Rendering graphics (V3)'),
    });
    const media: PkgMedia = { path: at(PKG_DIRS.graphics, `${pkg}_graphics.mp4`), w: W, h: H, dur: edit.duration, kind: 'video', silent: true };
    entries.push({ path: media.path, data: blob });
    graphics = { media, ranges };
  }

  // V4: caption stills on a transparent frame
  const captions: { media: PkgMedia; s: number; e: number }[] = [];
  if (p.captions) {
    await loadFonts(textFonts(o.look.text));
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    const stills = capStills(edit);
    for (let i = 0; i < stills.length; i++) {
      if (o.signal?.aborted) throw new Error('cancelled');
      const st = stills[i];
      ctx.clearRect(0, 0, W, H);
      renderFrame(ctx, W, H, null, edit, o.pack, { ...o.look, key: null, face: p.face, captions: true, t: st.t, frameIdx: Math.round(st.t * PKG_FPS), only: 'captions' });
      if (!hasInk(ctx, W, H)) continue;
      const png = await new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('PNG failed'))), 'image/png'));
      const media: PkgMedia = { path: at(PKG_DIRS.captions, `cap_${String(captions.length + 1).padStart(4, '0')}.png`), w: W, h: H, dur: st.e - st.s, kind: 'image' };
      entries.push({ path: media.path, data: png });
      captions.push({ media, s: st.s, e: st.e });
      o.onProgress(0.7 + 0.15 * ((i + 1) / stills.length), 'Caption stills (V4)');
    }
  }

  // A2 music, A3 effects: separate WAVs so each has its own fader
  // shortcut: hand-made timeline music/sfx items are not in A2/A3 yet (export.ts keeps them private); add when Lane 3 lands.
  o.onProgress(0.86, 'Music + SFX (A2, A3)');
  const sr = 48000;
  let music: PkgMedia | undefined, sfx: PkgMedia | undefined;
  if (o.sound.music !== 'off') {
    const b = await buildBed(edit, { ...o.sound, sfx: [] }, { sr, group: o.pack.group, upload: await o.upload(sr) });
    if (b) { music = { path: at(PKG_DIRS.audio, `${pkg}_music.wav`), w: 0, h: 0, dur: edit.duration, kind: 'audio' }; entries.push({ path: music.path, data: toWav(b.buf) }); }
  }
  const user = await o.user(sr);
  if (o.sound.sfx.length || user.length) {
    const b = await buildBed(edit, { ...o.sound, music: 'off' }, { sr, group: o.pack.group, user });
    if (b) { sfx = { path: at(PKG_DIRS.audio, `${pkg}_sfx.wav`), w: 0, h: 0, dur: edit.duration, kind: 'audio' }; entries.push({ path: sfx.path, data: toWav(b.buf) }); }
  }

  const xml = buildLayeredXml({ edit, name: p.name, W, H, root: o.root, main, brolls, graphics, captions, music, sfx });
  entries.push({ path: at(PKG_DIRS.source, `${pkg}.xml`), data: xml });
  entries.push({ path: at(PKG_DIRS.source, `${pkg}.srt`), data: buildSrt(edit) });
  entries.push({ path: `${pkg}/README.txt`, data: readme(pkg, o.root) + (missing.length ? `\nNot included (not downloaded to this device): ${missing.join(', ')}\n` : '') });

  o.onProgress(0.9, 'Packing ZIP');
  const zip = await makeZip(entries, (x) => o.onProgress(0.9 + 0.1 * x, 'Packing ZIP'));
  return { zip, missing };
}

/** Any visible pixel? Samples a grid so empty frames (caption hidden by a hook) are skipped fast. */
function hasInk(ctx: CanvasRenderingContext2D, W: number, H: number): boolean {
  const d = ctx.getImageData(0, 0, W, H).data;
  for (let i = 3; i < d.length; i += 4 * 7) if (d[i] > 8) return true;
  return false;
}
