import { TEXT_LAYERS } from '../lib/motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { scriptSubject, PACKS, packById, detectTheme, ASPECTS, NO_WIDE, canMake, OBJ_STYLES, FONT_LOADS, CAPTION_STYLES, BG_COLORS, BG_GRADIENTS, BG_PATTERNS, type Aspect, type Bg, type CaptionStyleId, type LayoutKind, type Pack } from '../lib/packs';
import { GROUPS, MOTIFS, MOTIF_CATS, groupById, type MotifId, type MotifCat } from '../lib/looks';
import { withBase, withPalette, photoAvg, BASE_COLORS, type BaseBg, type BasePhoto } from '../lib/basebg';
import { drawMotif } from '../lib/motifs';
import { hashStr, hasWeights, type Word } from '../lib/style';
import { createUndo, snapOf, applySnap, changedKeys, patchShotEdits, withShotEdits, renderEdit, isTypingTarget, withTimeline } from '../lib/undo';
import { fixWords } from '../lib/brandfix';
import { probe, decodeAudio, to16kMono, thumbnail } from '../lib/media';
import { quietRanges } from '../lib/waveform';
import { settle } from '../lib/wordtime';
import { exportMp4, buildSrt, download, sumBeds } from '../lib/export';
import { buildPackage, getMacFolder, setMacFolder } from '../lib/xmlpack.browser';
import { saveProject, loadProject, askPersist, type Project } from '../lib/db';
import { mustClose } from '../lib/folders';
import { renders } from '../lib/renderqueue';
import { useActive } from './Renders';
import { applyTemplate, allTemplates, layoutWords, type Template } from '../lib/templates';
import { autoTemplate, getDefault } from '../lib/taste';
import EffectsCard from './editor/EffectsCard';
import Gallery from './start/Gallery';
import { detectScreen, faceFromScreen, faceFromDetector, DEFAULT_KEY } from '../lib/keyer';
import Player, { LAYOUT_NAMES } from './Player';
import Icon from '../components/Icon';
import TextPanel from './editor/TextPanel';
import ShotsPanel from './editor/ShotsPanel';
import BrollPanel from './editor/BrollPanel';
import SoundPanel from './editor/SoundPanel';
import TimelineEditor, { type TlOp } from './editor/TimelineEditor';
import Inspector from './editor/Inspector';
import SubtitlesPanel from './editor/SubtitlesPanel';
import '../lib/creative'; // registers the 'kinetic' text style for the preview and export
import MusicPanel from './editor/MusicPanel';
import { soundOf, soundOn, buildBed, sfxEvents, voiceGain, decodeMusic, renderLoop, renderSfx, autoTrack, toWav, type SoundSettings } from '../lib/sound';
import { segState, onSegState, findFace, type SegState } from '../lib/segment';
import { makeAsset, type BrollAsset } from '../lib/broll';
import { lum as lumOf, type LayerId, type TextProps } from '../lib/text';
import type { ShotEdit } from '../lib/style';
import DeviceNote from '../components/DeviceNote';
import { useAction, useBlocked, userSfxTimes, sfxPlaceTime, type LibRowLike } from '../lib/libuse';
import { shotAt } from '../lib/timeline';
import { autoLive, syncAuto, liveSound, defaultTimeline, detach, capsFromTimeline, shotEditsOf, type Item } from '../lib/tracks';
import { bedInputs, timelineBed, itemBlob, registerFrameSource } from '../lib/overlay';
import { autoBroll, placeAuto, placeClip, NO_BROLL_INDEX, NO_BROLL_MATCH } from '../lib/automatch';
import { fetchAsset, fileSize, cachedIndex, loadIndex } from '../lib/drive';
import { dropPlanClips, planClips, planNeeds, readPlan, scriptFile, toOut, type Plan } from '../lib/director';
import { smartPlan } from '../lib/smart';
import { withFonts } from '../lib/theme';
import { fixItems, moveEdits, spanOf } from '../lib/wordcheck';
import CheckWords from '../components/CheckWords';
import { fromHit, loudest, playable } from '../lib/plansound';
import type { Pics } from '../lib/scenedraw';
import PlanCard from './editor/PlanCard';
import { addMusic, addSfx, musicReplaced, tooBig } from '../lib/musicadd';
import { clearPreviewPool, driveIds, driveExport, drivePreviewFrame } from '../lib/clipcache';
import type { FieldRow } from './editor/BrollBrowser';
import { runAiEdit, aiChoicesOf, type AiChoices } from '../lib/aiedit';
import { noiseGate } from '../lib/cleanup';
import { parseClipName, type NameFields } from '../lib/brollname';
import type { LibRow } from '../lib/libindex';
import AiSetup from './start/AiSetup';
import { MorphGroup, openFrom } from '../components/Morph';

/** I4: the start dialog's Gallery as a picker for the open project (its own shape only, so the aspect never changes). */
function TemplatePicker({ aspect, onPick, onClose, toast }: { aspect: Aspect; onPick: (t: Template) => void; onClose: () => void; toast: (m: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (ref.current) openFrom(ref.current); }, []);
  return (
    <dialog ref={ref} className="start" onClose={onClose} aria-labelledby="tpl-h">
      <div className="start-head">
        <h1 className="h1" id="tpl-h">Change template · {aspect}</h1>
        <button className="btn btn-g btn-sm" onClick={() => ref.current?.close()}>Cancel</button>
      </div>
      <p className="note">Restyles this video in place: your cuts and timeline stay.</p>
      <Gallery aspect={aspect} picked={null} onPick={(t) => { if (t) { onPick(t); ref.current?.close(); } }} toast={toast} />
    </dialog>
  );
}

/** A still of one background motif in the current palette. */
function MotifThumb({ pack, id }: { pack: Pack; id: MotifId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    drawMotif(c.getContext('2d')!, { x: 0, y: 0, w: c.width, h: c.height }, pack, 2.6, c.width / 560, id);
  }, [pack.bg, pack.bg2, pack.ink, pack.accent, pack.subject, pack.base, id]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} width={176} height={124} />;
}

const HOOK_NAMES = { lockup: 'Kinetic', lower: 'Classic' } as const;
const BASE_NAMES = { preset: 'Preset', color: 'Colour', gradient: 'Gradient', photo: 'Photo' } as const;
const HOOK_NOTES = { lockup: 'Two fonts, big word rises in, centred', lower: 'One-font title with a highlight word' } as const;

type Tab = 'style' | 'text' | 'shots' | 'broll' | 'sound' | 'captions' | 'subtitles';
const TABS: { id: Tab; name: string; icon: string }[] = [
  { id: 'style', name: 'Style', icon: 'palette' }, { id: 'text', name: 'Text', icon: 'type' }, { id: 'shots', name: 'Shots', icon: 'shots' },
  { id: 'broll', name: 'B-roll', icon: 'film' }, { id: 'sound', name: 'Sound', icon: 'music' }, { id: 'captions', name: 'Captions', icon: 'captions' },
  { id: 'subtitles', name: 'Subtitles', icon: 'letter' },
];

type StepKey = 'read' | 'model' | 'listen' | 'design';
interface StepState { status: 'wait' | 'run' | 'done'; p: number; note: string }

const STEPS: { key: StepKey; label: string }[] = [
  { key: 'read', label: 'Reading your video' },
  { key: 'model', label: 'Loading caption AI (first time only)' },
  { key: 'listen', label: 'Writing captions word by word' },
  { key: 'design', label: 'Cutting pauses and designing the edit' },
];

export const MAX_SEC = 300;
const fmt = (t: number) => { const s = Math.round(t); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }; // 59.6 s is 1:00, not 0:60
const mb = (b: number) => (b / 1048576).toFixed(0);
const baseName = (n: string) => n.replace(/\.[^.]+$/, '');
const fileSafe = (n: string) => n.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'Arena_Lite_Edit';

let fontsReady: Promise<unknown> | null = null;
const loadFonts = () => (fontsReady ??= Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))).catch(() => {}));

export type Stage = 'drop' | 'working' | 'setup' | 'editor' | 'relink';
const RERUN_CONFIRM = 'This replaces your hand edits on the timeline. Your look settings stay.';
/** A plan's pictures, decoded once per plan. */
const decoded = new WeakMap<Record<string, Blob>, Promise<Pics>>();
function planPics(plan?: Plan): Promise<Pics> {
  if (!plan?.pics) return Promise.resolve({});
  let p = decoded.get(plan.pics);
  if (!p) { p = Promise.all(Object.entries(plan.pics).map(async ([n, b]) => { const img = await createImageBitmap(b); return [n, { img, w: img.width, h: img.height }] as const; })).then((l) => Object.fromEntries(l)); decoded.set(plan.pics, p); }
  return p;
}
/** The Drive B-roll rows for auto B-roll: the session's cached index, else a fresh read (only when the user asked for B-roll). */
async function brollRows(): Promise<(LibRow & { fields: NameFields })[]> {
  const rows = (await cachedIndex().catch(() => null)) ?? (await loadIndex().catch(() => ({ rows: [] as LibRow[] }))).rows;
  return rows.filter((r) => r.tab === 'broll').map((r) => ({ ...r, fields: parseClipName(r.name, r.folder_path) }));
}
interface Props {
  openId: string | null; onOpened: () => void; onSaved: () => void; toast: (m: string) => void;
  /** Called whenever the stage changes, so the shell can show upload under Projects and the rest under Editor. */
  onStage?: (s: Stage) => void;
  /** Bump `n` to start a new video from the start dialog (the shell's "+ New video"). */
  startSignal?: { n: number; file: File; template: Template | null; aspect?: Aspect };
  /** Bump `n` to route a library asset into this project (Library → Use). */
  useSignal?: { n: number; row: LibRowLike; blob: Blob; shot?: string };
  /** Result of a Use, for the shell's toast. */
  onUsed?: (msg: string) => void;
  /** ShotsPanel's "Pick from Library" for one shot. */
  onPickShot?: (shotKey: string) => void;
  /** The AI edit setup's "Change" / Cancel for a new video: back to the start dialog (nothing was saved). */
  onRestart?: () => void;
  /** R42 / 4.5: the shell awaits closeRef.current(ids) before Projects trashes or deletes them; the open one saves what is pending, then closes. */
  closeRef?: { current: ((ids: string[]) => Promise<void>) | null };
  /** I2: the Editor tab is showing and no shell dialog is open; the editor's hotkeys (timeline keys, undo) act only then. */
  active?: boolean;
}

export default function Create({ openId, onOpened, onSaved, toast, onStage, startSignal, useSignal, onUsed, onPickShot, onRestart, closeRef, active = true }: Props) {
  const [stage, setStage] = useState<Stage>('drop');
  const [over, setOver] = useState(false);
  const [aspect, setAspect] = useState<Aspect>('9:16');
  const [lang, setLang] = useState('en');
  const [acc, setAcc] = useState<'fast' | 'accurate'>('accurate');
  const [steps, setSteps] = useState<Record<StepKey, StepState>>(() => Object.fromEntries(STEPS.map((s) => [s.key, { status: 'wait', p: 0, note: '' }])) as Record<StepKey, StepState>);
  const [error, setError] = useState('');
  const [working, setWorking] = useState<{ name: string; meta: string; thumb: string } | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  /** The AI edit setup: a new video's unsaved project, or the open one for "Re-run AI edit". */
  const [setup, setSetup] = useState<{ p: Project; found: { x: number; y: number }; meta: string; rerun?: boolean } | null>(null);
  const [url, setUrl] = useState('');
  const [photo, setPhoto] = useState<{ img: ImageBitmap; w: number; h: number } | null>(null);
  const [canvasPhoto, setCanvasPhoto] = useState<BasePhoto | null>(null);
  const [designCat, setDesignCat] = useState<MotifCat | 'all'>('all');
  const [now, setNow] = useState(0);
  const [bgTab, setBgTab] = useState<Bg['type']>('pack');
  const [tab, setTab] = useState<Tab>('style');
  const [focusShot, setFocusShot] = useState<{ key: string; n: number }>();
  const [sel, setSel] = useState<LayerId | null>(null);
  const [tlSel, setTlSel] = useState<string | null>(null); // the one timeline item selected, for the Inspector
  const [busy, setBusy] = useState('');
  const [seg, setSeg] = useState<SegState>(segState());
  useEffect(() => onSegState(setSeg), []);
  useEffect(() => registerFrameSource('drive', drivePreviewFrame), []); // Drive B-roll items in the preview
  useEffect(() => clearPreviewPool, [project?.id]); // R31: the pool empties on another project and on unmount
  const audioRef = useRef<{ id: string; buf: AudioBuffer } | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const seekRef = useRef<((t: number) => void) | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const relinkRef = useRef<HTMLInputElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const canvasPhotoRef = useRef<HTMLInputElement>(null);
  const undoRef = useRef(createUndo(100));
  const lastPush = useRef({ at: 0, keys: '' });
  const [tplOpen, setTplOpen] = useState(false);
  const [tplName, setTplName] = useState<string | null>(null);

  useEffect(() => { loadFonts(); askPersist(); }, []);

  useEffect(() => {
    if (!openId) return;
    (async () => {
      const p = await loadProject(openId);
      onOpened();
      if (!p) return;
      await loadFonts();
      openProject(p);
    })();
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps

  const openProject = async (p: Project) => {
    if (url) URL.revokeObjectURL(url);
    // older projects: fill in new fields
    p.capStyle ??= 'auto';
    p.screen ??= { on: false, detected: false, key: DEFAULT_KEY };
    p.bg ??= { type: 'pack' };
    p.textProps ??= {};
    p.shotEdits ??= {};
    p.cutout ??= true;
    p.brolls ??= [];
    setBgTab(p.bg.type);
    undoRef.current = createUndo(100);
    setProject(p);
    setPhoto(null);
    if (p.photo) { try { const img = await createImageBitmap(p.photo); setPhoto({ img, w: img.width, h: img.height }); } catch { /* ignore */ } }
    setCanvasPhoto(null);
    if (p.canvasPhoto) { try { const img = await createImageBitmap(p.canvasPhoto); setCanvasPhoto({ img, w: img.width, h: img.height, avg: photoAvg(img) }); } catch { /* ignore */ } }
    if (!p.file) { setUrl(''); setStage('relink'); return; }
    setUrl(URL.createObjectURL(p.file));
    setStage('editor');
  };

  const step = (k: StepKey, s: Partial<StepState>) => setSteps((cur) => ({ ...cur, [k]: { ...cur[k], ...s } }));

  const transcribe = (audio: Float32Array) => new Promise<{ words: Word[]; text: string }>((resolve, reject) => {
    if (!workerRef.current) workerRef.current = new Worker(new URL('../lib/whisper.worker.ts', import.meta.url), { type: 'module' });
    const w = workerRef.current;
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'download') step('model', { status: 'run', p: m.total ? m.loaded / m.total : 0, note: m.total ? `${mb(m.loaded)} / ${mb(m.total)} MB` : '' });
      else if (m.type === 'ready') { step('model', { status: 'done', p: 1, note: m.device === 'webgpu' ? 'GPU' : 'CPU' }); step('listen', { status: 'run', note: '' }); }
      else if (m.type === 'progress') step('listen', { status: 'run', p: m.p, note: `${Math.round(m.p * 100)}%` });
      else if (m.type === 'done') resolve({ words: m.words, text: m.text });
      else if (m.type === 'error') reject(new Error(m.message));
    };
    w.onerror = (e) => reject(new Error(e.message || 'Caption AI failed to start'));
    step('model', { status: 'run', note: 'starting…' });
    w.postMessage({ type: 'run', audio, model: acc, language: lang, device: new URLSearchParams(location.search).has('cpu') ? 'wasm' : 'auto' }, [audio.buffer]);
  });

  const saving = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef<Project | null>(null); // the autosave upd queued, until its timer runs
  /** Saves an already-saved project (existing: never writes one deleted forever back); one at a time, so a flush can wait. */
  const save = (p: Project) => (saving.current = saving.current.then(async () => {
    try {
      const { freed } = await saveProject(p, { existing: true });
      if (freed.length) toast(`Browser storage was full — removed the saved video from: ${freed.join(', ')}. Their edits are kept.`);
    } catch { /* storage unavailable: app still works for this session */ }
    onSaved();
  }));

  const processFile = async (file: File, template?: Template | null, aspectPick?: Aspect) => {
    setError('');
    setSteps(Object.fromEntries(STEPS.map((s) => [s.key, { status: 'wait', p: 0, note: '' }])) as Record<StepKey, StepState>);
    if (!/^video\//.test(file.type) && !/\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)) { setError('That file is not a video. Upload an MP4, MOV or WebM.'); return; }
    setStage('working');
    setWorking({ name: file.name, meta: `${(file.size / 1048576).toFixed(1)} MB`, thumb: '' });
    try {
      step('read', { status: 'run', note: 'checking…' });
      const info = await probe(file);
      if (!info.canDecode) throw new Error('This browser cannot decode this video codec. Export it as H.264 MP4 and try again.');
      if (!info.hasAudio) throw new Error('This video has no audio, so there is nothing to caption or cut.');
      if (info.duration > MAX_SEC) throw new Error(`This video is ${fmt(info.duration)}. Lite handles up to ${MAX_SEC / 60} minutes — trim it and upload again.`);
      const thumb = await thumbnail(file, Math.min(1, info.duration / 3)).catch(() => '');
      setWorking({ name: file.name, meta: `${fmt(info.duration)} · ${info.width}×${info.height} · ${(file.size / 1048576).toFixed(1)} MB`, thumb });
      // green screen + face
      let screen = { on: false, detected: false, key: DEFAULT_KEY };
      let face = { x: 0.5, y: 0.3 };
      if (thumb) {
        const scr = await detectScreen(thumb).catch(() => null);
        if (scr?.isScreen) {
          screen = { on: true, detected: true, key: { ...DEFAULT_KEY, color: scr.color } };
          face = (await faceFromScreen(thumb, scr.color).catch(() => null)) ?? face;
        } else {
          const big = await thumbnail(file, Math.min(1, info.duration / 3), 640).catch(() => '');
          face = (big ? await findFace(big) : null) ?? (await faceFromDetector(thumb)) ?? face;
        }
      }
      const buf = await decodeAudio(file, (p) => step('read', { p, note: `${Math.round(p * 100)}%` }));
      const pcm = await to16kMono(buf);
      step('read', { status: 'done', p: 1, note: screen.detected ? 'green screen found' : '' });
      const id = crypto.randomUUID();
      audioRef.current = { id, buf };
      const quiet = quietRanges(pcm, 16000); // before transcribe: it takes the samples away
      const heard = await transcribe(pcm);
      const words = settle(fixWords(heard.words).words, quiet);   // ANIK, UGENTIC, CloneIQ… spelled right in every caption
      const text = heard.text;
      step('listen', { status: 'done', p: 1, note: `${words.length} words` });
      step('design', { status: 'run' });
      await loadFonts();
      if (!words.length) throw new Error('No speech was detected. Lite works with talking-head videos where someone speaks.');
      const auto = detectTheme(text).packId;
      const made: Project = {
        id, name: baseName(file.name), created: Date.now(), updated: Date.now(), fileName: file.name, fileSize: file.size, file, thumb,
        srcDur: info.duration, srcW: info.width, srcH: info.height, words, quiet, packId: 'auto', autoPackId: auto,
        capStyle: 'auto', aspect: aspectPick ?? aspect, seed: hashStr(file.name + file.size), face, captions: true,
        screen, bg: { type: 'pack' }, cutout: true, textProps: {}, shotEdits: {}, brolls: [],
      };
      // No template picked: the default look, else Auto: one that fits the script
      const all = template ? [] : await allTemplates();
      const own = all.find((t) => t.look && t.id === getDefault()); // the look the user made the default
      const found = template || own ? null : autoTemplate(text, all, made.aspect, made.seed);
      const use = template ?? own ?? found;
      const p = use ? applyTemplate(made, use) : made; // before the setup, so the first edit already uses it
      step('design', { status: 'done', p: 1 });
      setSetup({ p, found: face, meta: `${fmt(info.duration)} · ${info.width}×${info.height}${found ? ` · Auto picked: ${found.name}` : own ? ` · Default look: ${own.name}` : ''}` }); // saved only on "Edit with AI"
      setStage('setup');
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  // ---------- editor state ----------
  const basePack = project ? packById(project.packId === 'auto' ? project.autoPackId : project.packId) : PACKS[0];
  const groupPick = project?.group && project.group !== 'auto' ? project.group : null;
  const motifPick = project?.motif && project.motif !== 'auto' ? project.motif : null;
  const hookPick = project?.hookStyle && project.hookStyle !== 'auto' ? project.hookStyle : undefined;
  // A preset is group + palette + motif + captions; the Look card can swap the group or the motif.
  // The Look card's Background can also swap the last layer (colour, gradient or photo); the preset recolours to fit it.
  const canvasBg = project?.canvas;
  const subject = useMemo(() => scriptSubject(project?.words.map((w) => w.w).join(' ') ?? ''), [project?.words]); // labels name the video's subject, not the look's
  const pack = useMemo<Pack>(() => withBase({ ...withFonts(withPalette(basePack, project?.palette), project?.fonts), ...(project?.objects && { objects: project.objects }), group: groupPick ?? basePack.group, motif: motifPick ?? basePack.motif, subject }, canvasBg, canvasPhoto), [basePack, project?.palette, project?.fonts, project?.objects, groupPick, motifPick, subject, canvasBg, canvasPhoto]);
  const capStyle: CaptionStyleId = project && project.capStyle !== 'auto' ? project.capStyle : pack.capStyle;
  const edit = useMemo(() => (project ? renderEdit(project, pack, { hook: hookPick }) : null), [project?.words, project?.srcDur, project?.seed, pack.id, pack.group, hookPick, project?.shotEdits, project?.cutout, project?.timeline, project?.layoutMix, project?.noZoom]); // eslint-disable-line react-hooks/exhaustive-deps
  // The saved timeline with its auto items rebuilt from the current edit (what the timeline shows and export gets).
  const timeline = useMemo(() => (project?.timeline && edit ? syncAuto(project.timeline, edit, project) : undefined), [project?.timeline, edit, project?.sound, project?.userSfx, project?.brolls]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = project?.templateId;
    setTplName(null);
    if (id) allTemplates().then((ts) => setTplName(ts.find((t) => t.id === id)?.name ?? null)).catch(() => {});
  }, [project?.templateId]);
  // Old projects show the automatic timeline; nothing is written until the first real change (applyTl seeds it, so its ids hold).
  // Shot key -> the layout a Main Video clip forces on it (shotEditsOf with no shot edits gives only the clip layouts).
  const clipLayouts = useMemo(() => {
    const out: Record<string, LayoutKind> = {};
    if (timeline && edit) for (const [k, e] of Object.entries(shotEditsOf({ ...timeline, shotEdits: {} }, edit))) if (e.layout) out[k] = e.layout;
    return out;
  }, [timeline, edit]);
  const tlShown = useMemo(() => timeline ?? (edit && project ? defaultTimeline(edit, project) : undefined), [timeline, edit, project?.sound, project?.userSfx, project?.brolls]); // eslint-disable-line react-hooks/exhaustive-deps
  // R40: an auto item detach refuses (split / card B-roll, designed MGs) can't be edited here; the Inspector shows why, once
  const tlRefused = useMemo(() => (tlSel && tlShown && project ? detach(tlShown, tlSel, project, pack.group).refused : undefined), [tlShown, tlSel, pack.group]); // eslint-disable-line react-hooks/exhaustive-deps
  const dims = project ? ASPECTS[project.aspect] : ASPECTS['9:16'];
  const [pics, setPics] = useState<Pics>({});
  useEffect(() => { let dead = false; planPics(project?.plan).then((x) => { if (!dead) setPics(x); }).catch(() => {}); return () => { dead = true; }; }, [project?.plan]);
  const look = useMemo(() => ({ pics, capStyle, key: project?.screen.on ? project.screen.key : null, bg: project?.bg, photo, text: project?.textProps, cutout: project?.cutout !== false, motion: project?.motion ?? 'basic', textLayer: project?.textLayer ?? 'normal', fx: project?.fx, fxText: project?.fxText }), [pics, project?.fx, project?.fxText, capStyle, project?.screen, project?.bg, photo, project?.textProps, project?.cutout, project?.motion, project?.textLayer]);

  // B-roll from the library loads when it is first drawn; asking for it now means it is there when its scene comes.
  const driveClips = (timeline?.tracks.filter((t) => t.kind === 'broll').flatMap((t) => t.items) ?? []).filter((i) => i.asset?.kind === 'drive' && i.props.auto !== true).slice(0, 8);
  useEffect(() => { for (const i of driveClips) drivePreviewFrame(i.asset!, i.srcIn ?? 0); }, [driveClips.map((i) => i.asset!.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- sound: music bed + effects ----------
  const sound = useMemo(() => soundOf(project?.sound), [project?.sound]);
  const sfxCount = useMemo(() => (edit ? sfxEvents(edit, sound.sfx).length : 0), [edit, sound.sfx]);
  const [bed, setBed] = useState<{ buf: AudioBuffer; gain: number } | null>(null);
  const [soundNote, setSoundNote] = useState('');
  const musicCache = useRef(new Map<string, AudioBuffer>());
  const uploadBuf = async (sr: number) => {
    const m = project?.music;
    if (sound.music !== 'upload' || !m?.blob) return null;
    const k = `${m.name}:${m.blob.size}@${sr}`;
    let b = musicCache.current.get(k);
    if (!b) { b = await decodeMusic(m.blob, sr); musicCache.current.set(k, b); }
    return b;
  };
  // the user's library effects that land inside this edit, decoded once per sample rate
  const liveSfx = useMemo(() => {
    const list = project?.userSfx ?? [];
    const keep = new Set(userSfxTimes(list, edit?.duration ?? 0));
    return list.filter((u) => keep.has(u.t));
  }, [project?.userSfx, edit?.duration]);
  const sfxBuf = async (u: { id: string; blob: Blob }, sr: number) => {
    const k = `sfx:${u.id}:${u.blob.size}@${sr}`;
    let b = musicCache.current.get(k);
    if (!b) { b = await decodeMusic(u.blob, sr); musicCache.current.set(k, b); }
    return b;
  };
  // R15: a muted Music / SFX track switches the automatic music / effects off
  const bedSnd = useMemo(() => liveSound(project?.timeline, sound, liveSfx), [project?.timeline, sound, liveSfx]);
  const planCues = useMemo(() => (edit && autoLive(project?.timeline).sfx ? playable(project?.plan) : []), [project?.plan, project?.timeline, edit]);
  const quiet = useMemo<[number, number][]>(() => (edit ? (project?.plan?.quiet ?? []).map((q) => [toOut(edit.segs, q.at), toOut(edit.segs, q.to)]) : []), [project?.plan, edit]);
  const planBuf = async (c: (typeof planCues)[number], sr: number) => {
    if (c.fx) { const f = await renderSfx(c.fx, sr); return { t: -f.anchor, buf: f.buf, gain: f.level * (c.vol ?? 1) }; }
    const k = `plan:${c.file}:${c.len ?? ''}@${sr}`;
    let b = musicCache.current.get(k);
    if (!b) { b = fromHit(await decodeMusic(project!.plan!.files![c.file!], sr), c.len); musicCache.current.set(k, b); }
    return { t: c.peak ? -loudest(b) : -0.012, buf: b, gain: c.vol ?? 1 };
  };
  const userBufs = async (sr: number) => [
    ...(await Promise.all(bedSnd.userSfx.map(async (u) => ({ t: u.t, buf: await sfxBuf(u, sr) })))),
    ...(await Promise.all(planCues.map(async (c) => { const p = await planBuf(c, sr); return { ...p, t: Math.max(0, toOut(edit!.segs, c.at) + p.t) }; }))),
  ];
  // Drive audio for the preview bed: each file fetched once (fetchAsset also caches it), never over 50 MB.
  const driveBlobs = useRef(new Map<string, Promise<Blob | null>>());
  const driveAudioPreview = (it: Item): Promise<Blob | null> => {
    const id = it.asset!.id;
    let b = driveBlobs.current.get(id);
    if (!b) {
      b = (async () => {
        const size = typeof it.props.size === 'number' ? it.props.size : await fileSize(id);
        if (tooBig(size)) { toast(`${String(it.props.name ?? 'A Drive file')} is over 50 MB, so the preview skips it.`); return null; }
        return fetchAsset(id);
      })().catch(() => { driveBlobs.current.delete(id); return null; }); // no token yet: try again on the next mix
      driveBlobs.current.set(id, b);
    }
    return b;
  };
  /** A hand timeline audio item, decoded once per sample rate. */
  const tlDecode = (sr: number) => async (it: Item) => {
    const blob = await itemBlob(it, project?.brolls, driveAudioPreview);
    if (!blob) return null;
    const k = `tl:${it.id}:${blob.size}@${sr}`;
    let b = musicCache.current.get(k);
    if (!b) { b = await decodeMusic(blob, sr); musicCache.current.set(k, b); }
    return b;
  };
  // Warm the auto track while the user looks around, so the first play is instant.
  useEffect(() => { if (project && sound.music !== 'off') renderLoop(autoTrack(pack.group), 48000).catch(() => {}); }, [pack.group]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!project || !edit) return;
    const autoOn = soundOn(bedSnd.sound, bedSnd.userSfx.length + planCues.length);
    const tlOn = !!timeline && bedInputs(timeline).length > 0; // R17: the timeline's own audio plays in the preview too
    if (!autoOn && !tlOn) { setBed(null); setSoundNote(''); return; }
    let dead = false;
    const id = window.setTimeout(async () => {
      try {
        setSoundNote('Mixing music and effects…');
        const upload = await uploadBuf(48000);
        const res = autoOn ? await buildBed(edit, bedSnd.sound, { sr: 48000, group: pack.group, upload, user: await userBufs(48000), quiet }) : null;
        const tb = tlOn ? await timelineBed(edit, timeline!, sound, { sr: 48000, decode: tlDecode(48000) }) : null;
        const buf = res && tb ? sumBeds(res.buf, tb) : res?.buf ?? tb;
        let gain = 1;
        try { const src = await getAudio(); if (src) gain = 1 / voiceGain(src, edit); } catch { /* no voice track */ }
        if (!dead) { setBed(buf ? { buf, gain } : null); setSoundNote(''); }
      } catch {
        if (!dead) { setBed(null); setSoundNote('Could not mix the sound in this browser. Try Chrome or Edge.'); }
      }
    }, 350);
    return () => { dead = true; clearTimeout(id); };
  }, [edit, sound, pack.group, project?.music, bedSnd, planCues, quiet, timeline]); // eslint-disable-line react-hooks/exhaustive-deps
  const setSound = (p: Partial<SoundSettings>) => upd((pr) => ({ sound: { ...soundOf(pr.sound), ...p } }));
  const pickMusic = async (f: File, say = toast) => {
    try {
      await decodeMusic(f, 48000);
      upd((pr) => ({ music: { name: f.name, blob: f }, sound: { ...soundOf(pr.sound), music: 'upload' } }));
      return true;
    } catch { say('That audio file could not be opened. Try MP3, M4A or WAV.'); return false; }
  };

  const saveTimer = useRef<number>(0);
  /** undoable = false is for undo/redo themselves. */
  // _keepExport: left over from the inline export (exports now go to the render list), kept so callers still line up.
  // alone: its own undo step, never merged with the edit before or after (the reset sits in the updater, which React may run late).
  const upd = (patch: Partial<Project> | ((p: Project) => Partial<Project>), _keepExport = false, undoable = true, alone = false) => {
    setProject((p) => {
      if (!p) return p;
      const r = typeof patch === 'function' ? patch(p) : patch;
      if (r === p) return p; // R30: an op that changed nothing (withTimeline gave p back): no undo step, no save
      const n = { ...p, ...r };
      const keys = changedKeys(p, n).join();
      if (undoable && keys) {
        // A drag or slider sends a burst of the same change: one undo step for the whole gesture.
        const at = performance.now();
        if (alone || keys !== lastPush.current.keys || at - lastPush.current.at > 400) undoRef.current.push(snapOf(p));
        lastPush.current = alone ? { at: 0, keys: '' } : { at, keys };
      }
      clearTimeout(saveTimer.current);
      pending.current = n;
      saveTimer.current = window.setTimeout(() => { pending.current = null; save(n); }, 500);
      return n;
    });
  };
  const setBg = (bg: Bg) => upd({ bg });
  const setText = (l: LayerId, patch: Partial<TextProps>, keepExport = false) => upd((p) => ({ textProps: { ...(p.textProps ?? {}), [l]: { ...(p.textProps?.[l] ?? {}), ...patch } } }), keepExport);
  const resetText = (l: LayerId, keys?: (keyof TextProps)[]) => upd((p) => {
    const cur = { ...(p.textProps?.[l] ?? {}) } as Record<string, unknown>;
    if (keys) for (const k of keys) delete cur[k]; else for (const k of Object.keys(cur)) delete cur[k];
    return { textProps: { ...(p.textProps ?? {}), [l]: cur as Partial<TextProps> } };
  });
  const shotEdit = (key: string, patch: ShotEdit | null) => upd((p) => withShotEdits(p, (cur) => patchShotEdits(cur, key, patch)));
  /** Reads the files into B-roll assets and returns the new asset ids. */
  const addBroll = async (files: File[], say = toast): Promise<string[]> => {
    const added: BrollAsset[] = [];
    for (const [i, f] of files.entries()) {
      setBusy(`Reading ${i + 1} of ${files.length}: ${f.name}`);
      try { added.push(await makeAsset(f)); } catch (e: any) { say(e?.message ?? `Could not open ${f.name}`); }
    }
    setBusy('');
    if (added.length) upd((p) => ({ brolls: [...(p.brolls ?? []), ...added] }));
    return added.map((a) => a.id);
  };
  const removeBroll = (id: string) => upd((p) => ({
    ...withShotEdits(p, (cur) => {
      const next = { ...cur };
      for (const [k, e] of Object.entries(next)) if (e.broll?.id === id) next[k] = { ...e, layout: e.layout === 'broll' ? undefined : e.layout, broll: undefined };
      return next;
    }),
    brolls: (p.brolls ?? []).filter((b) => b.id !== id),
  }));
  const autoPlace = () => {
    if (!edit || !project?.brolls?.length) return;
    const clips = project.brolls.filter((b) => b.blob);
    let k = 0;
    upd((p) => withShotEdits(p, (cur) => {
      const next = { ...cur };
      for (const s of edit.shots) {
        if (!s.hint?.pick || s.layout === 'broll' || !clips.length) continue;
        next[s.key] = { ...(next[s.key] ?? {}), layout: 'broll', broll: { id: clips[k++ % clips.length].id, mode: 'full' } };
      }
      return next;
    }));
  };
  /** Drive B-roll matched on this device and placed as one undo step; the toast says how many, or why none. */
  const autoDrive = (rows: FieldRow[]) => {
    if (!project || !edit) return;
    const { placements, reason } = autoBroll(edit, rows, { aspect: project.aspect });
    if (!placements.length) { toast(reason ?? NO_BROLL_MATCH); return; }
    const place = (p: Project) => withTimeline(p, edit, (tl) => placeAuto(tl, placements, rows));
    const hand = (p: Project) => p.timeline?.tracks.filter((t) => t.kind === 'broll').reduce((n, t) => n + t.items.filter((i) => i.props.auto !== true).length, 0) ?? 0;
    const n = hand(place(project)) - hand(project); // counted outside upd: its updater may run twice
    if (n <= 0) { toast('Every matched shot already has B-roll.'); return; } // nothing committed, so an old project stays as it was
    upd(place);
    toast(`Added ${n} B-roll clip${n === 1 ? '' : 's'} from Drive`);
  };
  /** Music panel "+": a real music item under the whole edit (auto music detached and dropped), one undo step. */
  const addMusicItem = (asset: NonNullable<Item['asset']>, name: string, size?: number) => {
    if (!edit || !project) return;
    // R35: what "+" replaces, read from the same synced timeline withTimeline hands addMusic
    const gone = musicReplaced(syncAuto(project.timeline ?? defaultTimeline(edit, project), edit, project), project, pack.group);
    upd((p) => withTimeline(p, edit, (tl) => addMusic(tl, p, pack.group, asset, edit.duration, { name, ...(size != null && { size }) })));
    toast(gone.length ? `${name} is now the music. Replaced: ${gone.join(', ')}` : `${name} is now the music`);
  };
  /** Music panel "+" on an effect: a real sfx item at the playhead. */
  const addSfxItem = (asset: NonNullable<Item['asset']>, name: string, len: number, size?: number) => {
    if (!edit) return;
    const at = sfxPlaceTime(now, edit.duration);
    upd((p) => withTimeline(p, edit, (tl) => addSfx(tl, asset, at, len, edit.duration, { name, ...(size != null && { size }) })));
    toast(`${name} added at ${fmt(at)}`);
  };
  const setKey = (k: Partial<Project['screen']['key']>) => project && upd({ screen: { ...project.screen, key: { ...project.screen.key, ...k } } });

  const editCaption = (gi: number, text: string) => {
    if (!project || !edit) return;
    // Hand-made captions hold their own words: a transcript edit would not show.
    if (project.timeline && capsFromTimeline(project.timeline)) { toast('These captions are hand-made now: edit them in the Subtitles tab.'); return; }
    const g = edit.caps[gi];
    const idx = g.words.map((w) => w.i!).filter((i) => i != null);
    if (!idx.length) return;
    const parts = text.trim().split(/\s+/).filter(Boolean);
    const spans = idx.map((i, k) => spanOf(project.words, i, g.words[k].w)), old = idx.map((i, k) => ({ ...project.words[i], w: g.words[k].w, e: project.words[i + spans[k] - 1].e })); // "/mindmap" stands for two heard words
    let repl: Word[];
    if (parts.length === old.length) repl = old.map((w, k) => ({ ...w, w: parts[k] }));
    else {
      const s = old[0].s, e = old[old.length - 1].e;
      const st = (e - s) / Math.max(1, parts.length);
      repl = parts.map((w, k) => ({ w, s: s + k * st, e: s + (k + 1) * st - 0.01 }));
    }
    const words = [...project.words];
    words.splice(idx[0], idx[idx.length - 1] - idx[0] + spans[spans.length - 1], ...repl);
    void setWords(words);
  };
  /** Corrected words: captions follow by themselves, hand-made captions get the same fix, and a Smart AI edit is written again from the new words. One undo step. */
  const setWords = async (words: Word[]) => {
    if (!project || !edit) return;
    const smart = project.plan?.by === 'smart', rows = smart ? await brollRows() : [], segs = edit.segs;
    upd((p) => {
      const fixed = p.timeline && fixItems(p.timeline, p.words, words), tl = fixed && { ...fixed, shotEdits: moveEdits(fixed.shotEdits, p.words, words) };
      const now: Project = { ...p, words, ...(p.shotEdits && { shotEdits: moveEdits(p.shotEdits, p.words, words) }), ...(tl && { timeline: tl }) };
      if (!smart || !p.plan) return now;
      const next = smartPlan(words, p.srcDur, { rows, segs, effects: !p.noZoom }), kept = p.plan.scenes.filter((x) => x.kept);
      const plan = { ...next, scenes: next.scenes.map((x) => (kept.some((k) => Math.abs(k.start - x.start) < 0.3) ? { start: x.start, on: 'face' as const, zoom: 1.12, kept: true as const } : x)) };
      const cut = renderEdit({ ...now, plan }, pack, { hook: hookPick }); // from the new words, so the saved captions are the new ones too
      return { ...withTimeline(now, cut, (t) => planClips(t, plan, cut)), plan };
    }, false, true, true);
  };

  const getAudio = async () => {
    if (!project?.file) return null;
    if (audioRef.current?.id === project.id) return audioRef.current.buf;
    const buf = await decodeAudio(project.file);
    audioRef.current = { id: project.id, buf };
    return buf;
  };

  /** The open project's silences, measured now if it is from before they were kept. */
  const quietOf = async (p: Project) => p.quiet ?? (await getAudio().then(async (b) => b && quietRanges(await to16kMono(b), 16000)).catch(() => null)) ?? undefined;

  const rendering = useActive() > 0; // R41: the package's V3 render shares the export cache
  const openId_ = useRef<string | undefined>(undefined);
  openId_.current = project?.id;
  /** Adds this edit to the render list. Everything below is this render's values, so later edits or another project don't change it. */
  const runExport = () => {
    if (!project?.file || !edit) return;
    const pr = project, file = project.file;
    renders.add({ projectId: pr.id, name: `${pr.name} · ${pr.aspect}`, file: `${fileSafe(pr.name)}_${pr.aspect.replace(':', 'x')}.mp4`, go: async (onProgress, signal) => {
      await loadFonts();
      const audio = await getAudio().catch(() => null);
      const sr = audio?.sampleRate ?? 48000;
      const bedRes = soundOn(bedSnd.sound, bedSnd.userSfx.length + planCues.length) ? await buildBed(edit, bedSnd.sound, { sr, group: pack.group, upload: await uploadBuf(sr), user: await userBufs(sr), quiet }) : null;
      // Drive clip references: full files fetched into memory for this render only (0–30 % of the bar); the queue empties the cache after each job.
      const { blob } = await exportMp4({ file, edit, pack, W: dims.w, H: dims.h, face: pr.face, captions: pr.captions, audio, bed: bedRes?.buf ?? null, look: { ...look, pics: await planPics(pr.plan) }, brolls: pr.brolls, timeline, sound: pr.sound, signal, audioFilter: pr.cleanup ? noiseGate : undefined, ...driveExport(timeline, onProgress) });
      // Mark the project that was rendered, open or not.
      const at = Date.now();
      if (openId_.current === pr.id) upd((p) => (p.id === pr.id ? { exported: at } : {}), true);
      else { const saved = await loadProject(pr.id).catch(() => null); if (saved) await save({ ...saved, exported: at }); }
      return blob;
    } });
    toast('Added to Renders');
  };

  const [macFolder, setMacFolderState] = useState(getMacFolder);
  const [pk, setPk] = useState<{ running: boolean; p: number; step: string; err?: string; note?: string }>({ running: false, p: 0, step: '' });
  const xml = async () => {
    if (!project?.file || !edit) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setPk({ running: true, p: 0, step: 'Starting' });
    try {
      await loadFonts();
      const pkgName = `${fileSafe(project.name)}_${project.aspect.replace(':', 'x')}`;
      const { zip, missing } = await buildPackage({
        project, edit, pack, W: dims.w, H: dims.h, pkgName, look, sound, upload: uploadBuf, user: userBufs,
        root: macFolder, signal: ac.signal, onProgress: (p, step) => setPk((x) => ({ ...x, p, step })),
      });
      download(zip, `${pkgName}.zip`, 'application/zip');
      setPk({ running: false, p: 1, step: '', note: `${(zip.size / 1048576).toFixed(1)} MB${missing.length ? ` · not on this device, left out: ${missing.join(', ')}` : ''}` });
    } catch (e: any) {
      setPk({ running: false, p: 0, step: '', err: e?.message === 'cancelled' ? undefined : (e?.message ?? String(e)) });
    }
  };

  /** Loads a scene plan: checks it, finds its pictures among the files and its clips and sounds in the library. Returns what to tell the user. */
  const loadPlan = async (files: File[]): Promise<string> => {
    const json = files.find((f) => /\.json$/i.test(f.name));
    if (!json) throw new Error('Choose plan.json together with its pictures.');
    const plan = readPlan(await json.text()), need = planNeeds(plan);
    if (project && Math.abs(plan.end - project.srcDur) > 1.5) throw new Error(`This plan is for a ${fmt(plan.end)} video. This one is ${fmt(project.srcDur)}.`);
    const missing = need.pics.filter((n) => !files.some((f) => f.name === n));
    if (missing.length) throw new Error(`Also choose: ${missing.join(', ')}.`);
    plan.pics = Object.fromEntries(need.pics.map((n) => [n, files.find((f) => f.name === n)! as Blob]));
    await planPics(plan).catch(() => { throw new Error('One of the pictures could not be opened.'); });
    const rows = need.clips.length || need.files.length ? (await loadIndex()).rows : [], lost: string[] = [];
    const find = (n: string) => { const r = rows.find((x) => x.name === n); if (!r) lost.push(n); return r; };
    plan.clips = Object.fromEntries(need.clips.flatMap((n) => { const r = find(n); return r ? [[n, r]] : []; }));
    plan.files = Object.fromEntries((await Promise.all(need.files.map(async (n) => { const r = find(n); if (!r) return []; try { return [[n, await fetchAsset(r.id)] as const]; } catch { lost.push(n); return []; } }))).flat());
    upd((p) => ({ ...(edit ? withTimeline(p, edit, (tl) => planClips(tl, plan, edit)) : {}), plan, capStyle: 'box' }), false, true, true);
    return lost.length ? `Loaded. Not in your library, so left out: ${[...new Set(lost)].join(', ')}.` : 'Loaded. Every clip and sound was found.';
  };
  /** Smart AI edit on the open project: the same cuts, with scenes written from the script. One undo step. */
  const makeSmart = async (): Promise<string> => {
    if (!project || !edit) return '';
    const plan = smartPlan(project.words, project.srcDur, { rows: await brollRows(), segs: edit.segs, effects: !project.noZoom });
    upd((p) => ({ ...withTimeline(p, edit, (tl) => planClips(tl, plan, edit)), plan }), false, true, true);
    const n = plan.scenes.filter((s) => s.on === 'page').length, b = Object.keys(plan.clips ?? {}).length;
    return `${plan.scenes.length} scenes: ${n} with graphics${b ? `, ${b} with B-roll` : ''}. Wrong one? Open Shots and press "Show speaker".`;
  };
  /** One scene of a smart plan back to the speaker, for when the app read the line wrong. */
  const sceneToSpeaker = (key: string) => upd((p) => { const i = +key.slice(4); return p.plan ? { plan: { ...p.plan, scenes: p.plan.scenes.map((s, k) => (k === i ? { start: s.start, on: 'face' as const, zoom: 1.12, kept: true as const } : s)), sounds: p.plan.sounds?.filter((x) => x.at < p.plan!.scenes[i].start || x.at >= (p.plan!.scenes[i + 1]?.start ?? Infinity)) }, ...(p.timeline && { timeline: { ...p.timeline, tracks: p.timeline.tracks.map((t) => (t.kind === 'broll' ? { ...t, items: t.items.filter((x) => x.props.shotKey !== key) } : t)) } }) } : {}; }, false, true, true);
  const removePlan = () => upd((p) => ({ ...(edit && p.timeline ? withTimeline(p, edit, dropPlanClips) : {}), plan: undefined }), false, true, true);

  const pickCanvasPhoto = async (f: File, say = toast) => {
    try {
      const img = await createImageBitmap(f);
      setCanvasPhoto({ img, w: img.width, h: img.height, avg: photoAvg(img) });
      upd({ canvasPhoto: f, canvas: { base: 'photo', dim: project?.canvas?.base === 'photo' ? project.canvas.dim : 0.45 } });
      return true;
    } catch { say('That image could not be opened. Try a JPG or PNG.'); return false; }
  };
  const pickBase = (b: BaseBg['base']) => {
    if (!project) return;
    const cur = project.canvas;
    if (b === 'preset') upd({ canvas: { base: 'preset' } });
    else if (b === 'color') upd({ canvas: { base: 'color', color: cur?.base === 'color' ? cur.color : basePack.bg } });
    else if (b === 'gradient') upd({ canvas: { base: 'gradient', id: cur?.base === 'gradient' ? cur.id : lumOf(basePack.bg) < 0.3 ? 'night' : 'paper' } });
    else { upd({ canvas: { base: 'photo', dim: cur?.base === 'photo' ? cur.dim : 0.45 } }); if (!canvasPhoto) canvasPhotoRef.current?.click(); }
  };

  /** Photo behind the keyed green screen. */
  const pickPhoto = async (f: File, say = toast) => {
    try {
      const img = await createImageBitmap(f);
      setPhoto({ img, w: img.width, h: img.height });
      upd({ photo: f, bg: { type: 'photo', dim: 0.15 } });
      return true;
    } catch { say('That image could not be opened. Try a JPG or PNG.'); return false; }
  };

  const relink = (f: File) => {
    if (!project) return;
    if (f.size !== project.fileSize && baseName(f.name) !== baseName(project.fileName)) toast('That looks like a different file — the edit may not line up.');
    const p = { ...project, file: f };
    setProject(p);
    setUrl(URL.createObjectURL(f));
    setStage('editor');
    save(p);
  };

  const faceOf = async (p: Project) => !p.thumb ? null : p.screen.on ? await faceFromScreen(p.thumb, p.screen.key.color) : (await findFace(p.thumb)) ?? (await faceFromDetector(p.thumb));
  const autoFace = async () => {
    if (!project?.thumb) return;
    const f = await faceOf(project);
    if (f) upd({ face: f }); else toast('Could not find the face automatically — tap between the eyes instead.');
  };

  // ---------- AI edit setup ----------
  const openRerun = () => {
    if (!project) return;
    setSetup({ p: project, found: project.face, meta: `${fmt(project.srcDur)} · ${project.srcW}×${project.srcH}`, rerun: true });
    setStage('setup');
    faceOf(project).then((f) => { if (f) setSetup((s) => s && { ...s, found: f }); }).catch(() => {});
    void quietOf(project).then((quiet) => { if (quiet) setSetup((s) => (s?.p.id === project.id ? { ...s, p: { ...s.p, quiet } } : s)); });
  };
  const runSetup = async (c: AiChoices) => {
    if (!setup) return;
    if (setup.rerun && !window.confirm(RERUN_CONFIRM)) return;
    const rows = c.broll ? await brollRows() : [];
    const quiet = c.cuts ? await quietOf(setup.p) : setup.p.quiet;
    const p = runAiEdit({ ...setup.p, quiet }, c, rows);
    const placed = p.timeline!.tracks.filter((t) => t.kind === 'broll').flatMap((t) => t.items).filter((i) => i.props.auto !== true).length;
    if (setup.rerun) { setSetup(null); upd((cur) => runAiEdit({ ...cur, quiet }, c, rows)); setStage('editor'); } // one undo step, on the live project
    else {
      // R38: the setup (and the transcription behind it) stays until the project is really saved
      try {
        const { freed } = await saveProject(p);
        if (freed.length) toast(`Browser storage was full — removed the saved video from: ${freed.join(', ')}. Their edits are kept.`);
      } catch { toast('Could not save this video in the browser. Free some space and press "Edit with AI" again.'); return; }
      setSetup(null);
      onSaved();
      openProject(p);
    }
    if (c.broll && !placed) toast(rows.length ? NO_BROLL_MATCH : NO_BROLL_INDEX);
  };
  const leaveSetup = () => {
    if (setup?.rerun) { setSetup(null); setStage('editor'); return; }
    reset();
    onRestart?.();
  };

  const reset = () => { abortRef.current?.abort(); undoRef.current = createUndo(100); setStage('drop'); setProject(null); setSetup(null); setError(''); };
  // 4.5: the pending autosave is written (and any save in flight finishes) before Projects trashes or deletes the project.
  if (closeRef) closeRef.current = async (ids) => {
    if (!mustClose(projRef.current?.id, ids)) return;
    clearTimeout(saveTimer.current);
    const p = pending.current;
    pending.current = null;
    if (p) save(p);
    await saving.current;
    reset();
  };
  useEffect(() => { onStage?.(stage); }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (startSignal) { reset(); processFile(startSignal.file, startSignal.template, startSignal.aspect); } }, [startSignal?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cmd/Ctrl+Z undo, Shift+Cmd/Ctrl+Z redo; a text field keeps its own undo.
  const projRef = useRef(project);
  projRef.current = project;
  const keysOn = useRef(active);
  keysOn.current = active && !tplOpen;
  useEffect(() => {
    if (stage !== 'editor') return;
    const onKey = (e: KeyboardEvent) => {
      if (!keysOn.current || !(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z' || isTypingTarget(e.target as HTMLElement | null)) return;
      const p = projRef.current;
      if (!p) return;
      e.preventDefault();
      const s = e.shiftKey ? undoRef.current.redo(snapOf(p)) : undoRef.current.undo(snapOf(p));
      if (s) { upd((cur) => applySnap(cur, s), false, false); lastPush.current = { at: 0, keys: '' }; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A timeline editor change as one undo step: detach the named auto items, run op; a refusal toasts and changes nothing. */
  const applyTl = (op: TlOp, detachIds: string[] = []): boolean => {
    const p = projRef.current;
    if (!p || !edit || !tlShown) return false;
    let why = '';
    const base = p.timeline ? p : { ...p, timeline: tlShown };
    const next = withTimeline(base, edit, (tl0) => {
      let tl = tl0, q = p;
      for (const id of detachIds) {
        const d = detach(tl, id, q, pack.group);
        if (d.refused) { why = d.refused; return d; }
        tl = d.tl; q = d.p;
      }
      const r = op(tl);
      if ('tracks' in r) return { tl: r, p: q };
      if (!r.ok) { why = r.reason; return { tl, p: q, refused: r.reason }; }
      return { tl: r.tl, p: q };
    });
    if (why) { toast(why); return false; }
    if (next === base) return true; // nothing changed: no undo step, nothing written
    // only the keys this changed, so a queued update to anything else isn't overwritten by this (older) p
    const patch = Object.fromEntries((['timeline', 'shotEdits', 'sound', 'userSfx'] as const).filter((k) => next[k] !== p[k]).map((k) => [k, next[k]]));
    upd(patch as Partial<Project>, false, true, true); // 1.2: each timeline edit is its own undo step, however quick the next one
    return true;
  };

  // Library → Use: route the asset into the input this project already has.
  const routeAsset = (row: LibRowLike, blob: Blob, shot: string | undefined, say: (m: string) => void) => {
    const blocked = useBlocked(stage);
    if (blocked || !project || !edit) { say(blocked ?? 'Open a video first'); return; }
    const file = new File([blob], row.name, { type: blob.type });
    const t = now;
    (async () => {
      switch (useAction(row.tab, project.screen.on)) {
        case 'broll': {
          const [id] = await addBroll([file], say);
          if (!id) return;
          let i = shot ? edit.shots.findIndex((s) => s.key === shot) : -1;
          if (i < 0) i = shotAt(edit.shots, t);
          if (i < 0) { say('B-roll added'); return; }
          const sh = edit.shots[i], key = sh.key;
          if (sh.scene) upd((p) => withTimeline(p, edit, (tl) => placeClip(tl, key, sh.outS, sh.outE, { kind: 'local', id }, row.name)));
          else upd((p) => withShotEdits(p, (cur) => ({ ...cur, [key]: { ...(cur[key] ?? {}), layout: 'broll', broll: { id, mode: 'full' } } })));
          say(`B-roll added to shot ${i + 1}`);
          return;
        }
        case 'music': if (await pickMusic(file, say)) say('Music set'); return;
        case 'sfx': {
          try { await sfxBuf({ id: row.id, blob }, 48000); } catch { say('That file could not be opened.'); return; }
          const at = sfxPlaceTime(t, edit.duration);
          upd((p) => ({ userSfx: [...(p.userSfx ?? []), { id: row.id, name: row.name, blob, t: at }] }));
          say(`Sound effect added at ${fmt(at)}`);
          return;
        }
        case 'bg': if (await pickPhoto(file, say)) { setBgTab('photo'); say('Background photo set'); } return;
        case 'canvas': if (await pickCanvasPhoto(file, say)) say('Background photo set'); return;
        case 'download': download(blob, row.name); say('Downloaded'); return;
        case 'open': say('Templates open in Drive.'); return;
      }
    })();
  };
  useEffect(() => { if (useSignal) routeAsset(useSignal.row, useSignal.blob, useSignal.shot, onUsed ?? toast); }, [useSignal?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- views ----------
  if (stage === 'drop') {
    return (
      <div className="page">
        <div className="page-head">
          <h1 className="h1">Upload your video</h1>
          <DeviceNote />
        </div>
        <p className="lede">Drop a raw talking-head clip. You get captions, pause cuts, punch-ins, splits and motion graphics — styled to your script. Green screen is removed automatically.</p>
        <div
          className={'drop' + (over ? ' over' : '')}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) processFile(f); }}
        >
          <div>
            <div className="drop-ic"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4M6 10l6-6 6 6" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg></div>
            <h2>Drop your raw video here</h2>
            <p>or pick it from your computer</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn btn-o btn-lg" onClick={() => inputRef.current?.click()}>Choose video</button>
              {onRestart && <button className="btn btn-g btn-lg" onClick={onRestart}>Browse templates</button>}
            </div>
            <input ref={inputRef} type="file" accept="video/*,.mov,.mp4,.m4v,.webm,.mkv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) processFile(f); e.target.value = ''; }} />
            <div className="specs"><span>MP4 · MOV · WebM</span><span>Up to 5 minutes</span><span>One person speaking</span><span>Green screen OK</span></div>
          </div>
        </div>
        {error && <div className="err">{error}</div>}
        <div className="opts">
          <div className="opt">
            <div className="opt-l">Format</div>
            <div className="seg">{(['9:16', '4:5', '1:1', '16:9'] as Aspect[]).map((a) => <button key={a} className={aspect === a ? 'on' : ''} onClick={() => setAspect(a)}>{a}</button>)}</div>
          </div>
          <div className="opt">
            <div className="opt-l">Spoken language</div>
            <select className="sel" value={lang} onChange={(e) => setLang(e.target.value)}>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="es">Spanish</option>
              <option value="fr">French</option>
              <option value="de">German</option>
              <option value="pt">Portuguese</option>
            </select>
          </div>
          <div className="opt">
            <div className="opt-l">Caption accuracy</div>
            <div className="seg">
              <button className={acc === 'fast' ? 'on' : ''} onClick={() => setAcc('fast')}>Fast</button>
              <button className={acc === 'accurate' ? 'on' : ''} onClick={() => setAcc('accurate')}>Accurate</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'working') {
    return (
      <div className="page">
        <div className="work">
          <div className="work-top">
            {working?.thumb ? <img className="work-thumb" src={working.thumb} alt="" /> : <div className="work-thumb" />}
            <div><div className="work-name">{working?.name}</div><div className="work-meta">{working?.meta}</div></div>
          </div>
          {STEPS.map((s) => {
            const v = steps[s.key];
            return (
              <div key={s.key} className={'step ' + v.status}>
                <div className="step-ic">{v.status === 'done' ? '✓' : ''}</div>
                <div>
                  <div className="step-t">{s.label}</div>
                  {v.status === 'run' && v.p > 0 && v.p < 1 && <div className="bar"><i style={{ width: `${v.p * 100}%` }} /></div>}
                </div>
                <div className="step-s">{v.note}</div>
              </div>
            );
          })}
          {error && (<><div className="err">{error}</div><div style={{ marginTop: 14 }}><button className="btn btn-g" onClick={reset}>Try another video</button></div></>)}
        </div>
      </div>
    );
  }

  if (stage === 'setup' && setup) {
    const sp = setup.p;
    return <AiSetup key={`${sp.id}:${setup.rerun ? 'rerun' : 'new'}`} name={sp.name} meta={setup.meta} thumb={sp.thumb} srcW={sp.srcW} srcH={sp.srcH} srcDur={sp.srcDur} words={sp.words} quiet={sp.quiet}
      initial={aiChoicesOf(sp)} found={setup.found} rerun={setup.rerun} onWords={(words) => { setSetup((x) => x && { ...x, p: { ...x.p, words } }); if (setup.rerun) void setWords(words); }} onBack={leaveSetup} onRun={runSetup} />;
  }

  if (stage === 'relink' && project) {
    return (
      <div className="page">
        <div className="work">
          <div className="work-top">
            {project.thumb ? <img className="work-thumb" src={project.thumb} alt="" /> : <div className="work-thumb" />}
            <div><div className="work-name">{project.name}</div><div className="work-meta">The video was removed from browser storage to free space. Your edit is saved.</div></div>
          </div>
          <p className="note">Pick the original file <b>{project.fileName}</b> again to keep editing.</p>
          <div className="row" style={{ marginTop: 14 }}>
            <button className="btn btn-o" onClick={() => relinkRef.current?.click()}>Re-attach video</button>
            <button className="btn btn-g" onClick={reset}>Back</button>
          </div>
          <input ref={relinkRef} type="file" accept="video/*,.mov,.mp4,.m4v,.webm,.mkv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) relink(f); e.target.value = ''; }} />
        </div>
      </div>
    );
  }

  if (!project || !edit) return null;
  const openShot = (k: string) => { setFocusShot((f) => ({ key: k, n: (f?.n ?? 0) + 1 })); setTab('shots'); };
  const cur = edit.caps.findIndex((c) => now >= c.outS && now < c.outE);
  const cut = project.srcDur - edit.duration;
  const counts = edit.shots.reduce<Record<string, number>>((a, s) => ((a[s.layout] = (a[s.layout] ?? 0) + 1), a), {});
  const bg = project.bg;

  return (
    <div className="page">
      <div className="ed-head">
        <input className="ed-title" value={project.name} onChange={(e) => upd({ name: e.target.value })} aria-label="Project name" />
        <DeviceNote />
        <button className="btn btn-g btn-sm" onClick={openRerun} title="Edit choices, shape and framing, then rebuild the timeline">Re-run AI edit</button>
        <button className="btn btn-g btn-sm" onClick={() => onRestart?.()}>+ New video</button>
      </div>
      <div className="ed">
        <div className="ed-main">
        <Player url={url} edit={edit} pack={pack} W={dims.w} H={dims.h} face={project.face} captions={project.captions} look={look}
          brolls={project.brolls ?? []} timeline={timeline} sel={sel} onSelect={(l) => { setSel(l); if (l) setTab('text'); }} onMove={(l, x, y) => setText(l, { x, y })} onTime={setNow} seekRef={seekRef} bed={bed}
          onShot={openShot} hideShotStrip={!!tlShown} active={active && !tplOpen} />
        {tlShown && <TimelineEditor active={active && !tplOpen} tl={tlShown} saved={!!project.timeline} edit={edit} now={now} srcDur={project.srcDur} brolls={project.brolls ?? []} seek={(t) => seekRef.current?.(t)} apply={applyTl}
          onShot={openShot}
          onSelect={(ids) => {
            const id = ids.length === 1 ? ids[0] : null;
            setTlSel(id);
            // captions are styled in the Text panel; every other item opens the Inspector
            if (id && tlShown.tracks.some((t) => t.kind === 'caption' && t.items.some((i) => i.id === id))) { setSel('caption'); setTab('text'); }
          }}
          url={url} mediaKey={project.id}
          onCaptionEdit={(start, text) => { const gi = edit.caps.reduce((b, c, i) => (Math.abs(c.outS - start) < Math.abs(edit.caps[b].outS - start) ? i : b), 0); if (edit.caps[gi]) editCaption(gi, text); }} />}
        </div>
        <div className="side">
          <div className="card">
            <div className="card-h"><div className="card-t">Export</div><div className="card-n">{fmt(edit.duration)} · {dims.w}×{dims.h}</div></div>
            <button className="btn btn-o btn-lg w100" onClick={runExport}>Export MP4</button>
            <div className="note" style={{ marginTop: 6 }}>Renders run one after another in the Renders tab; you can keep editing.</div>
            <div className="grid2" style={{ marginTop: 10 }}>
              <button className="btn btn-b btn-sm" onClick={xml} disabled={pk.running || rendering} title={rendering ? 'Wait for the render list to finish' : timeline && driveIds(timeline).length ? "Drive B-roll isn't included in the Premiere package yet" : 'One ZIP: a Premiere project and XML with every layer apart (your original video cut at each shot, B-roll, backgrounds, text and graphics, captions, voice, music, SFX), its media and an SRT'}>{pk.running ? `${pk.step} ${Math.round(pk.p * 100)}%` : 'Premiere package (.zip)'}</button>
              <button className="btn btn-g btn-sm" onClick={() => download(buildSrt(edit), `${fileSafe(project.name)}.srt`, 'text/plain')}>Captions only</button>
            </div>
            {pk.running && <button className="btn btn-g btn-sm w100" style={{ marginTop: 6 }} onClick={() => abortRef.current?.abort()}>Cancel package</button>}
            {pk.note && !pk.running && <div className="note">Package ready · {pk.note}</div>}
            {pk.err && <div className="err">{pk.err}</div>}
            <label className="hint" style={{ display: 'block', marginTop: 8 }}>
              Mac folder you unzip into (needed for Premiere to link the video and sound by itself)
              <input className="input" style={{ width: '100%', marginTop: 4 }} placeholder="/Users/you/Downloads" value={macFolder}
                onChange={(e) => { setMacFolderState(e.target.value); setMacFolder(e.target.value); }} />
            </label>
          </div>

          {tlSel && tlShown && <Inspector tl={tlShown} id={tlSel} now={now} apply={applyTl} refused={tlRefused} />}

          <MorphGroup className="tabs" value={tab} onChange={(v) => setTab(v as Tab)} options={TABS.map((tb) => ({ id: tb.id, label: <><Icon name={tb.icon} size={15} />{tb.name}</> }))} />

          {tab === 'style' && (
            <>
          <PlanCard key={project.id} plan={project.plan} onSmart={makeSmart} onLoad={loadPlan} onRemove={removePlan} onScript={() => download(scriptFile(project), `${fileSafe(project.name)}_script.json`, 'application/json')} />
          <div className="card">
            <div className="card-h">
              <div className="card-t">Template</div>
              <button className="btn btn-g btn-sm" onClick={() => setTplOpen(true)}>Change…</button>
            </div>
            <div className="note"><b>{project.templateId ? tplName ?? 'Template' : 'None'}</b> · {layoutWords(project.layoutMix)}{project.noZoom ? ' · no zoom' : ''}</div>
            <button className="btn btn-g btn-sm" style={{ marginTop: 8 }} disabled={!hasWeights(project.layoutMix) && !project.noZoom} onClick={() => upd({ layoutMix: undefined, noZoom: undefined })}
              title="Back to the style group's own layouts, with zoom">Reset layouts</button>
          </div>
          <EffectsCard fx={project.fx ?? []} text={project.fxText ?? {}} palette={!!project.palette} upd={upd} />
          {tplOpen && <TemplatePicker aspect={project.aspect} onPick={(t) => upd((p) => applyTemplate(p, t))} onClose={() => setTplOpen(false)} toast={toast} />}
          <details className="sgroup" open>
            <summary>Look</summary>
          <div className="card">
            <div className="card-h">
              <div className="card-t">Preset</div>
              <button className="btn btn-g btn-sm" onClick={() => upd({ seed: (project.seed + 7919) >>> 0 })} title="Same look, new edit decisions">↻ Shuffle edit</button>
            </div>
            <div className="chips scroll">
              {GROUPS.map((g) => (
                <div key={g.id} className="chips-g">
                  <div className="chips-h">{g.name}<span>{g.note}</span></div>
                  {PACKS.filter((p) => p.group === g.id).map((p) => (
                    <button key={p.id} className={'chip' + (pack.id === p.id ? ' on' : '')} onClick={() => upd({ packId: p.id, palette: undefined })}>
                      <span className="sw" style={{ background: p.bg, color: p.accent, border: `1px solid ${p.bg2}` }}><Icon name={p.icon} size={15} /></span>
                      <span>
                        <div className="chip-n">{p.subject}</div>
                        {project.autoPackId === p.id ? <div className="auto-tag">Matches script</div> : <div className="chip-s">{p.name}</div>}
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="note" style={{ marginTop: 10 }}>
              {Object.entries(counts).map(([k, v]) => `${v} ${LAYOUT_NAMES[k].toLowerCase()}`).join(' · ')}
              {cut > 0.5 && <> · {cut.toFixed(1)}s of pauses removed</>}
            </div>
          </div>
          {project.plan?.by === 'smart' && (
            <div className="card">
              <div className="card-h"><div className="card-t">Icons and objects</div></div>
              <div className="lk-l">Where it sits</div>
              <div className="seg" style={{ flexWrap: 'wrap' }}>{OBJ_STYLES.map((o) => <button key={o.id} className={(project.objects?.style ?? 'auto') === o.id ? 'on' : ''} onClick={() => upd({ objects: { ...project.objects, style: o.id } })}>{o.name}</button>)}</div>
              <div className="hint">Auto mixes them through the video. Objects always take the look's colours. Applies to graphics with one icon or object and a line of words.</div>
            </div>
          )}
          <div className="card">
            <div className="card-h"><div className="card-t">Look</div><div className="card-n">{groupById(pack.group).name} · {MOTIFS.find((m) => m.id === pack.motif)?.name}</div></div>
            <div className="lk-l">Layout style</div>
            <div className="seg small wrap">
              <button className={!groupPick ? 'on' : ''} onClick={() => upd({ group: 'auto' })} title="Use the preset's own layout style">Auto · {groupById(basePack.group).name}</button>
              {GROUPS.map((g) => <button key={g.id} className={groupPick === g.id ? 'on' : ''} onClick={() => upd({ group: g.id })}>{g.name}</button>)}
            </div>
            <div className="hint">{groupById(pack.group).note}.</div>
            <div className="lk-l">Hook title</div>
            <div className="seg small">
              <button className={!hookPick ? 'on' : ''} onClick={() => upd({ hookStyle: 'auto' })} title="Use the layout style's hook">Auto · {HOOK_NAMES[groupById(pack.group).hook]}</button>
              <button className={hookPick === 'lockup' ? 'on' : ''} onClick={() => upd({ hookStyle: 'lockup' })} title={HOOK_NOTES.lockup}>{HOOK_NAMES.lockup}</button>
              <button className={hookPick === 'lower' ? 'on' : ''} onClick={() => upd({ hookStyle: 'lower' })} title={HOOK_NOTES.lower}>{HOOK_NAMES.lower}</button>
            </div>
            <div className="hint">{HOOK_NOTES[hookPick ?? groupById(pack.group).hook]}.</div>
            <div className="lk-l">Background · last layer</div>
            <div className="seg small">
              {(['preset', 'color', 'gradient', 'photo'] as BaseBg['base'][]).map((b) => (
                <button key={b} className={(canvasBg?.base ?? 'preset') === b ? 'on' : ''} onClick={() => pickBase(b)}>{BASE_NAMES[b]}</button>
              ))}
            </div>
            {canvasBg?.base === 'color' && (
              <div className="swatches">
                {BASE_COLORS.map((c) => <button key={c} className={'swatch' + (canvasBg.color.toUpperCase() === c ? ' on' : '')} style={{ background: c }} onClick={() => upd({ canvas: { base: 'color', color: c } })} aria-label={c} />)}
                <label className="swatch picker" title="Any colour"><input type="color" value={canvasBg.color} onChange={(e) => upd({ canvas: { base: 'color', color: e.target.value } })} />+</label>
              </div>
            )}
            {canvasBg?.base === 'gradient' && (
              <div className="swatches">{BG_GRADIENTS.map((g) => <button key={g.id} title={g.name} className={'swatch big' + (canvasBg.id === g.id ? ' on' : '')} style={{ background: `linear-gradient(${g.angle}deg, ${g.a}, ${g.b})` }} onClick={() => upd({ canvas: { base: 'gradient', id: g.id } })} />)}</div>
            )}
            {canvasBg?.base === 'photo' && (
              <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-g btn-sm" onClick={() => canvasPhotoRef.current?.click()}><Icon name="imagePlus" size={15} /> {canvasPhoto ? 'Change photo' : 'Upload photo'}</button>
                {canvasPhoto && <label className="slider">Darken<input type="range" min={0} max={0.8} step={0.05} value={canvasBg.dim} onChange={(e) => upd({ canvas: { base: 'photo', dim: +e.target.value } })} /></label>}
              </div>
            )}
            <input ref={canvasPhotoRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pickCanvasPhoto(f); e.target.value = ''; }} />
            <div className="hint">{!canvasBg || canvasBg.base === 'preset' ? 'The preset’s own colour. Pick a colour, gradient or your photo to change it.' : 'Headlines, small type and accents recolour so they stay readable on it.'}</div>
            <div className="lk-l">Design · shapes &amp; pattern</div>
            <div className="cats sm">
              {([{ id: 'all', name: 'All' }, ...MOTIF_CATS] as { id: MotifCat | 'all'; name: string }[]).map((c) => (
                <button key={c.id} className={designCat === c.id ? 'on' : ''} onClick={() => setDesignCat(c.id)}>{c.name} <span>{MOTIFS.filter((m) => m.cat !== 'none' && (c.id === 'all' || m.cat === c.id)).length}</span></button>
              ))}
            </div>
            <div className="motifs">
              <button className={'motif' + (!motifPick ? ' on' : '')} onClick={() => upd({ motif: 'auto' })}><MotifThumb pack={pack} id={basePack.motif} /><span>Preset</span></button>
              <button className={'motif' + (motifPick === 'plain' ? ' on' : '')} onClick={() => upd({ motif: 'plain' })}><MotifThumb pack={pack} id="plain" /><span>None</span></button>
              {MOTIFS.filter((m) => m.cat !== 'none' && (designCat === 'all' || m.cat === designCat)).map((m) => <button key={m.id} className={'motif' + (motifPick === m.id ? ' on' : '')} onClick={() => upd({ motif: m.id })}><MotifThumb pack={pack} id={m.id} /><span>{m.name}</span></button>)}
            </div>
          </div>
          <div className="card">
            <div className="card-h">
              <div className="card-t">Caption template</div>
              <button className={'toggle' + (project.captions ? ' on' : '')} onClick={() => upd({ captions: !project.captions })} aria-label="Captions on/off" />
            </div>
            <div className="capgrid">
              <button className={'capchip' + (project.capStyle === 'auto' ? ' on' : '')} onClick={() => upd({ capStyle: 'auto' })}><b>Preset</b><span>{CAPTION_STYLES.find((c) => c.id === pack.capStyle)?.name}</span></button>
              {CAPTION_STYLES.map((c) => (
                <button key={c.id} className={'capchip' + (project.capStyle === c.id ? ' on' : '')} onClick={() => upd({ capStyle: c.id })} title={c.note}><b>{c.name}</b><span>{c.note}</span></button>
              ))}
            </div>
          </div>
          </details>
          <details className="sgroup" open>
            <summary>Motion</summary>
          <div className="card">
            <div className="card-h"><div className="card-t row"><Icon name="sparkles" size={16} /> Motion</div><div className="card-n">{(project.motion ?? 'basic') === 'great' ? 'Great' : 'Basic'}</div></div>
            <div className="seg small">
              <button className={(project.motion ?? 'basic') === 'basic' ? 'on' : ''} onClick={() => upd({ motion: 'basic' })}>Basic</button>
              <button className={project.motion === 'great' ? 'on' : ''} onClick={() => upd((p) => ({ motion: 'great', textLayer: p.textLayer ?? 'auto' }))}>Great</button>
            </div>
            <div className="hint">{project.motion === 'great' ? 'Strong ease-out and spring, letters landing about 2 frames apart, and real motion blur in the exported video. Export takes about 4× longer.' : 'Fast, clean motion. Switch to Great for premium motion graphics.'}</div>
            <div className="lk-l">Text layer</div>
            <div className="seg small wrap">
              {TEXT_LAYERS.map((l) => <button key={l.id} className={(project.textLayer ?? 'normal') === l.id ? 'on' : ''} onClick={() => upd({ textLayer: l.id })} title={l.note}>{l.name}</button>)}
            </div>
            <div className="hint">{TEXT_LAYERS.find((l) => l.id === (project.textLayer ?? 'normal'))?.note}. Only one layer shows each line; the Normal caption stays in the SRT and XML.</div>
          </div>
          </details>
          <details className="sgroup" open>
            <summary>Subject</summary>
          <div className="card">
            <div className="card-h">
              <div className="card-t row"><Icon name="image" size={16} /> Green screen {project.screen.detected && <span className="tag-b">detected</span>}</div>
              <button className={'toggle' + (project.screen.on ? ' on' : '')} onClick={() => upd({ screen: { ...project.screen, on: !project.screen.on } })} aria-label="Remove green screen" />
            </div>
            {project.screen.on ? (
              <>
                <div className="seg small">
                  {(['pack', 'color', 'gradient', 'pattern', 'photo'] as Bg['type'][]).map((t) => (
                    <button key={t} className={bgTab === t ? 'on' : ''} onClick={() => { setBgTab(t); if (t === 'pack') setBg({ type: 'pack' }); if (t === 'photo' && photo) setBg({ type: 'photo', dim: 0.15 }); }}>{t === 'pack' ? 'Preset' : t[0].toUpperCase() + t.slice(1)}</button>
                  ))}
                </div>
                {bgTab === 'color' && <div className="swatches">{BG_COLORS.map((c) => <button key={c} className={'swatch' + (bg.type === 'color' && bg.value === c ? ' on' : '')} style={{ background: c }} onClick={() => setBg({ type: 'color', value: c })} aria-label={c} />)}<label className="swatch picker"><input type="color" onChange={(e) => setBg({ type: 'color', value: e.target.value })} />+</label></div>}
                {bgTab === 'gradient' && <div className="swatches">{BG_GRADIENTS.map((g) => <button key={g.id} title={g.name} className={'swatch big' + (bg.type === 'gradient' && bg.id === g.id ? ' on' : '')} style={{ background: `linear-gradient(${g.angle}deg, ${g.a}, ${g.b})` }} onClick={() => setBg({ type: 'gradient', id: g.id })} />)}</div>}
                {bgTab === 'pattern' && (
                  <>
                    <div className="patterns">{BG_PATTERNS.map((pt) => <button key={pt.id} className={'capchip' + (bg.type === 'pattern' && bg.id === pt.id ? ' on' : '')} onClick={() => setBg({ type: 'pattern', id: pt.id, color: bg.type === 'pattern' ? bg.color : pack.bg })}><b>{pt.name}</b></button>)}</div>
                    <div className="swatches">{BG_COLORS.slice(0, 8).map((c) => <button key={c} className={'swatch' + (bg.type === 'pattern' && bg.color === c ? ' on' : '')} style={{ background: c }} onClick={() => setBg({ type: 'pattern', id: bg.type === 'pattern' ? bg.id : 'grid', color: c })} />)}</div>
                  </>
                )}
                {bgTab === 'photo' && (
                  <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
                    <button className="btn btn-g btn-sm" onClick={() => photoRef.current?.click()}><Icon name="camera" size={15} /> {photo ? 'Change photo' : 'Upload photo'}</button>
                    {bg.type === 'photo' && <label className="slider">Darken<input type="range" min={0} max={0.7} step={0.05} value={bg.dim} onChange={(e) => setBg({ type: 'photo', dim: +e.target.value })} /></label>}
                    <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) pickPhoto(f); e.target.value = ''; }} />
                  </div>
                )}
                <div className="sliders">
                  <label className="slider">Key strength<input type="range" min={0.1} max={0.9} step={0.02} value={project.screen.key.similarity} onChange={(e) => setKey({ similarity: +e.target.value })} /></label>
                  <label className="slider">Edge softness<input type="range" min={0.02} max={0.25} step={0.01} value={project.screen.key.smoothness} onChange={(e) => setKey({ smoothness: +e.target.value })} /></label>
                </div>
              </>
            ) : <div className="hint">Shot on green or blue? Turn this on to swap the background for a colour, gradient, pattern or your own photo.</div>}
          </div>
          <div className="card">
            <div className="card-h">
              <div className="card-t row"><Icon name="layers" size={16} /> Subject cut-out</div>
              <button className={'toggle' + (project.cutout !== false ? ' on' : '')} onClick={() => upd({ cutout: !(project.cutout !== false) })} aria-label="Subject cut-out" />
            </div>
            <div className="hint">{project.cutout === false ? 'Off. Turn on for a giant word behind the speaker, frame breaks and sticker shots.' : project.screen.on ? 'Uses your green-screen key for the cut-out.' : seg === 'loading' ? 'Loading the subject cut-out model (about 16 MB, first time only)…' : seg === 'failed' ? 'Subject cut-out could not load in this browser, so those shots fall back to plain frames. Try Chrome or Edge.' : 'Cuts out the speaker in your browser: text behind the head, frame breaks and stickers.'}</div>
          </div>
          </details>
          <details className="sgroup" open>
            <summary>Frame</summary>
          <div className="card">
            <div className="card-h"><div className="card-t">Format</div></div>
            <div className="seg">{(['9:16', '4:5', '1:1', '16:9'] as Aspect[]).map((a) => <button key={a} className={project.aspect === a ? 'on' : ''} disabled={!canMake(a, project.srcW, project.srcH)} title={canMake(a, project.srcW, project.srcH) ? undefined : NO_WIDE} onClick={() => upd({ aspect: a })}>{a}</button>)}</div>
            {!canMake('16:9', project.srcW, project.srcH) && <div className="note">{NO_WIDE}</div>}
          </div>
          <div className="card">
            <div className="card-h"><div className="card-t">Framing</div><button className="btn btn-g btn-sm" onClick={autoFace}><Icon name="target" size={14} /> Auto-find face</button></div>
            {project.thumb && (
              <div className="frame-pick" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); upd({ face: { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height } }); }}>
                <img src={project.thumb} alt="Source frame" />
                <div className="frame-dot" style={{ left: `${project.face.x * 100}%`, top: `${project.face.y * 100}%` }} />
              </div>
            )}
            <div className="hint">Tap <b>between the eyes</b>. Circle, punch-ins and splits keep that point centred.</div>
          </div>
          </details>
            </>
          )}

          {tab === 'text' && (
            <div className="card">
              <TextPanel pack={pack} W={dims.w} H={dims.h} capStyle={capStyle} text={project.textProps ?? {}} sel={sel ?? 'hook'} onSel={setSel} onChange={(l, patch) => setText(l, patch)} onReset={resetText} />
            </div>
          )}

          {tab === 'shots' && (
            <div className="card">
              <div className="card-h"><div className="card-t">Shots</div><div className="card-n">{edit.shots.length} shots</div></div>
              <ShotsPanel onSpeaker={project.plan?.by === 'smart' ? sceneToSpeaker : undefined} edit={edit} edits={project.timeline?.shotEdits ?? project.shotEdits ?? {}} clipLayouts={clipLayouts} brolls={project.brolls ?? []} now={now} onEdit={shotEdit} onSeek={(t) => seekRef.current?.(t)} segNote={project.cutout !== false && !project.screen.on && seg === 'loading' ? 'Loading subject cut-out…' : ''} cutout={project.cutout !== false} focus={focusShot} onPick={onPickShot} />
            </div>
          )}

          {tab === 'broll' && (
            <div className="card">
              <BrollPanel edit={edit} edits={project.timeline?.shotEdits ?? project.shotEdits ?? {}} brolls={project.brolls ?? []} busy={busy} onAdd={addBroll} onRemove={removeBroll} onEdit={shotEdit} onAuto={autoPlace} onSeek={(t) => seekRef.current?.(t)}
                stage={stage} exporting={rendering} onAutoDrive={autoDrive} onUseDrive={(row, blob) => routeAsset(row, blob, undefined, toast)} />
            </div>
          )}

          {tab === 'sound' && (
            <SoundPanel s={sound} set={setSound} group={pack.group} groupName={groupById(pack.group).name} events={sfxCount}
              upload={project.music?.blob ? { name: project.music.name } : null} onUpload={pickMusic}
              onClearUpload={() => upd((pr) => ({ music: undefined, sound: { ...soundOf(pr.sound), music: soundOf(pr.sound).music === 'upload' ? 'auto' : soundOf(pr.sound).music } }))}
              userSfx={project.userSfx ?? []} onRemoveUserSfx={(i) => upd((p) => ({ userSfx: (p.userSfx ?? []).filter((_, k) => k !== i) }))}
              status={soundNote} library={<MusicPanel onAddMusic={addMusicItem} onAddSfx={addSfxItem} toast={toast} />}
              timelineMusic={timeline?.tracks.filter((t) => t.kind === 'music' && !t.muted).flatMap((t) => t.items).filter((i) => i.props.auto !== true).map((i) => String(i.props.name ?? 'Music'))}
              timelineBeds={timeline?.tracks.filter((t) => t.kind === 'music' && !t.muted).flatMap((t) => t.items).filter((i) => i.props.bed === true).map((i) => String(i.props.name ?? 'Music'))} />
          )}
          {tab === 'subtitles' && (
            <SubtitlesPanel edit={edit} tl={timeline ?? defaultTimeline(edit, project)} pack={pack} capStyle={project.capStyle} now={now} name={fileSafe(project.name)} seed={project.seed} face={project.face}
              onStyle={(id) => upd({ capStyle: id })} onOp={(f) => upd((p) => withTimeline(p, edit, f))} onSeek={(t) => seekRef.current?.(t)} toast={toast} />
          )}
          {tab === 'captions' && (
            <>
          <CheckWords words={project.words} onWords={(w) => void setWords(w)} onSeek={(t) => seekRef.current?.(toOut(edit.segs, t) + 0.01)} />
          <div className="card">
            <div className="card-h"><div className="card-t">Caption text</div><div className="card-n">{edit.caps.length} lines</div></div>
            <div className="caps">
              {edit.caps.map((c, i) => (
                <div key={i + ':' + c.words.map((w) => w.w).join(' ')} className={'cap' + (i === cur ? ' now' : '')}>
                  <span onClick={() => seekRef.current?.(c.outS)}>{fmt(c.outS)}</span>
                  <input defaultValue={c.words.map((w) => w.w.trim()).join(' ')} onFocus={() => seekRef.current?.(c.outS + 0.01)} onBlur={(e) => { if (e.target.value !== e.target.defaultValue) editCaption(i, e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
                </div>
              ))}
            </div>
            <div className="hint">Fix any word, press Enter. Timing stays synced.</div>
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
