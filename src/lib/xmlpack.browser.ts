// Browser side of the Premiere package: draws the background, graphics and caption PNGs and the audio WAVs, then zips them with the XML,
// the Premiere project and the subtitles.
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';
import type { Edit, Shot } from './style';
import { outToSrc } from './style';
import type { Pack } from './packs';
import type { Project } from './db';
import { makeAsset, type BrollAsset } from './broll';
import { clearExportCache, driveIds, driveSizes, fetchForExport } from './clipcache';
import { clipWindows } from './layouts';
import type { FrameSrc, RenderOpts } from './render';
import { renderFrame } from './render';
import { covers } from './director';
import { drawOverlays, itemSpan } from './overlay';
import { buildSrt, textFonts } from './export';
import { buildBed, toWav, type SoundSettings } from './sound';
import { loadFonts } from './text';
import { makeZip, type ZipEntry } from './zip';
import { buildLayeredXml, clipRange, coverPlace, graphicStills, capStills, readme, uncut, PKG_DIRS, PKG_FPS, type PkgMedia, type PkgXmlOpts, type Place, type Still } from './xmlpack';
import { buildPrproj } from './prproj';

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

  // V1 / A1: the original file, whole
  const audioTrack = await new Input({ source: new BlobSource(p.file), formats: ALL_FORMATS }).getPrimaryAudioTrack().catch(() => null);
  const main: PkgMedia = { path: at(PKG_DIRS.raw, safe(p.fileName)), w: p.srcW, h: p.srcH, dur: p.srcDur, kind: 'video', ...(audioTrack ? { channels: audioTrack.numberOfChannels } : { silent: true }) };
  entries.push({ path: main.path, data: p.file });
  const whole = uncut(edit, p.srcDur), src = (t: number) => outToSrc(edit.segs, t), srcEnd = (t: number) => (t >= edit.duration - 1e-3 ? p.srcDur : outToSrc(edit.segs, t));

  // V2: full-frame B-roll shots and the clips placed by hand or matched from Drive, as their own files
  const hand = (p.timeline?.tracks ?? []).filter((t) => !t.hidden).flatMap((t) => t.items.filter((i) => i.props.auto !== true).map((i) => ({ kind: t.kind, muted: t.muted, i })));
  const placedClips = hand.filter((h) => (h.kind === 'broll' || h.kind === 'media') && !h.muted), driveClips = new Map<string, BrollAsset>();
  const wanted = p.timeline ? driveIds(p.timeline).filter((id) => placedClips.some((h) => h.i.asset?.id === id)) : [];
  if (wanted.length) {
    try {
      const got = await fetchForExport(wanted, o.signal, { sizes: driveSizes(p.timeline!), onProgress: (x) => o.onProgress(0.1 * x, 'Downloading Drive clips') });
      for (const id of wanted) {
        const b = got.get(id), name = String(placedClips.find((h) => h.i.asset?.id === id)!.i.props.name ?? `${id}.mp4`);
        try { if (b) driveClips.set(id, { ...(await makeAsset(new File([b], name, { type: b.type }))), id }); } catch { /* not a clip this browser can read: listed as missing below */ }
      }
    } finally { clearExportCache(); }
  }
  const drawnAt = graphicStills(edit), stillAt = (s: Shot) => drawnAt.filter((x) => edit.shots[x.shot] === s).at(-1)!.t; // when V4 draws a shot's last picture
  const files = new Map<string, PkgMedia>(), names = new Set<string>(), brolls: PkgXmlOpts['brolls'] = [];
  const clip = (id: string, s: number, e: number, from: number, name?: unknown, place?: (m: PkgMedia) => Place) => {
    const a = p.brolls?.find((x) => x.id === id) ?? driveClips.get(id);
    if (!a?.blob) { missing.push(a?.name ?? String(name ?? id)); return; }
    let m = files.get(id);
    if (!m) {
      let n = safe(a.name);
      for (let k = 2; names.has(n); k++) n = safe(a.name).replace(/(\.[^.]+)?$/, `_${k}$1`);
      names.add(n); m = { path: at(PKG_DIRS.broll, n), w: a.w, h: a.h, dur: a.dur, kind: a.kind }; files.set(id, m); entries.push({ path: m.path, data: a.blob });
    }
    brolls.push({ media: m, ...clipRange(s, e, from, m), in: from, ...(place && { place: place(m) }) });
  };
  edit.shots.forEach((s, i) => { if (s.layout === 'broll' && s.broll && s.broll.mode !== 'split') clip(s.broll.id, whole.shots[i].outS, whole.shots[i].outE, 0); });
  for (const { i } of placedClips) {
    const span = i.asset && i.asset.kind !== 'gen' && itemSpan(p.timeline!, i, edit.segs); if (!span) continue; // its words were cut out
    const shot = edit.shots.find((x) => span.start >= x.outS - 1e-3 && span.start < x.outE), n = (k: string, d: number) => (typeof i.props[k] === 'number' ? (i.props[k] as number) : d);
    const place = typeof i.props.win === 'string' && shot ? (m: PkgMedia) => {
      // the window as it stands in this shot's picture; a strip of them counts as one
      const t = stillAt(shot), rs = clipWindows(i.props.win as string, W, H, t - shot.outS, t), x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y));
      return coverPlace({ x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y }, m);
    } : i.props.mode === 'pip' ? (m: PkgMedia): Place => ({ scale: ((0.4 * W) / m.w) * 100 * n('scale', 1), x: n('x', 0.72) * W, y: n('y', 0.28) * H }) : undefined;
    clip(i.asset!.id, src(span.start), srcEnd(span.end), i.srcIn ?? 0, i.props.name, place);
  }
  brolls.sort((a, b) => a.s - b.s);
  brolls.forEach((b, i) => { if (brolls[i + 1]) b.e = Math.min(b.e, brolls[i + 1].s); }); // one track: the next clip ends the one before

  await loadFonts(textFonts(o.look.text));
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  const png = () => new Promise<Blob>((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error('PNG failed'))), 'image/png'));
  const flat = (c: string): FrameSrc => { const f = document.createElement('canvas'); f.width = 2; f.height = 2; const g = f.getContext('2d')!; g.fillStyle = c; g.fillRect(0, 0, 2, 2); return { img: f, w: p.srcW, h: p.srcH }; };
  const black = flat('#000'), white = flat('#fff'), pack: Pack = { ...o.pack, grain: 0 };
  // The raw file stays untouched, so nothing that needs the speaker cut out of it: a word behind him becomes a title in front.
  const drawn: Edit = { ...edit, shots: edit.shots.map((s): Shot => (s.layout === 'behind' ? { ...s, layout: 'full', mg: { kind: 'word', small: '', big: s.behind ?? s.kw } } : s)) };
  const look: Partial<RenderOpts> = { ...o.look, key: null, cutout: false, motion: undefined };
  const frame = (e: Edit, t: number, under: FrameSrc, base: string, more: Partial<RenderOpts> = {}) => {
    ctx.clearRect(0, 0, W, H);
    renderFrame(ctx, W, H, under, e, pack, { ...look, face: p.face, captions: false, capStyle: o.look.capStyle, t, frameIdx: Math.round(t * PKG_FPS), base, ...more });
    if (p.timeline && !more.place) drawOverlays(ctx, W, H, p.timeline, t, { frame: () => null, pack, text: o.look.text, capStyle: o.look.capStyle }, ['text']);
  };

  // V1 framing: where the app puts the speaker at the start and at the end of each shot
  const places = drawn.shots.map((s) => {
    const len = s.outE - s.outS;
    const at = (t: number): { place: Place; seen: boolean } => {
      let got: Place | undefined; const place: RenderOpts['place'] = (x) => { got = { scale: (x.dw / p.srcW) * 100, x: x.dx + x.dw / 2, y: x.dy + x.dh / 2 }; };
      frame(drawn, t, black, '#000', { place }); const seen = !!got;
      if (!got) frame({ ...drawn, shots: [{ ...s, layout: 'full', zoom: 1, scene: undefined, panel: undefined, mg: undefined, broll: undefined }] }, t, black, '#000', { place });
      return { place: got!, seen };
    };
    const a = at(s.outS + Math.min(len / 2, 0.6)), b = at(s.outE - Math.min(len / 4, 0.05));
    return { from: a.place, to: b.place, seen: a.seen };
  });

  const stillsOf = new Map<string, FrameSrc | null>(); // a card's or a split's clip, as one picture
  const cardFrame = async (s: Shot) => { if (!s.broll || (s.layout === 'broll' && s.broll.mode !== 'split')) return null; if (!stillsOf.has(s.broll.id)) { const a = p.brolls?.find((x) => x.id === s.broll!.id); stillsOf.set(s.broll.id, a?.blob ? await firstFrame(a) : null); } return stillsOf.get(s.broll.id)!; };

  // V3: the page behind a full-screen graphic, one picture for all of them
  const backgrounds: Still[] = [], pages = new Map<string, PkgMedia>();
  for (const [i, s] of drawn.shots.entries()) {
    if (!covers(s.scene) || places[i].seen || s.scene!.desk) continue;
    const key = s.scene!.look ?? 'paper'; let media = pages.get(key);
    if (!media) {
      frame({ ...drawn, shots: [{ ...s, panel: undefined, scene: { start: s.scene!.start, on: 'page', ...(s.scene!.look && { look: s.scene!.look }) } }] }, s.outE - 0.05, black, '#000', { captions: false });
      media = { path: at(PKG_DIRS.backgrounds, `background_${pages.size + 1}.png`), w: W, h: H, dur: 1, kind: 'image' }; pages.set(key, media); entries.push({ path: media.path, data: await png() });
    }
    backgrounds.push({ media, s: whole.shots[i].outS, e: whole.shots[i].outE });
  }

  // V4: every title and graphic on a see-through frame
  // where a clip plays it is black, then white, like the speaker: what the app draws under it goes, what it draws over it stays, and V2 shows through
  const holes = (t: number, c: FrameSrc): Partial<RenderOpts> => ({ under: (g) => { if (p.timeline) drawOverlays(g, W, H, p.timeline, t, { frame: () => c, pack, capStyle: o.look.capStyle }, ['broll', 'media']); } });
  const graphics: Still[] = [], texts = [...hand.filter((h) => h.kind === 'text').flatMap(({ i }) => [i.start, i.end]), ...placedClips.flatMap(({ i }) => { const r = itemSpan(p.timeline!, i, edit.segs); return r ? [r.start, r.end] : []; })], clipStarts = placedClips.flatMap(({ i }) => itemSpan(p.timeline!, i, edit.segs)?.start ?? []);
  const list = graphicStills(drawn, texts);
  for (const st of list) frame(drawn, st.t, black, '#000'); // asks for every font once
  await document.fonts.ready;
  for (const [i, st] of list.entries()) {
    if (o.signal?.aborted) throw new Error('cancelled');
    const s = drawn.shots[st.shot], card = await cardFrame(s), more = { noPage: !s.scene?.desk, broll: () => card }, next = list[i + 1];
    // the moment before a clip comes into its window is too short for the title to land: drawn as it will stand, without the clip
    const early = next?.shot === st.shot && clipStarts.some((x) => Math.abs(x - st.e) < 0.01), t = early ? next.t : st.t, hole = (c: FrameSrc) => (early ? {} : holes(t, c));
    frame(drawn, t, black, '#000', { ...more, ...hole(black) }); const a = ctx.getImageData(0, 0, W, H);
    frame(drawn, t, white, '#fff', { ...more, ...hole(white) }); const ink = seeThrough(a.data, ctx.getImageData(0, 0, W, H).data);
    o.onProgress(0.6 * ((i + 1) / list.length), 'Text + graphics (V4)');
    if (!ink) continue;
    ctx.putImageData(a, 0, 0);
    const media: PkgMedia = { path: at(PKG_DIRS.graphics, `text_${String(graphics.length + 1).padStart(3, '0')}.png`), w: W, h: H, dur: 1, kind: 'image' };
    entries.push({ path: media.path, data: await png() });
    // drawn right to the frame's edge (a shade under a title, a window layout): scaling it in would show that edge
    const corners = [0, W - 1, (H - 1) * W, H * W - 1].map((k) => a.data[k * 4 + 3]), edge = corners.some((x) => x > 8);
    // a whole page cuts in: the speaker is already placed small in its window, so a fade would show him with black around him
    graphics.push({ media, s: src(st.s), e: srcEnd(st.e), ...(st.first && !corners.every((x) => x > 250) && { enter: edge ? 'fade' : 'pop' }) });
  }

  // V5: caption stills on a transparent frame
  const captions: Still[] = [];
  if (p.captions) {
    const stills = capStills(edit);
    for (let i = 0; i < stills.length; i++) {
      if (o.signal?.aborted) throw new Error('cancelled');
      const st = stills[i];
      ctx.clearRect(0, 0, W, H);
      renderFrame(ctx, W, H, null, edit, o.pack, { ...o.look, key: null, face: p.face, captions: true, t: st.t, frameIdx: Math.round(st.t * PKG_FPS), only: 'captions' });
      if (!hasInk(ctx, W, H)) continue;
      const media: PkgMedia = { path: at(PKG_DIRS.captions, `cap_${String(captions.length + 1).padStart(4, '0')}.png`), w: W, h: H, dur: 1, kind: 'image' };
      entries.push({ path: media.path, data: await png() });
      captions.push({ media, s: src(st.s), e: Math.max(src(st.s), src(st.e - 1e-4)) });
      o.onProgress(0.6 + 0.25 * ((i + 1) / stills.length), 'Captions (V5)');
    }
  }

  // A2 music, A3 effects: separate WAVs so each has its own fader
  // shortcut: hand-made timeline music/sfx items are not in A2/A3 yet (export.ts keeps them private); add when Lane 3 lands.
  o.onProgress(0.86, 'Music + SFX (A2, A3)');
  const sr = 48000;
  let music: PkgMedia | undefined, sfx: PkgMedia | undefined;
  if (o.sound.music !== 'off') {
    const b = await buildBed(whole, { ...o.sound, sfx: [] }, { sr, group: o.pack.group, upload: await o.upload(sr) });
    if (b) { music = { path: at(PKG_DIRS.audio, `${pkg}_music.wav`), w: 0, h: 0, dur: whole.duration, kind: 'audio' }; entries.push({ path: music.path, data: toWav(b.buf) }); }
  }
  const user = (await o.user(sr)).map((u) => ({ ...u, t: src(u.t) }));
  if (o.sound.sfx.length || user.length) {
    const b = await buildBed(whole, { ...o.sound, music: 'off' }, { sr, group: o.pack.group, user });
    if (b) { sfx = { path: at(PKG_DIRS.audio, `${pkg}_sfx.wav`), w: 0, h: 0, dur: whole.duration, kind: 'audio' }; entries.push({ path: sfx.path, data: toWav(b.buf) }); }
  }

  helpCard(ctx, W, H);
  const help: PkgMedia = { path: at(PKG_DIRS.source, 'HOW TO - edit the captions.png'), w: W, h: H, dur: 1, kind: 'image' };
  entries.push({ path: help.path, data: await png() });
  const srt = { path: at(PKG_DIRS.source, `${pkg}.srt`), help, cues: whole.caps.map((c) => ({ s: c.outS, e: c.outE, text: c.words.map((w) => w.w.trim()).join(' ') })) };
  const x: PkgXmlOpts = { edit: whole, name: p.name, W, H, root: o.root, main, places, brolls, backgrounds, graphics, captions, music, sfx, srt };
  const project = `${safe(p.name)}_Agentix.prproj`, { default: template } = await import('./prproj.template.json');
  entries.push({ path: `${pkg}/${project}`, data: await new Response(new Blob([buildPrproj(x, template.xml)]).stream().pipeThrough(new CompressionStream('gzip'))).blob() });
  entries.push({ path: at(PKG_DIRS.source, `${pkg}.xml`), data: buildLayeredXml(x) });
  entries.push({ path: srt.path, data: buildSrt(whole) });
  entries.push({ path: `${pkg}/README.txt`, data: readme(pkg, project, o.root) + (missing.length ? `\nNot included (not downloaded to this device): ${missing.join(', ')}\n` : '') });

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

/** The frame over black and the same frame over white -> the frame alone: the more the two differ, the more see-through. Written into a. False = nothing drawn. */
export function seeThrough(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  let ink = false;
  for (let i = 0; i < a.length; i += 4) {
    const al = 255 - Math.max(0, b[i] - a[i], b[i + 1] - a[i + 1], b[i + 2] - a[i + 2]);
    if (al < 3) { a[i] = a[i + 1] = a[i + 2] = a[i + 3] = 0; continue; }
    if (al > 8) ink = true;
    const k = 255 / al; a[i] *= k; a[i + 1] *= k; a[i + 2] *= k; a[i + 3] = al;
  }
  return ink;
}

/** The card beside the .srt in the Project panel. */
function helpCard(ctx: CanvasRenderingContext2D, W: number, H: number): void {
  const u = Math.min(W / 1080, H / 1080), lines = ['1. Drag the .srt from this bin', '    onto the timeline', '2. Press OK: a caption track', '    appears above the video', '3. Hide V5 Captions', '    (click its eye icon)', '4. Double-click a caption', '    to change its words'];
  ctx.clearRect(0, 0, W, H); ctx.fillStyle = '#141414'; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  const y0 = H / 2 - 400 * u, x0 = W / 2 - 440 * u;
  ctx.fillStyle = '#FF5A1F'; ctx.font = `800 ${84 * u}px Archivo, Arial, sans-serif`; ctx.fillText('EDIT THE CAPTIONS', x0, y0);
  ctx.fillStyle = '#FFFFFF'; ctx.font = `600 ${54 * u}px Arial, sans-serif`; lines.forEach((l, i) => ctx.fillText(l, x0, y0 + (130 + i * 84) * u));
}

/** One picture of a B-roll file, a moment in. */
async function firstFrame(a: BrollAsset): Promise<FrameSrc | null> {
  if (a.kind === 'image') { const b = await createImageBitmap(a.blob!); return { img: b, w: b.width, h: b.height }; }
  const v = document.createElement('video'), url = URL.createObjectURL(a.blob!);
  try {
    await new Promise((res, rej) => { v.muted = true; v.onseeked = res; v.onerror = rej; v.onloadeddata = () => { v.currentTime = Math.min(1, v.duration / 2); }; v.src = url; });
    const b = await createImageBitmap(v); return { img: b, w: b.width, h: b.height };
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}
