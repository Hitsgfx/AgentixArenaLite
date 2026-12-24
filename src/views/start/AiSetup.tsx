import type { Face } from '../../lib/rules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ASPECTS, NO_WIDE, canMake, type Aspect } from '../../lib/packs';
import { aiSegs, type AiChoices } from '../../lib/aiedit';
import type { Word } from '../../lib/style';
import { MorphGroup } from '../../components/Morph';
import CheckWords from '../../components/CheckWords';
import { CLAUDE_SENDS, claudeState, type ClaudeState } from '../../lib/claudeedit';

type Flag = 'cuts' | 'broll' | 'cleanup' | 'effects' | 'subtitles';
const CHIPS: { id: Flag; name: string; note: string }[] = [
  { id: 'cuts', name: 'Cuts', note: 'Pauses and retakes' },
  { id: 'broll', name: 'B-roll', note: 'From your Drive library' },
  { id: 'cleanup', name: 'Audio cleanup', note: 'Noise gate on the voice' },
  { id: 'effects', name: 'Effects', note: 'Zooms and sound effects' },
  { id: 'subtitles', name: 'Subtitles', note: 'Word-synced captions' },
];
const SHAPES: Aspect[] = ['16:9', '9:16', '1:1', '4:5'];
const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

interface Props {
  name: string; meta: string; thumb: string;
  srcW: number; srcH: number; srcDur: number; words: Word[]; quiet?: [number, number][];
  initial: AiChoices;
  /** The face findFace found: "Center" goes back to it. */
  found: Face;
  /** Claude edit at work: what it is doing. */
  step?: string; onStop?: () => void;
  /** Opened from the editor's "Re-run AI edit". */
  rerun?: boolean;
  /** The user corrected a misheard word. */
  onWords: (words: Word[]) => void;
  onBack: () => void;
  onRun: (c: AiChoices) => Promise<void> | void;
}

/** AI edit setup: between transcription and the editor. Nothing is saved until "Edit with AI". */
export default function AiSetup({ name, meta, thumb, srcW, srcH, srcDur, words, quiet, initial, found, rerun, step, onStop, onWords, onBack, onRun }: Props) {
  const [claude, setClaude] = useState<ClaudeState | null>(null);
  useEffect(() => { void claudeState().then(setClaude); }, []);
  const [c, setC] = useState<AiChoices>(() => (canMake(initial.aspect, srcW, srcH) ? initial : { ...initial, aspect: '9:16' }));
  const drag = useRef(false);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<AiChoices>) => setC((x) => ({ ...x, ...p }));
  const len = useMemo(() => aiSegs({ words, srcDur, quiet }, c.cuts).at(-1)?.outE ?? srcDur, [words, srcDur, quiet, c.cuts]);
  // The output window over the source, as the renderer's cover crop places it (face at 50 % across, 42 % down).
  const out = ASPECTS[c.aspect];
  const cw = Math.min(1, (out.w / out.h) / (srcW / srcH)), ch = Math.min(1, (srcW / srcH) / (out.w / out.h));
  const crop = { l: clamp01(Math.min(1 - cw, c.face.x - cw / 2)), t: clamp01(Math.min(1 - ch, c.face.y - 0.42 * ch)) };
  const moveTo = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    set({ face: { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) } });
  };

  return (
    <div className="page">
      <div className="ai">
        <div className="card ai-ready">
          {thumb ? <img className="work-thumb" src={thumb} alt="" /> : <div className="work-thumb" />}
          <div className="ai-ready-t">
            <div className="card-n">{rerun ? 'Re-run AI edit' : 'Ready to edit'}</div>
            <div className="work-name">{name}</div>
            <div className="work-meta">{meta}</div>
          </div>
          <button className="btn btn-g btn-sm" onClick={onBack}>{rerun ? 'Back to editor' : 'Change'}</button>
        </div>

        <div className="ai-grid">
          <div className="card">
            <div className="card-h"><div className="card-t">Reframe</div><button className="btn btn-g btn-sm" onClick={() => set({ face: found })}>Center</button></div>
            <div className="frame-pick ai-frame" onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); moveTo(e); }}
              onPointerMove={(e) => { if (drag.current) moveTo(e); }} onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; }}>
              {thumb && <img src={thumb} alt="Source frame" draggable={false} />}
              <div className="ai-crop" style={{ left: `${crop.l * 100}%`, top: `${crop.t * 100}%`, width: `${cw * 100}%`, height: `${ch * 100}%` }} />
              <div className="frame-dot" style={{ left: `${c.face.x * 100}%`, top: `${c.face.y * 100}%` }} />
            </div>
            <div className="hint">The face is centred for you. Drag to fine-tune what stays in the frame.</div>
          </div>

          <div className="ai-side">
            <CheckWords words={words} onWords={onWords} />
            <div className="card">
              <div className="card-h"><div className="card-t">Output</div></div>
              <MorphGroup className="seg" value={c.aspect} onChange={(a) => set({ aspect: a as Aspect })} options={SHAPES.map((a) => ({ id: a, label: a, disabled: !canMake(a, srcW, srcH), ...(!canMake(a, srcW, srcH) && { title: NO_WIDE }) }))} />
              {!canMake('16:9', srcW, srcH) && <div className="note">{NO_WIDE}</div>}
            </div>
            <div className="card">
              <div className="card-h"><div className="card-t">Who edits</div></div>
              <MorphGroup className="seg" value={c.director ?? 'claude'} onChange={(d) => set({ director: d as AiChoices['director'] })} options={[{ id: 'smart', label: 'Smart AI edit' }, { id: 'claude', label: 'Claude' }]} />
              <div className="hint">{c.director === 'smart' ? 'Reads your script and draws motion graphics for it. B-roll where one of your clips fits the line.' : claude?.ready ? `Claude reads your script and plans every scene for this template, then the app checks it. ${CLAUDE_SENDS}` : `${claude ? claude.why + ' ' : ''}Starts with the template\'s automatic shots. In the editor, open Style → Who edits to save the script for Claude and load its plan.`}</div>
            </div>
            <div className="card">
              <div className="card-h"><div className="card-t">What the AI does</div></div>
              <div className="chips">
                {CHIPS.map((x) => (
                  <button key={x.id} className={'chip' + (c[x.id] ? ' on' : '')} aria-pressed={c[x.id]} title={x.note} onClick={() => set({ [x.id]: !c[x.id] })}>{x.name}</button>
                ))}
              </div>
              <div className="hint">Audio cleanup applies on export.</div>
            </div>
            <div className="card">
              <div className="card-h">
                <div className="card-t">Creative subtitles</div>
                <button className={'toggle' + (c.creative ? ' on' : '')} aria-pressed={c.creative} aria-label="Creative subtitles on/off" onClick={() => set({ creative: !c.creative })} />
              </div>
              <div className="hint">Key phrases as styled titles around the frame, clear of the face.</div>
            </div>
          </div>
        </div>

        <div className="ai-foot">
          {/* shortcut: render time is estimated at 1.5× the edit length; upgrade from measured export times when the render list keeps them. */}
          <span>{fmt(len)} · {c.aspect} · about {Math.max(1, Math.ceil((len * 1.5) / 60))} min to export</span>
          {step && <><span role="status">{step}…</span><button className="btn btn-g btn-lg" onClick={onStop}>Stop</button></>}
          <button className="btn btn-o btn-lg" disabled={busy} onClick={() => { setBusy(true); Promise.resolve(onRun(c)).finally(() => setBusy(false)); }}>{busy ? 'Editing…' : 'Edit with AI'}</button>
        </div>
      </div>
    </div>
  );
}
