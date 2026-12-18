import { useEffect, useState } from 'react';
import { allTemplates, groupTemplates, demoLayout, type Template } from '../../lib/templates';
import { ASPECTS, type Aspect } from '../../lib/packs';
import { useDemoLoop } from '../Library';

/** The template gallery: groups fold away; a card shows its name, shapes, a still (or our own rendered demo) and its motion preview on hover. */
export default function Gallery({ aspect, picked, onPick }: { aspect: Aspect | 'all'; picked: Template | null; onPick: (t: Template | null) => void }) {
  const [all, setAll] = useState<Template[] | null>(null);
  const [hover, setHover] = useState('');
  const reg = useDemoLoop();
  useEffect(() => { allTemplates().then(setAll).catch(() => setAll([])); }, []);
  if (!all) return <p className="note">Loading templates…</p>;
  const groups = groupTemplates(all, aspect);
  if (!groups.length) return <p className="note">No templates in this shape yet.</p>;

  return (
    <div className="tgal">
      {groups.map((g) => (
        <details key={g.group} open>
          <summary className="lgroup"><h2>{g.group}</h2><span>{g.items.length}</span></summary>
          <div className="tgrid">
            {g.items.map((t) => {
              const shape: Aspect = aspect !== 'all' && t.aspects.includes(aspect) ? aspect : t.aspects[0];
              const prev = t.previews[shape] ?? Object.values(t.previews)[0];
              const { w, h } = ASPECTS[shape];
              const off = !t.look;
              return (
                <button key={t.id} type="button" className={'tcard' + (picked?.id === t.id ? ' on' : '') + (off ? ' off' : '')} disabled={off}
                  aria-pressed={picked?.id === t.id} onClick={() => onPick(picked?.id === t.id ? null : t)}
                  onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover((x) => (x === t.id ? '' : x))}>
                  <div className="tprev" style={{ aspectRatio: `${w} / ${h}` }}>
                    {prev ? <img src={prev.still} alt="" loading="lazy" />
                      : t.look ? <canvas key={shape} ref={reg('t-' + t.id + shape, { packId: t.look.packId, cap: t.look.capStyle, layout: demoLayout(t) })} width={Math.round(240 * w / Math.max(w, h))} height={Math.round(240 * h / Math.max(w, h))} />
                      : null}
                    {prev?.motion && hover === t.id && <video src={prev.motion} muted loop playsInline autoPlay preload="none" />}
                    <span className="pbadge">{t.aspects.join(' · ')}</span>
                  </div>
                  <div className="tname">{t.name}</div>
                  {off && <div className="tnote"><b>Not available yet</b></div>}
                  {t.note && <div className="tnote" title={t.note}>{t.note}</div>}
                </button>
              );
            })}
          </div>
        </details>
      ))}
    </div>
  );
}
