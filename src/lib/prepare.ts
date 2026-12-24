// A raw video -> an unsaved project: read, captions, look. One path for a single upload (Create) and a batch (batchrun.ts).
import { canMake, detectTheme, FONT_LOADS, type Aspect } from './packs';
import { hashStr } from './style';
import { fixWords } from './brandfix';
import { probe, decodeAudio, to16kMono, thumbnail, type Probe } from './media';
import { quietRanges } from './waveform';
import { settle } from './wordtime';
import { applyTemplate, allTemplates, type Template } from './templates';
import { autoTemplate, getDefault } from './taste';
import { detectScreen, faceFromScreen, faceFromDetector, DEFAULT_KEY } from './keyer';
import { findFace } from './segment';
import type { Face } from './rules';
import { cachedIndex, loadIndex } from './drive';
import { parseClipName, type NameFields } from './brollname';
import { createTranscriber, type OnStep } from './transcribe';
import type { LibRow } from './libindex';
import type { Project } from './db';

export const MAX_SEC = 300;
export const fmtLen = (t: number) => { const s = Math.round(t); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }; // 59.6 s is 1:00, not 0:60
export const baseName = (n: string) => n.replace(/\.[^.]+$/, '');
export const isVideo = (f: File) => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name);
export const NOT_VIDEO = 'That file is not a video. Upload an MP4, MOV or WebM.';
const NO_SPEECH = 'No speech was detected. Lite works with talking-head videos where someone speaks.';

let fontsReady: Promise<unknown> | null = null;
export const loadFonts = () => (fontsReady ??= Promise.all(FONT_LOADS.map((f) => document.fonts.load(f))).catch(() => {}));

/** The Drive B-roll rows for auto B-roll: the session's cached index, else a fresh read (only when the user asked for B-roll). */
export async function brollRows(): Promise<(LibRow & { fields: NameFields })[]> {
  const rows = (await cachedIndex().catch(() => null)) ?? (await loadIndex().catch(() => ({ rows: [] as LibRow[] }))).rows;
  return rows.filter((r) => r.tab === 'broll').map((r) => ({ ...r, fields: parseClipName(r.name, r.folder_path) }));
}

const newWorker = () => new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
let warm: Worker | null = null;
/** Fetches the caption AI's code while the page is fresh: a page left open through a site update or a lost connection can't fetch it later. */
export function warmCaptions() {
  if (warm) return;
  const w = (warm = newWorker());
  w.onerror = () => { if (warm === w) warm = null; }; // it did not load: the first video tries again
}
const transcribe = createTranscriber(() => { const w = warm ?? newWorker(); warm = null; return w; });

/** Reads the file's facts; throws, in plain words, when this video can't be edited. */
export async function checkVideo(file: File): Promise<Probe> {
  if (!isVideo(file)) throw new Error(NOT_VIDEO);
  const info = await probe(file).catch((e) => { throw /unrecognizable/.test(e?.message) ? new Error('This file could not be read as a video.') : e; });
  if (!info.canDecode) throw new Error('This browser cannot decode this video codec. Export it as H.264 MP4 and try again.');
  if (!info.hasAudio) throw new Error('This video has no audio, so there is nothing to caption or cut.');
  if (info.duration > MAX_SEC) throw new Error(`This video is ${fmtLen(info.duration)}. Lite handles up to ${MAX_SEC / 60} minutes — trim it and upload again.`);
  return info;
}

/** Where his face is, from five moments of the video. */
export async function faceIn(file: Blob, dur: number): Promise<Face | null> {
  const at = [0.08, 0.27, 0.46, 0.65, 0.84].map((f) => f * dur), pics: string[] = [];
  for (const t of at) { const u = await thumbnail(file, t, 640).catch(() => ''); if (u) pics.push(u); }
  return pics.length ? findFace(...pics) : null;
}

/** How to hear and shape a new video: the choices on the upload page. */
export interface SpeechOpts { aspect: Aspect; lang: string; acc: 'fast' | 'accurate' }
export interface PrepareOpts extends SpeechOpts {
  template?: Template | null;
  /** A batch has no setup screen to change the shape: 16:9 of an upright video becomes 9:16 before Auto picks a look for it. */
  fit?: boolean;
  id?: string;
  signal?: AbortSignal;
  onStep?: OnStep;
  /** Called once the file is read, before the slow part. */
  onInfo?: (meta: string, thumb: string) => void;
}

/** The project is not saved here. meta: length, size and how the look was chosen. */
export async function prepareVideo(file: File, o: PrepareOpts): Promise<{ p: Project; buf: AudioBuffer; meta: string }> {
  const { signal, onStep } = o;
  onStep?.('read', { status: 'run', note: 'checking…' });
  const info = await checkVideo(file);
  const thumb = await thumbnail(file, Math.min(1, info.duration / 3)).catch(() => '');
  const size = `${fmtLen(info.duration)} · ${info.width}×${info.height}`;
  o.onInfo?.(`${size} · ${(file.size / 1048576).toFixed(1)} MB`, thumb);
  signal?.throwIfAborted();
  // green screen + face
  let screen = { on: false, detected: false, key: DEFAULT_KEY };
  let face: Face = { x: 0.5, y: 0.3 };
  if (thumb) {
    const scr = await detectScreen(thumb).catch(() => null);
    if (scr?.isScreen) {
      screen = { on: true, detected: true, key: { ...DEFAULT_KEY, color: scr.color } };
      face = (await faceIn(file, info.duration)) ?? (await faceFromScreen(thumb, scr.color).catch(() => null)) ?? face;
    } else {
      face = (await faceIn(file, info.duration)) ?? (await faceFromDetector(thumb)) ?? face;
    }
  }
  const buf = await decodeAudio(file, (p) => onStep?.('read', { p, note: `${Math.round(p * 100)}%` }));
  const pcm = await to16kMono(buf);
  onStep?.('read', { status: 'done', p: 1, note: screen.detected ? 'green screen found' : '' });
  signal?.throwIfAborted();
  if (!pcm.some((v) => Math.abs(v) > 0.001)) throw new Error(NO_SPEECH); // a silent track: the caption AI would make a word up
  const quiet = quietRanges(pcm, 16000); // before transcribe: it takes the samples away
  const heard = await transcribe(pcm, { model: o.acc, language: o.lang, device: new URLSearchParams(location.search).has('cpu') ? 'wasm' : 'auto', onStep, signal });
  const words = settle(fixWords(heard.words).words, quiet);   // ANIK, UGENTIC, CloneIQ… spelled right in every caption
  const text = heard.text;
  onStep?.('listen', { status: 'done', p: 1, note: `${words.length} words` });
  onStep?.('design', { status: 'run' });
  await loadFonts();
  if (!words.length) throw new Error(NO_SPEECH);
  const made: Project = {
    id: o.id ?? crypto.randomUUID(), name: baseName(file.name), created: Date.now(), updated: Date.now(), fileName: file.name, fileSize: file.size, file, thumb,
    srcDur: info.duration, srcW: info.width, srcH: info.height, words, quiet, packId: 'auto', autoPackId: detectTheme(text).packId,
    capStyle: 'auto', aspect: o.fit && !canMake(o.aspect, info.width, info.height) ? '9:16' : o.aspect, seed: hashStr(file.name + file.size), face, captions: true,
    screen, bg: { type: 'pack' }, cutout: true, textProps: {}, shotEdits: {}, brolls: [],
  };
  // No template picked: the default look, else Auto: one that fits the script
  const all = o.template ? [] : await allTemplates();
  const own = all.find((t) => t.look && t.id === getDefault()); // the look the user made the default
  const found = o.template || own ? null : autoTemplate(text, all, made.aspect, made.seed);
  const use = o.template ?? own ?? found;
  const p = use ? applyTemplate(made, use) : made; // before the setup, so the first edit already uses it
  onStep?.('design', { status: 'done', p: 1 });
  return { p, buf, meta: `${size}${found ? ` · Auto picked: ${found.name}` : own ? ` · Default look: ${own.name}` : ''}` };
}
