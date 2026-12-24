import { get, set, del, keys } from 'idb-keyval';
import type { Word } from './style';
import type { Aspect, Bg, CaptionStyleId } from './packs';
import type { KeySettings } from './keyer';
import type { TextOverrides } from './text';
import type { ShotEdit } from './style';
import type { BrollAsset } from './broll';
import type { SoundSettings } from './sound';
import type { GroupId, HookStyle, MotifId } from './looks';
import type { BaseBg } from './basebg';
import type { UserSfx } from './libuse';
import type { Timeline } from './tracks';
import { clearLibraryCache } from './drive';

export interface Project {
  id: string;
  name: string;
  created: number;
  updated: number;
  fileName: string;
  fileSize: number;
  file: Blob | null; // null = video removed to free space (re-attach to edit)
  thumb: string;
  srcDur: number;
  srcW: number;
  srcH: number;
  words: Word[];
  packId: string;
  autoPackId: string;
  capStyle: CaptionStyleId | 'auto';
  aspect: Aspect;
  seed: number;
  face: import('./rules').Face;
  captions: boolean;
  screen: { on: boolean; detected: boolean; key: KeySettings };
  bg: Bg;
  photo?: Blob | null;
  exported?: number;
  textProps?: TextOverrides;
  shotEdits?: Record<string, ShotEdit>;
  cutout?: boolean;
  brolls?: BrollAsset[];
  /** Look overrides on top of the preset ('auto' or missing = the preset's own). */
  group?: GroupId | 'auto';
  hookStyle?: HookStyle | 'auto';
  motif?: MotifId | 'auto';
  /** Last layer under the design (Look → Background); missing = the preset's own colour. */
  canvas?: BaseBg;
  /** Photo for that last layer, kept with the project. */
  canvasPhoto?: Blob | null;
  /** Music + effects settings; missing = defaults (Auto music, ducked, whoosh + click). */
  sound?: Partial<SoundSettings>;
  /** The user's own music track, kept with the project. */
  music?: { name: string; blob: Blob | null };
  /** Sound effects the user placed from the library, mixed into the bed at their time. */
  userSfx?: UserSfx[];
  /** Motion quality: 'basic' (default) or 'great' (strong easing, letter stagger, motion blur on export). */
  motion?: import('./motion').MotionQuality;
  /** Text layer: 'normal' (default), 'graphics', 'typo' or 'auto' (per scene). */
  textLayer?: import('./motion').TextLayer;
  /** Template layout mix in place of the style group's; missing = the group's own. */
  layoutMix?: Partial<Record<import('./packs').LayoutKind, number>>;
  /** I4: the template applyTemplate last applied (the Style tab's Template row); missing = none. */
  templateId?: string;
  /** The template's recipe (recipes.ts): how Smart AI edit paces and stages it; missing = none, or a project from before recipes. */
  recipe?: import('./recipes').Skin;
  /** Generated under the core rules (rules.ts); missing = an older edit, drawn as it was. */
  rules?: true;
  /** A template's own colours in place of the preset's; missing = the preset's. */
  palette?: import('./basebg').Palette;
  /** An own theme's fonts in place of the look's (theme.ts). */
  fonts?: { display?: string; caption?: string };
  /** Style → Icons and objects (packs.ts ObjLook). */
  objects?: import('./packs').ObjLook;
  /** Style effects (fx.ts) and the words on the name tag and the end button. */
  fx?: import('./fx').FxId[];
  fxText?: import('./fx').FxText;
  /** Template switch: no zoom / punch-in on any shot. */
  noZoom?: boolean;
  /** AI edit setup: run the noise gate on the voice at export (ExportOpts.audioFilter); the preview plays it raw. */
  cleanup?: boolean;
  /** Where nobody speaks, measured from the sound (waveform.ts quietRanges); missing = a project from before 0.24.1, measured on its next Re-run AI edit. */
  quiet?: [number, number][];
  /** Final check: the marks the user called fine (finalcheck.ts markKey). */
  checked?: string[];
  /** A scene plan for this script (director.ts), with its pictures and sounds; missing = the rules make the shots. */
  plan?: import('./director').Plan;
  /** Saved multi-track timeline; missing = old project, edit derived from cutPauses + shotEdits. */
  timeline?: Timeline;
  /** Projects-page folder; missing/null = no folder. Owned by the folder functions below, never by the editor. */
  folderId?: string | null;
  /** Soft delete time; missing/null = not in Trash. */
  trashedAt?: number | null;
}

export interface Folder { id: string; name: string; created: number }
export { purgeDue, projectTab } from './folders.ts';
import { freeNext, skipSave, STORAGE_FULL } from './folders.ts';

export type ProjectMeta = Omit<Project, 'file' | 'words' | 'photo' | 'canvasPhoto' | 'brolls' | 'music' | 'userSfx' | 'timeline' | 'plan'> & { hasVideo: boolean };

const isQuota = (e: unknown) => e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22);

async function writeRaw(p: Project) {
  await set('p:' + p.id, p);
  const { file, words: _w, photo: _p, canvasPhoto: _c, brolls: _b, music: _m, userSfx: _u, timeline: _t, plan: _pl, ...meta } = p;
  await set('m:' + p.id, { ...meta, hasVideo: !!file } as ProjectMeta);
}

/**
 * Save; if the browser is out of space, first drop the library cache, then saved videos (trashed projects first, then the
 * oldest), and retry. existing: the editor's autosave, which writes nothing once the project was deleted forever.
 * keepOthers: a batch save, which throws STORAGE_FULL instead of removing any video.
 */
export async function saveProject(p: Project, o: { existing?: boolean; keepOthers?: boolean } = {}): Promise<{ freed: string[] }> {
  // The editor stays mounted while Projects moves/trashes, so its copy never decides these two.
  const cur = (await get('m:' + p.id)) as ProjectMeta | undefined;
  if (skipSave(o, cur)) return { freed: [] };
  p.updated = Date.now();
  if (cur) { p.folderId = cur.folderId; p.trashedAt = cur.trashedAt; }
  const freed: string[] = [];
  let libCleared = false;
  for (let attempt = 0; attempt < 9; attempt++) {
    try { await writeRaw(p); return { freed }; } catch (e) {
      if (!isQuota(e)) throw e;
      if (!libCleared) { libCleared = true; await clearLibraryCache(); continue; } // re-downloadable, so it goes first
      const victim = freeNext(o, await listProjects(), p.id);
      if (victim === 'stop') { if (!cur) await deleteProject(p.id); throw new Error(STORAGE_FULL); } // no half-written record left behind
      if (!victim) {
        // nothing else to free: keep this project's edit but not its video
        if (p.file) { await writeRaw({ ...p, file: null }); freed.push(p.name); }
        return { freed };
      }
      await removeVideo(victim.id);
      freed.push(victim.name);
    }
  }
  return { freed };
}

export async function removeVideo(id: string) {
  const full = (await get('p:' + id)) as Project | undefined;
  if (!full) return;
  await writeRaw({ ...full, file: null, photo: null, canvasPhoto: null, brolls: full.brolls?.map((b) => ({ ...b, blob: null })), music: full.music ? { ...full.music, blob: null } : undefined, userSfx: undefined });
}

export async function loadProject(id: string) {
  const p = (await get('p:' + id)) as Project | undefined;
  if (p) p.fileSize ??= (p.file?.size ?? 0);
  return p;
}
export async function deleteProject(id: string) { await del('p:' + id); await del('m:' + id); }
/** Changes a few fields without bumping `updated` (moving or trashing isn't an edit). */
async function patch(id: string, f: Pick<Project, 'folderId' | 'trashedAt'>) {
  const full = (await get('p:' + id)) as Project | undefined;
  if (full) await writeRaw({ ...full, ...f });
}
export const moveProject = (id: string, folderId: string | null) => patch(id, { folderId });
export const trashProject = (id: string) => patch(id, { trashedAt: Date.now() });
export const restoreProject = (id: string) => patch(id, { trashedAt: null });

export async function listFolders(): Promise<Folder[]> {
  const ks = (await keys()).filter((k) => String(k).startsWith('f:'));
  return ((await Promise.all(ks.map((k) => get(k)))).filter(Boolean) as Folder[]).sort((a, b) => a.created - b.created);
}
export async function saveFolder(f: Folder) { await set('f:' + f.id, f); }
/** Its projects (trashed ones too) move to no folder; none are deleted or trashed. */
export async function deleteFolder(id: string) {
  for (const m of await listProjects()) if (m.folderId === id) await patch(m.id, { folderId: null });
  await del('f:' + id);
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const ks = (await keys()).filter((k) => String(k).startsWith('m:'));
  const metas = await Promise.all(ks.map((k) => get(k)));
  return (metas.filter(Boolean) as ProjectMeta[]).map((m) => ({ ...m, hasVideo: m.hasVideo ?? true })).sort((a, b) => b.updated - a.updated);
}

export async function storageInfo(): Promise<{ used: number; quota: number } | null> {
  try { const e = await navigator.storage?.estimate(); return e ? { used: e.usage ?? 0, quota: e.quota ?? 0 } : null; } catch { return null; }
}
export async function askPersist() { try { await navigator.storage?.persist?.(); } catch { /* ignore */ } }
