// Writes the package's timeline as a real Premiere project (.prproj = gzipped XML), so it opens with a double click and every cut, effect and
// layer is live. The object shapes come from a project Premiere 27 saved itself (prproj.template.json, made by scripts/prproj-template.mjs):
// each media file and each clip is a copy of a sample one with new ids, names and times. Pure (no DOM).
import { layers, PKG_FPS, type Key, type PkgClip, type PkgMedia, type PkgXmlOpts } from './xmlpack.ts';

const TICK = 254016000000 / PKG_FPS;
/** The Project panel: one bin per kind of file, in this order; the sequence stays alone beside them. */
const BINS: Record<string, string> = { 'V1 Main video': '01 Main video', 'V2 B-roll': '02 B-roll', 'V3 Background': '03 Background', 'V4 Text + graphics': '04 Text + graphics', 'V5 Captions': '05 Captions', 'A1 Voice': '01 Main video', 'A2 Music': '06 Music', 'A3 SFX': '07 SFX', srt: '08 Text edit' };
const LABEL: Record<string, number> = { Violet: 0, Iris: 1, Caribbean: 2, Lavender: 3, Cerulean: 4, Forest: 5, Rose: 6, Mango: 7 };
type Ids = Map<string, string>;
interface Obj { id: string; tag: string; text: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const base = (p: string) => p.split('/').pop()!;
const put = (text: string, tag: string, v: string | number) => text.replace(new RegExp(`(<${tag}>)[^<]*(</${tag}>)`, 'g'), (_, a, b) => a + v + b);
const REF = /Object(U?)Ref="([^"]+)"/g;
const refs = (t: string) => [...t.matchAll(REF)].map((m) => m[2]);

/** template: the "xml" of prproj.template.json. Times and names come from the same layers() the XML uses. */
export function buildPrproj(o: PkgXmlOpts, template: string): string {
  const objs = new Map<string, Obj>();
  const rx = /^\t<(\w+) Object(U?ID)="([^"]+)"[^]*?^\t<\/\1>\n/gm;
  for (const m of template.matchAll(rx)) objs.set(m[3], { id: m[3], tag: m[1], text: m[0] });
  const head = template.slice(0, template.search(/^\t<\w+ Object(U?)ID=/m));
  const all = [...objs.values()], by = (tag: string) => all.filter((x) => x.tag === tag);
  /** An object and everything it points at, stopping at (and leaving out) what is already in skip. */
  const closure = (id: string, skip: Set<string>, got = new Set<string>()): Set<string> => {
    if (skip.has(id) || got.has(id) || !objs.has(id)) return got;
    got.add(id); refs(objs.get(id)!.text).forEach((r) => closure(r, skip, got)); return got;
  };

  // the sample media: its bin entry, master clip, sources, streams and file
  const media = by('ClipProjectItem').filter((p) => /<Name>P(STEREO|SILENT|IMG|WAV)\./.test(p.text)).map((p) => {
    const ids = closure(p.id, new Set()), has = (tag: string) => [...ids].find((i) => objs.get(i)!.tag === tag);
    return { name: /<Name>([^<.]+)/.exec(p.text)![1], item: p.id, ids, master: has('MasterClip')!, video: has('VideoMediaSource'), audio: has('AudioMediaSource'), markers: has('Markers') };
  });
  const srtItem = by('ClipProjectItem').find((p) => p.text.includes('<Name>PSRT.'))!, srtIds = closure(srtItem.id, new Set());
  const shared = new Set([...media.flatMap((m) => [...m.ids]), ...srtIds]);
  const clips = [...by('VideoClipTrackItem'), ...by('AudioClipTrackItem')].map((t) => {
    const ids = closure(t.id, shared), body = [...ids].map((i) => objs.get(i)!.text).join('');
    return { id: t.id, ids, video: t.tag === 'VideoClipTrackItem', motion: />Position</.test(body), opacity: /<Name>Opacity<[^]*?<Keyframes>/.test(body) };
  });
  const sampled = new Set([...shared, ...clips.flatMap((c) => [...c.ids])]);
  const keep = all.filter((x) => !sampled.has(x.id));

  let next = Math.max(...[...objs.keys()].filter((k) => /^\d+$/.test(k)).map(Number)) + 1;
  const out: string[] = [];
  /** Copies a set of objects with new ids; known: ids that point somewhere already written. */
  const copy = (ids: Set<string>, known: Ids, edit: (x: Obj) => string): Ids => {
    const map: Ids = new Map(known);
    for (const i of ids) map.set(i, /^\d+$/.test(i) ? String(next++) : crypto.randomUUID());
    for (const i of ids) {
      const x = objs.get(i)!;
      out.push(edit(x).replace(/Object(U?ID)="[^"]+"/, `Object$1="${map.get(i)}"`).replace(REF, (_, u, r) => `Object${u}Ref="${map.get(r) ?? r}"`)
        .replace(/<(ClipID|FileKey|ID)>[0-9a-f]{8}-[0-9a-f-]{27}</g, (_, t) => `<${t}>${crypto.randomUUID()}<`));
    }
    return map;
  };

  // Premiere follows a moved folder by comparing full paths, so an unknown folder still gets one. Files with sound are asked for once then:
  // Premiere only trusts them with a stamp it computes from the file itself.
  const { end, video, audio } = layers(o), root = o.root.trim().replace(/\/+$/, '') || '/Users/Shared';
  // ---------- media ----------
  interface Placed { master: string; video?: string; audio?: string; markers?: string }
  const placed = new Map<string, Placed>(), bins = new Map<string, string[]>();
  let count = 0;
  const addMedia = (m: PkgMedia, label: number, track: string): Placed => {
    const had = placed.get(m.path); if (had) return had;
    const p = media.find((x) => x.name === (m.kind === 'audio' ? 'PWAV' : m.kind === 'image' ? 'PIMG' : m.silent ? 'PSILENT' : 'PSTEREO'))!;
    const file = esc(base(m.path)), len = Math.round(m.dur * PKG_FPS) * TICK, rel = `./${m.path.split('/').slice(1).join('/')}`;
    const mono = m.channels === 1;
    const map = copy(p.ids, new Map(), (x) => {
      let t = x.text;
      if (x.tag === 'ClipProjectItem') t = put(t.replace(/(<ID>)\d+/, `$1${1000001 + count}`), 'project.icon.view.grid.order', bins.get(BINS[track])?.length ?? 0);
      if (x.tag !== 'VideoStream' && x.tag !== 'AudioStream') t = put(put(put(t, 'Name', file), 'ClipName', file), 'Title', file);
      if (x.tag === 'Media') { t = put(t, 'RelativePath', esc(rel)); for (const k of ['ActualMediaFilePath', 'FilePath']) t = put(t, k, esc(`${root}/${m.path}`)); }
      if (m.kind !== 'image') t = put(put(t, 'OriginalDuration', len), 'Duration', len).replace(/<MediaOutPoint>\d+/, `<MediaOutPoint>${len}`);
      if (x.tag === 'VideoStream') t = put(t, 'FrameRect', `0,0,${m.w},${m.h}`);
      return monoed(put(t, 'asl.clip.label.name', `BE.Prefs.LabelColors.${label}`).replace(/(<Column\.PropertyText\.Label>)[^<]*/, `$1BE.Prefs.LabelColors.${label}`), x.tag, mono);
    });
    const at = (id?: string) => (id ? map.get(id) : undefined);
    count++; bins.set(BINS[track], [...(bins.get(BINS[track]) ?? []), at(p.item)!]);
    const r = { master: at(p.master)!, video: at(p.video), audio: at(p.audio), markers: at(p.markers) };
    placed.set(m.path, r); return r;
  };

  // ---------- clips ----------
  const num = (ks: Key[], from: number) => ({ start: `-91445760000000000,${ks[0].v},0,0,0,0,0,0`, keys: ks.length > 1 ? ks.map((k) => `${(from + k.f) * TICK},${k.v},0,0,0,0.16666700000000001,0,0.16666700000000001;`).join('') : '' });
  const param = (t: string, v: { start: string; keys: string }) => {
    t = put(t.replace(/^\t*<(Keyframes)>[^<]*<\/\1>\n/gm, '').replace(/^\t*<IsTimeVarying>[^<]*<\/IsTimeVarying>\n/gm, ''), 'StartKeyframe', v.start);
    return v.keys ? t.replace(/^(\t*)<Name>/m, '$1<IsTimeVarying>true</IsTimeVarying>\n$1<Name>').replace(/^(\t*)<StartKeyframe>.*\n/m, (l, tab) => `${l}${tab}<Keyframes>${v.keys}</Keyframes>\n`) : t;
  };
  const addClip = (c: PkgClip, isVideo: boolean, track: string): string => {
    const m = addMedia(c.media, LABEL[c.label], track), wants = !!(c.scale || c.pos), file = esc(base(c.media.path));
    const p = clips.find((x) => x.video === isVideo && x.motion === wants && x.opacity === !!c.opacity)!;
    // what the sample clip shares with its media now points at this clip's media
    const known: Ids = new Map();
    for (const s of media) { known.set(s.master, m.master); if (s.video) known.set(s.video, m.video!); if (s.audio) known.set(s.audio, m.audio!); if (s.markers) known.set(s.markers, m.markers!); }
    const map = copy(p.ids, known, (x) => {
      let t = x.text;
      if (x.id === p.id) {
        t = t.replace(/^\t*<Start>\d+<\/Start>\n/m, '').replace(/^(\t*)<End>\d+<\/End>/m, (_, tab) => `${c.start ? `${tab}<Start>${c.start * TICK}</Start>\n` : ''}${tab}<End>${c.end * TICK}</End>`);
        return isVideo ? put(t, 'FrameRect', `0,0,${o.W},${o.H}`) : t;
      }
      if (x.tag === 'SubClip') return put(t, 'Name', file);
      if (x.tag === 'VideoClip' || x.tag === 'AudioClip') return monoed(put(put(put(t, 'InPoint', c.in * TICK), 'OutPoint', (c.in + c.end - c.start) * TICK), 'asl.clip.label.name', `BE.Prefs.LabelColors.${LABEL[c.label]}`), x.tag, c.media.channels === 1);
      const name = /<Name>([^<]*)</.exec(t)?.[1];
      if (name === 'Position') {
        const v = (k: { x: number; y: number }) => `${k.x / o.W}:${k.y / o.H},0,0,0,0,0,0,5,4,0,0,0,0`, ks = c.pos ?? [{ f: 0, x: o.W / 2, y: o.H / 2 }];
        return param(t, { start: `-91445760000000000,${v(ks[0])}`, keys: ks.length > 1 ? ks.map((k) => `${(c.in + k.f) * TICK},${v(k)};`).join('') : '' });
      }
      if (name === 'Scale') return param(t, num(c.scale ?? [{ f: 0, v: 100 }], c.in));
      if (name === 'Scale Width') return param(t, num([{ f: 0, v: c.scale?.[0].v ?? 100 }], c.in));
      if (name === 'Opacity' && c.opacity) return param(t, num(c.opacity, c.in));
      return t;
    });
    return map.get(p.id)!;
  };

  // ---------- subtitles: an imported .srt keeps its lines inside the project, one Caption and one text Block each ----------
  const subtitles = (srt: NonNullable<PkgXmlOpts['srt']>): string => {
    const file = esc(base(srt.path)), cues = srt.cues.map((c) => ({ s: Math.round(c.s * PKG_FPS) * TICK, e: Math.round(c.e * PKG_FPS) * TICK, text: c.text })).filter((c) => c.e > c.s);
    const one = (tag: string) => objs.get([...srtIds].find((i) => objs.get(i)!.tag === tag)!)!, caption = one('Caption'), block = one('Block'), len = cues.at(-1)?.e ?? TICK;
    const seconds = cues.map((c) => {
      const cap = String(next++), text = String(next++), blob = captionText(/<FormattedTextData[^>]*>([^<]*)/.exec(block.text)![1], c.text);
      out.push(put(put(caption.text, 'TimeStart', c.s), 'TimeEnd', c.e).replace(/ObjectID="\d+"/, `ObjectID="${cap}"`).replace(/ObjectRef="\d+"/, `ObjectRef="${text}"`),
        block.text.replace(/ObjectID="\d+"/, `ObjectID="${text}"`).replace(/<FormattedTextData[^>]*>[^<]*/, `<FormattedTextData Encoding="base64" BinaryHash="${crypto.randomUUID().slice(0, 28)}${(blob.length + 12).toString(16).padStart(8, '0')}">${btoa(String.fromCharCode(...blob))}\n\t\t`));
      return cap;
    });
    const map = copy(new Set([...srtIds].filter((i) => !['Caption', 'Block'].includes(objs.get(i)!.tag))), new Map(), (x) => {
      let t = put(put(put(x.text, 'Name', file), 'ClipName', file), 'Title', file);
      if (x.tag === 'ClipProjectItem') t = t.replace(/(<ID>)\d+/, `$1${1000001 + count++}`);
      if (x.tag === 'Media') { t = put(t, 'RelativePath', esc(`./${srt.path.split('/').slice(1).join('/')}`)); for (const k of ['ActualMediaFilePath', 'FilePath']) t = put(t, k, esc(`${root}/${srt.path}`)); }
      if (x.tag === 'CaptionCollection') t = t.replace(/(<CaptionMap [^>]*>\n)[^]*?(\t\t<\/CaptionMap>)/, (_, a, b) => a + cues.map((c, i) => `\t\t\t<CaptionMapItem Version="1" Index="${i}">\n\t\t\t\t<First>${c.e}</First>\n\t\t\t\t<Second ObjectRef="${seconds[i]}"/>\n\t\t\t</CaptionMapItem>\n`).join('') + b);
      return put(put(t, 'OriginalDuration', len), 'Duration', len).replace(/(<MediaOutPoint>)\d+/, `$1${len}`);
    });
    return map.get(srtItem.id)!;
  };

  // ---------- the project around them ----------
  const lists = new Map<string, string[]>();
  for (const t of video) lists.set(t.name, t.clips.map((c) => addClip(c, true, t.name)));
  for (const t of audio) lists.set(t.name, t.clips.map((c) => addClip(c, false, t.name)));
  if (o.srt) {
    addMedia(o.srt.help, LABEL.Mango, 'srt');
    bins.get(BINS.srt)!.unshift(subtitles(o.srt));
  }
  const items = (ids: string[]) => ids.map((r, i) => `\t\t\t\t<Item Index="${i}" ObjectURef="${r}"/>\n`).join('');
  const folders = [...bins].sort(([a], [b]) => a.localeCompare(b)).map(([name, ids], i) => {
    const id = crypto.randomUUID();
    out.push(`\t<BinProjectItem ObjectUID="${id}" ClassID="dbfd6653-24da-480e-a35e-ba45e9504e4b" Version="1">\n\t\t<ProjectItem Version="1">\n\t\t\t<Node Version="1">\n\t\t\t\t<Properties Version="1">\n\t\t\t\t\t<project.icon.view.grid.order>${i + 1}</project.icon.view.grid.order>\n\t\t\t\t\t<Column.PropertyText.Label>BE.Prefs.LabelColors.7</Column.PropertyText.Label>\n\t\t\t\t</Properties>\n\t\t\t\t<ID>${1000001 + ++count}</ID>\n\t\t\t</Node>\n\t\t\t<Name>${esc(name)}</Name>\n\t\t</ProjectItem>\n\t\t<ProjectItemContainer Version="1">\n\t\t\t<Items Version="1">\n${items(ids)}\t\t\t</Items>\n\t\t</ProjectItemContainer>\n\t</BinProjectItem>\n`);
    return id;
  });
  const kept = keep.map((x) => {
    let t = x.text;
    if (x.tag === 'RootProjectItem') {
      const seq = refs(/<Items [^]*?<\/Items>/.exec(t)![0]).filter((r) => !shared.has(r));
      t = t.replace(/<Items ([^>]*)>[^]*?<\/Items>/, (_, a) => `<Items ${a}>\n${items([...seq, ...folders])}\t\t\t</Items>`);
    } else if (x.tag === 'VideoClipTrack' || x.tag === 'AudioClipTrack') {
      const ids = lists.get(/<MZ\.TrackName>([^<]*)/.exec(t)![1]) ?? [];
      t = t.replace(/^\t*<TrackItems [^]*?<\/TrackItems>\n/m, '');
      if (ids.length) t = t.replace(/(<ClipItems [^>]*>\n)/, (l) => `${l}\t\t\t\t<TrackItems Version="1">\n${ids.map((r, i) => `\t\t\t\t\t<TrackItem Index="${i}" ObjectRef="${r}"/>\n`).join('')}\t\t\t\t</TrackItems>\n`);
    } else if (x.tag === 'Sequence') t = put(put(t, 'MZ.Sequence.PreviewFrameSizeWidth', o.W), 'MZ.Sequence.PreviewFrameSizeHeight', o.H);
    else if (x.tag === 'VideoTrackGroup') t = put(t, 'FrameRect', `0,0,${o.W},${o.H}`);
    else if (x.tag === 'VideoSequenceSource' || x.tag === 'AudioSequenceSource') t = put(t, 'OriginalDuration', end * TICK);
    if (x.tag === 'ClipProjectItem') t = t.replace(/(<ID>)\d+/, `$1${1000001 + ++count}`).replace(/(<project\.icon\.view\.grid\.order>)\d+/, (_, a) => `${a}0`);
    return t.replace(/>TPLSEQ</g, () => `>${esc(o.name)}<`).replace(/(<MediaOutPoint>)\d+/, `$1${end * TICK}`).replace(/<NextID>\d+/, `<NextID>${1000003 + count}`);
  });
  // Its own ids for the project, sequence and tracks: Premiere takes two open projects with the same ones for one and closes both.
  const own = new Map([...keep.map((x) => x.id).filter((i) => i.includes('-')), /<MZ\.Project\.GUID>([^<]+)/.exec(template)![1]].map((i) => [i, crypto.randomUUID()] as const));
  return (head + kept.join('') + out.join('') + '</PremiereData>\n').replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, (i) => own.get(i) ?? i);
}

/** Premiere's text block with other words: they are the last thing in it, after their length, and the block's own size is its first number. */
export function captionText(sample: string, text: string): Uint8Array {
  const old = Uint8Array.from(atob(sample.trim()), (c) => c.charCodeAt(0)), was = 9, at = old.length - 12 - 4, words = new TextEncoder().encode(text); // the sample says "Hello one": 9 letters, 3 zeros
  const pad = (n: number) => n + 8 - (n % 8), blob = new Uint8Array(at + 4 + pad(words.length + 4) - 4), v = new DataView(blob.buffer), from = new DataView(old.buffer);
  if (from.getUint32(at, true) !== was) throw new Error('The Premiere template has changed.');
  blob.set(old.subarray(0, at)); v.setUint32(at, words.length, true); blob.set(words, at + 4);
  v.setUint32(0, from.getUint32(0, true) + blob.length - old.length, true);
  return blob;
}

/** A one-channel voice: the sample's second channel taken out. */
function monoed(t: string, tag: string, mono: boolean): string {
  if (!mono) return t;
  t = t.replace(/<AudioChannelLayout>[^<]*</, '<AudioChannelLayout>[{"channellabel":0}]<');
  if (tag === 'AudioClip') t = t.replace(/^\t*<SecondaryContentItem Index="1"[^>]*>\n/m, '');
  if (tag === 'ClipChannelSerializer' && /<mSourceChannelIndex>1</.test(t)) t = put(t, 'SourceClipIndex', '18446744073709551615');
  return t;
}
