// Inspector for the item selected in the timeline (Task 1.3): keyed x / y / scale / rotation / opacity / volume, an ease,
// "Link to speech", and on Main Video clips a layout select. Every change is one apply() (one undo step), detaching an auto item first.
import { useEffect, useMemo, useRef, useState } from 'react';
import { mainTrack, timelineSegs, type Timeline, type KeyProp, type Ease, type TrackKind } from '../../lib/tracks';
import { setKey, removeKey, setProps, linkToSpeech } from '../../lib/tledit';
import { spansOf } from '../../lib/tlview';
import { sampleKey } from '../../lib/overlay';
import { LAYOUT_NAMES } from '../Player';
import { LAYOUTS } from './ShotsPanel';
import type { TlOp } from './TimelineEditor';

interface Props {
  tl: Timeline; id: string; now: number; apply: (op: TlOp, detachIds?: string[]) => boolean;
  /** Why this auto item can't be detached (so not edited here), from Create's probe; rows are disabled and this shows once. */
  refused?: string;
}

/** A number field that follows `value` while it isn't focused and never remounts, so typing during playback keeps focus. */
function NumField({ value, onCommit, ...rest }: { value: number; onCommit: (raw: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onBlur'>) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { const el = ref.current; if (el && document.activeElement !== el) el.value = String(value); }, [value]);
  return <input ref={ref} className="tp-in" type="number" defaultValue={value} {...rest}
    onBlur={(e) => onCommit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

const KIND: Record<TrackKind, string> = { video: 'Main Video clip', broll: 'B-roll', text: 'Text', caption: 'Caption', media: 'Media', audio: 'Audio', music: 'Music', sfx: 'Sound effect' };
// Stored units (overlay.ts): x, y 0..1 of the frame; scale 1 = 100 %; rotation degrees; opacity 0..1; volume gain 1 = 100 %.
const ROWS: { p: KeyProp; name: string; unit: string; f: number }[] = [
  { p: 'x', name: 'X', unit: '%', f: 100 }, { p: 'y', name: 'Y', unit: '%', f: 100 }, { p: 'scale', name: 'Scale', unit: '%', f: 100 },
  { p: 'rotation', name: 'Rotation', unit: '°', f: 1 }, { p: 'opacity', name: 'Opacity', unit: '%', f: 100 },
];
const VOLUME = [{ p: 'volume' as KeyProp, name: 'Volume', unit: '%', f: 100 }];
const EASES: [Ease, string][] = [['linear', 'Linear'], ['in', 'Ease in'], ['out', 'Ease out'], ['inOut', 'Ease in-out'], ['hold', 'Hold']];
// 'broll' needs a clip picked per shot, which the Shots panel does.
const VIDEO_LAYOUTS = LAYOUTS.filter((l) => l !== 'broll');
const KEY_EPS = 1e-3;

export default function Inspector({ tl, id, now, apply, refused }: Props) {
  const [ease, setEase] = useState<Ease>('linear');
  const sp = useMemo(() => spansOf(tl, timelineSegs(tl)), [tl]);
  const track = tl.tracks.find((t) => t.items.some((i) => i.id === id));
  const item = track?.items.find((i) => i.id === id);
  if (!track || !item || track.kind === 'caption') return null;
  const isMain = track === mainTrack(tl);
  const span = sp.get(id) ?? null;
  const det = !isMain && item.props.auto === true ? [id] : [];
  const run = (op: TlOp) => apply(op, det);

  const card = (body: React.ReactNode) => (
    <div className="card ins">
      <div className="card-h"><div className="card-t">Inspector · {KIND[track.kind]}</div>{track.locked && <span className="note">Track locked</span>}</div>
      {body}
    </div>
  );

  if (isMain) {
    const lay = typeof item.props.layout === 'string' ? item.props.layout : '';
    return card(<>
      <div className="tp-row">
        <span className="ins-l">Layout</span>
        <select className="sel sm" value={lay} disabled={track.locked} aria-label="Layout for this clip"
          onChange={(e) => run((x) => setProps(x, id, { layout: e.target.value || undefined }))}>
          <option value="">Auto</option>
          {VIDEO_LAYOUTS.map((l) => <option key={l} value={l}>{LAYOUT_NAMES[l]}</option>)}
        </select>
      </div>
      <div className="hint">{lay ? `${LAYOUT_NAMES[lay] ?? lay} is set on this clip: it overrides the Shots panel for every shot inside it.` : 'Auto: the Shots panel and the preset pick each shot\'s layout.'}</div>
    </>);
  }

  if (!span) return card(<div className="hint">Its speech was cut out, so this does not play. Delete removes it.</div>);
  const len = span.end - span.start;
  const inside = now >= span.start - 1e-6 && now <= span.end + 1e-6;
  const lt = Math.max(0, Math.min(len, Math.round((now - span.start) * 30) / 30)); // a frame, so setKey's 1e-3 match hits
  const pip = item.props.mode === 'pip';
  // the same defaults drawMedia / drawText use, so the first key stores what is drawn
  const dflt = (p: KeyProp) => (p === 'x' ? (pip ? 0.72 : 0.5) : p === 'y' ? (pip ? 0.28 : 0.5) : p === 'rotation' ? 0 : 1);
  const value = (p: KeyProp) => sampleKey(item.keys?.[p], lt, typeof item.props[p] === 'number' ? (item.props[p] as number) : dflt(p));
  const keyAt = (p: KeyProp) => item.keys?.[p]?.find((k) => Math.abs(k.t - lt) < KEY_EPS);
  const here = (Object.keys(item.keys ?? {}) as KeyProp[]).filter((p) => keyAt(p));
  const easeShown = here.length ? keyAt(here[0])!.ease : ease;
  const audio = track.kind === 'music' || track.kind === 'sfx' || track.kind === 'audio';
  const off = track.locked || !!refused;

  const commit = (p: KeyProp, f: number, raw: string) => {
    const v = +raw / f;
    if (raw.trim() === '' || !Number.isFinite(v) || Math.abs(v - value(p)) < 1e-9) return;
    // timelineBed reads volume only from keys, so volume is always keyed; other props stay static until they have keys
    if (p === 'volume' || item.keys?.[p]?.length) run((x) => setKey(x, id, p, lt, v, keyAt(p)?.ease ?? ease));
    else run((x) => setProps(x, id, { [p]: v }));
  };
  const toggleKey = (p: KeyProp) => {
    const k = keyAt(p);
    run((x) => (k ? removeKey(x, id, p, k.t) : setKey(x, id, p, lt, value(p), ease)));
  };
  const pickEase = (e: Ease) => {
    setEase(e);
    if (here.length) run((x) => here.reduce((t, p) => setKey(t, id, p, keyAt(p)!.t, keyAt(p)!.v, e), x));
  };
  // linkToSpeech hands back the same timeline when it refuses; turn that into a reason so the toast shows
  const link = () => run((x) => { const r = linkToSpeech(x, id, timelineSegs(x)); return r === x ? { ok: false, reason: "This can't be linked to speech here." } : r; });

  return card(<>
    {refused && <div className="hint" style={{ marginTop: 0, marginBottom: 8 }}>{refused}</div>}
    {track.kind === 'text' && (
      <div className="tp-row">
        <span className="ins-l">Text</span>
        <input className="tp-in" key={`${id}:${String(item.props.text ?? '')}`} defaultValue={typeof item.props.text === 'string' ? item.props.text : ''} disabled={off}
          placeholder="Words on screen" aria-label="Text"
          onBlur={(e) => { const v = e.target.value; if (v.trim() && v !== item.props.text) run((x) => setProps(x, id, { text: v })); }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </div>
    )}
    {(audio ? VOLUME : ROWS).map(({ p, name, unit, f }) => {
      const shown = +(value(p) * f).toFixed(1);
      const k = keyAt(p), keyed = !!item.keys?.[p]?.length;
      return (
        <div className="tp-row" key={p}>
          <span className="ins-l">{name}</span>
          <NumField key={`${id}:${p}`} value={shown} disabled={off} aria-label={name} onCommit={(raw) => commit(p, f, raw)} />
          <span className="ins-u">{unit}</span>
          <button className={'ins-key' + (k ? ' on' : keyed ? ' part' : '')} disabled={off || !inside} aria-pressed={!!k}
            title={!inside ? 'Move the playhead onto this item to keyframe it' : k ? 'Remove this keyframe' : 'Add a keyframe at the playhead'}
            onClick={() => toggleKey(p)}>{k ? '◆' : '◇'}</button>
        </div>
      );
    })}
    <div className="tp-row">
      <span className="ins-l">Ease</span>
      <select className="sel sm" value={easeShown} disabled={off} aria-label="Ease" onChange={(e) => pickEase(e.target.value as Ease)}>
        {EASES.map(([e, n]) => <option key={e} value={e}>{n}</option>)}
      </select>
    </div>
    <div className="hint">{here.length ? 'Ease of the keyframes at the playhead (into the next one).' : 'Ease for new keyframes. Drag a diamond on the timeline to move a keyframe.'}</div>
    <div className="tp-row" style={{ marginTop: 8 }}>
      {item.anchor ? <span className="note">Linked to speech: it follows your cuts.</span>
        : <button className="btn btn-g btn-sm" disabled={off} onClick={link} title="Pin it to the words playing under it, so cuts move it">Link to speech</button>}
    </div>
  </>);
}
