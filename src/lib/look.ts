// What a project looks like: its template with every change the user made. One place, for the editor and for anything that draws a project off screen.
import type { Project } from './db';
import type { Mark } from './finalcheck';
import { withBase, withPalette, type BasePhoto } from './basebg';
import { ASPECTS, packById, scriptSubject, type Pack } from './packs';
import { runCheck } from './storyboard';
import { syncAuto } from './tracks';
import { renderEdit } from './undo';
import { withFonts } from './theme';

const own = <T extends string>(x: T | 'auto' | undefined): T | undefined => (x && x !== 'auto' ? (x as T) : undefined);
export function packOf(p: Project, photo: BasePhoto | null = null, subject = scriptSubject(p.words.map((w) => w.w).join(' '))): Pack {
  const base = packById(p.packId === 'auto' ? p.autoPackId : p.packId);
  return withBase({ ...withFonts(withPalette(base, p.palette), p.fonts), ...(p.objects && { objects: p.objects }), group: own(p.group) ?? base.group, motif: own(p.motif) ?? base.motif, subject }, p.canvas, photo);
}
/** Final check on a project that is not on screen: its plan as the user would see it. */
export async function checkProject(p: Project, signal: AbortSignal): Promise<Mark[]> {
  if (!p.file) return [];
  const pack = packOf(p), edit = renderEdit(p, pack, { hook: own(p.hookStyle) }), { w: W, h: H } = ASPECTS[p.aspect];
  return runCheck({
    file: p.file, edit, pack, W, H, face: p.face, captions: p.captions, brolls: p.brolls ?? [], timeline: p.timeline && syncAuto(p.timeline, edit, p), audio: async () => null,
    look: { pics: {}, capStyle: own(p.capStyle) ?? pack.capStyle, key: p.screen.on ? p.screen.key : null, bg: p.bg, photo: null, text: p.textProps, cutout: p.cutout !== false, motion: p.motion ?? 'basic', textLayer: p.textLayer ?? 'normal', fx: p.fx, fxText: p.fxText },
  }, () => {}, signal);
}
