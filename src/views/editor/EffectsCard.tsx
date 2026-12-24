import { FX, type FxId, type FxText } from '../../lib/fx';
import type { Project } from '../../lib/db';

const KINDS = ['Page', 'Footage', 'Moments', 'Tags'] as const;
const KIND_NAMES: Record<(typeof KINDS)[number], string> = { Page: 'On design pages', Footage: 'Over the speaker', Moments: 'While you speak', Tags: 'Tags' };

/** Style → Effects: switches for every style effect, and the words on the two tags. */
export default function EffectsCard({ fx, text, palette, upd }: { fx: FxId[]; text: FxText; palette: boolean; upd: (p: Partial<Project>) => void }) {
  const flip = (id: FxId) => upd({ fx: fx.includes(id) ? fx.filter((x) => x !== id) : [...fx, id] });
  return (
    <details className="sgroup" open={fx.length > 0}>
      <summary>Effects{fx.length > 0 && ` · ${fx.length} on`}</summary>
      <div className="card">
        {KINDS.map((k) => (
          <div key={k}>
            <div className="lk-l">{KIND_NAMES[k]}</div>
            <div className="seg small wrap">
              {FX.filter((f) => f.kind === k).map((f) => <button key={f.id} type="button" className={fx.includes(f.id) ? 'on' : ''} aria-pressed={fx.includes(f.id)} title={f.note} onClick={() => flip(f.id)}>{f.name}</button>)}
            </div>
          </div>
        ))}
        {fx.includes('name') && <label className="field" style={{ marginTop: 10 }}>Name tag<input className="input" value={text.name ?? ''} placeholder="Your name / your role" maxLength={60} onChange={(e) => upd({ fxText: { ...text, name: e.target.value } })} /></label>}
        {fx.includes('cta') && <label className="field" style={{ marginTop: 10 }}>End button<input className="input" value={text.cta ?? ''} placeholder="Type the button words to show it" maxLength={40} onChange={(e) => upd({ fxText: { ...text, cta: e.target.value } })} /></label>}
        <div className="hint">Page effects show on poster scenes, cards and phone frames.</div>
        {palette && <button type="button" className="btn btn-g btn-sm" style={{ marginTop: 8 }} onClick={() => upd({ palette: undefined })} title="This template brings its own colours">Use the preset's colours</button>}
      </div>
    </details>
  );
}
