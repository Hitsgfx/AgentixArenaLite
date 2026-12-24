// Final check, the browser part: one real picture per shot, drawn like the export, and the measurements finalcheck.ts judges.
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';
import { drawBg, renderFrame, type Face, type RenderOpts } from './render';
import { drawOverlays, itemsAt, type OverlayCtx } from './overlay';
import { BrollPreview, type BrollAsset } from './broll';
import { drivePreviewFrame, previewId } from './clipcache';
import { sharedKeyer } from './keyer';
import { to16kMono } from './media';
import { faceFinder, loadSegmenter } from './segment';
import { load3D } from './three3d';
import { showsBroll } from './layouts';
import { outToSrc, usesCutout, type Edit } from './style';
import { cutMarks, faceMark, layoutMarks, lostMarks, jumpMarks, paceMarks, shotOf, sortMarks, wordMarks, type Box, type Mark, type Moment } from './finalcheck';
import type { Hit } from './text';
import type { Pack } from './packs';
import type { Timeline } from './tracks';

type Look = Pick<RenderOpts, 'capStyle' | 'key' | 'bg' | 'photo' | 'text' | 'cutout' | 'motion' | 'textLayer' | 'fx' | 'fxText' | 'pics'>;
export interface CheckInput {
  file: Blob; edit: Edit; pack: Pack; W: number; H: number; face: Face; captions: boolean; look: Look;
  brolls: BrollAsset[]; timeline?: Timeline; audio: () => Promise<AudioBuffer | null>;
}
export interface Picture { shot: number; t: number; url: string }

const STEP = 0.25, SHOWN = 0.55, PIC = 270;

/** A canvas that also keeps the place of every text drawn on it (faint decoration left out). */
export function recorder(W: number, H: number) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const seen: Box[] = [];
  for (const k of ['fillText', 'strokeText'] as const) {
    const draw = ctx[k].bind(ctx);
    ctx[k] = (s: string, x: number, y: number, max?: number) => {
      if (String(s).trim() && ctx.globalAlpha > SHOWN) {
        const m = ctx.measureText(s), T = ctx.getTransform();
        const at = [[x - m.actualBoundingBoxLeft, y - m.actualBoundingBoxAscent], [x + m.actualBoundingBoxRight, y - m.actualBoundingBoxAscent], [x - m.actualBoundingBoxLeft, y + m.actualBoundingBoxDescent], [x + m.actualBoundingBoxRight, y + m.actualBoundingBoxDescent]]
          .map(([a, b]) => [T.a * a + T.c * b + T.e, T.b * a + T.d * b + T.f]);
        const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
        seen.push({ s: String(s), x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) });
      }
      if (max == null) draw(s, x, y); else draw(s, x, y, max);
    };
  }
  return { c, ctx, take: (f: () => void) => { seen.length = 0; f(); return seen.slice(); } };
}

/** Lettering that is part of the look, not the message: a background pattern, and the small tags naming the subject. */
function decoration(o: Pick<CheckInput, 'pack' | 'W' | 'H'>, rec: ReturnType<typeof recorder>) {
  const { pack, W, H } = o, bg = new Set([0.5, 2, 5].flatMap((t) => rec.take(() => drawBg(rec.ctx, { x: 0, y: 0, w: W, h: H }, { type: 'pack' }, pack, t, null))).map((b) => b.s)), tag = pack.subject.toLowerCase();
  return (b: Box) => bg.has(b.s) || (!!tag && b.s.toLowerCase().includes(tag));
}
/** A word standing behind the speaker is meant to be covered. It is drawn letter by letter, so it is known by its place. */
const notBehind = (hits: Hit[]) => (b: Box) => !hits.some((h) => h.id === 'behind' && (b.x0 + b.x1) / 2 >= h.x && (b.x0 + b.x1) / 2 <= h.x + h.w && (b.y0 + b.y1) / 2 >= h.y && (b.y0 + b.y1) / 2 <= h.y + h.h);
const live = (signal: AbortSignal) => { if (signal.aborted) throw new DOMException('cancelled', 'AbortError'); };

/** Every text of the edit, four times a second, without the video: a few tenths of a second for a whole reel. */
export async function readTexts(o: Pick<CheckInput, 'edit' | 'pack' | 'W' | 'H' | 'face' | 'captions' | 'look' | 'timeline'>, rec: ReturnType<typeof recorder>, signal: AbortSignal): Promise<Moment[]> {
  const { edit, pack, W, H, look, timeline } = o, over: OverlayCtx = { frame: () => null, pack, text: look.text, capStyle: look.capStyle }, out: Moment[] = [], decor = decoration(o, rec);
  for (let t = 0.1; t < edit.duration; t += STEP) {
    const at = { ...look, face: o.face, broll: () => null, key: null, cutout: false, t, frameIdx: 0 }, hits: Hit[] = [], back: Hit[] = [];
    const plain = rec.take(() => renderFrame(rec.ctx, W, H, null, edit, pack, { ...at, captions: false, hits: back }));
    const caps = o.captions ? rec.take(() => renderFrame(rec.ctx, W, H, null, edit, pack, { ...at, captions: true, hits })).slice(plain.length) : [];
    const added = timeline ? rec.take(() => drawOverlays(rec.ctx, W, H, timeline, t, over, ['text'])) : [];
    const cap = caps.length ? undefined : hits.find((h) => h.id === 'caption'); // Mixed captions are drawn on a canvas of their own: only their frame is known
    out.push({ t, caps: cap ? [{ s: 'caption', x0: cap.x, y0: cap.y, x1: cap.x + cap.w, y1: cap.y + cap.h }] : caps, other: [...plain, ...added].filter(notBehind(back)).filter((b) => !decor(b)) });
    if (out.length % 12 === 0) { await new Promise((r) => setTimeout(r)); live(signal); }
  }
  return out;
}

/** Pictures arrive one by one through onPicture; the marks come at the end. */
export async function runCheck(o: CheckInput, onPicture: (p: Picture) => void, signal: AbortSignal): Promise<Mark[]> {
  const { edit, pack, W, H, look, timeline } = o, rec = recorder(W, H);
  const base = { ...look, face: o.face }, over: OverlayCtx = { frame: () => null, pack, text: look.text, capStyle: look.capStyle };
  const moments = await readTexts(o, rec, signal);
  const marks = [...wordMarks(edit), ...paceMarks(edit), ...(o.captions ? lostMarks(edit) : []), ...jumpMarks(edit), ...layoutMarks(moments, edit, W, H)];

  // One picture per shot, at the moment most of its text is up (the last one, when it stays).
  const shots = edit.shots.map((s, shot) => {
    const mine = moments.filter((m) => m.t >= s.outS && m.t <= s.outE - 0.2), size = (m: Moment) => m.other.reduce((n, b) => n + b.s.length, 0);
    const best = mine.reduce<Moment | undefined>((a, m) => (!a || size(m) >= size(a) ? m : a), undefined);
    return { shot, t: best?.t ?? (s.outS + s.outE) / 2 };
  });
  for (const m of marks) if (m.kind === 'title' || m.kind === 'number') m.t = shots[m.shot].t; // "Show me" goes to what the picture shows
  const input = new Input({ source: new BlobSource(o.file), formats: ALL_FORMATS }), clips = new BrollPreview();
  const faces = await faceFinder();
  try {
    if (!look.key && look.cutout && usesCutout(edit)) await loadSegmenter();
    if (look.motion === 'great' || edit.shots.some((s) => s.layout === 'poster' || (s.layout === 'card' && s.card === 'object3d'))) await load3D();
    await clips.sync(o.brolls);
    const v = await input.getPrimaryVideoTrack(); if (!v) throw new Error('No video track');
    const k = Math.min(1, 1080 / Math.max(v.displayWidth, v.displayHeight)), sw = Math.round(v.displayWidth * k), sh = Math.round(v.displayHeight * k);
    const sink = new CanvasSink(v, { width: sw, height: sh, fit: 'fill', poolSize: 2 });
    const small = document.createElement('canvas'), wide = W > H;
    small.width = wide ? Math.round(PIC * W / H) : PIC; small.height = wide ? PIC : Math.round(PIC * H / W);
    for (const { shot, t } of shots) {
      live(signal);
      const srcT = outToSrc(edit.segs, t), fr = await sink.getCanvas(srcT), raw = fr ? { img: fr.canvas as CanvasImageSource, w: sw, h: sh } : null;
      const s = edit.shots[shot]; let missing = false, place: Parameters<NonNullable<RenderOpts['place']>> | undefined;
      const ready = <T extends { img: CanvasImageSource } | null>(f: T): T | null => { const w = !f || (f.img instanceof HTMLVideoElement && f.img.seeking); if (w) missing = true; return w ? null : f; };
      const oc: OverlayCtx = { ...over, frame: (a, lt) => (a.kind === 'local' ? ready(clips.frame(a.id, lt, false)) : previewId(a) ? ready(drivePreviewFrame(a, lt)) : null) };
      const wants = showsBroll(s) || (timeline ? itemsAt(timeline, t, ['broll', 'media']).length > 0 : false);
      let boxes: Box[] = [], hits: Hit[] = [];
      const draw = () => { missing = false; hits = []; boxes = rec.take(() => {
        renderFrame(rec.ctx, W, H, raw, edit, pack, { ...base, keyer: look.key ? sharedKeyer() : null, captions: o.captions, t, srcT, frameIdx: 0, hits, broll: (id, lt) => ready(clips.frame(id, lt, false)), place: (...p) => { place = p; },
          ...(timeline && { under: (c: CanvasRenderingContext2D) => drawOverlays(c, W, H, timeline, t, oc, ['broll', 'media']) }) });
        if (timeline) drawOverlays(rec.ctx, W, H, timeline, t, oc, ['text']);
      }); };
      draw();
      for (let i = 0; wants && missing && i < 20; i++) { await new Promise((r) => setTimeout(r, 150)); live(signal); draw(); } // clips seek in their own time
      if (wants && missing) marks.push({ kind: 'clip', shot, t, text: 'The B-roll clip of this shot did not load' });
      small.getContext('2d')!.drawImage(rec.c, 0, 0, small.width, small.height);
      const px = small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data; let sum = 0, sq = 0, n = 0;
      for (let i = 0; i < px.length; i += 28) { const l = 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]; sum += l; sq += l * l; n++; }
      if (Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) < 4 && !(wants && missing)) marks.push({ kind: 'blank', shot, t, text: 'Nothing to see in this shot' });
      const f = raw && place && !wants ? faces?.find(raw.img as HTMLCanvasElement, o.face) : null, p = place; // under a clip there is no face to cover
      if (f && p) {
        const [q, win] = p, box = { s: '', x0: Math.max(win.x, q.dx + f.x * q.dw), y0: Math.max(win.y, q.dy + f.y * q.dh), x1: Math.min(win.x + win.w, q.dx + (f.x + f.w) * q.dw), y1: Math.min(win.y + win.h, q.dy + (f.y + f.h) * q.dh) };
        // He hardly moves within a shot, so its face is held against every caption of the shot, not only this moment's.
        const near = moments.filter((m) => m.t > s.outS + 0.6 && m.t < s.outE - 0.45).map((m) => faceMark(box, [...m.other, ...m.caps], shot, m.t)).filter((m) => m !== null);
        const m = faceMark(box, boxes.filter(notBehind(hits)), shot, t) ?? (near.length > 1 ? near[0] : null); if (m) marks.push(m);
      }
      onPicture({ shot, t, url: small.toDataURL('image/jpeg', 0.8) });
    }
  } finally { clips.dispose(); faces?.close(); input.dispose(); }
  live(signal);
  const a = await o.audio().catch(() => null); live(signal);
  if (a) marks.push(...cutMarks(await to16kMono(a), 16000, edit.segs, edit));
  return sortMarks(marks);
}
