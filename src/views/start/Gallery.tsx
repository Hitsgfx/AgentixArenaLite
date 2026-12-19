import { useEffect, useState } from 'react';
import { allTemplates, groupTemplates, demoLayout, type Template } from '../../lib/templates';
import { getDefault, removeMine, setDefault, VERDICTS, type Verdict } from '../../lib/taste';
import { ASPECTS, type Aspect } from '../../lib/packs';
import { MorphGroup } from '../../components/Morph';
import Rate, { useRatings } from '../../components/Rate';
import { useDemoLoop } from '../Library';

const SOURCES: { id: Template['family'] | 'any'; name: string }[] = [
  { id: 'any', name: 'All sources' }, { id: 'pinterest', name: 'Pinterest' }, { id: 'arena', name: 'Old Arena' }, { id: 'clone', name: 'Clone Studio layouts' }, { id: 'reboot', name: 'Presets' }, { id: 'mine', name: 'My templates' },
];
type Show = 'all' | 'works' | Verdict | 'off';
interface Props {
  aspect: Aspect | 'all'; picked: Template | null; onPick: (t: Template | null) => void; toast: (m: string) => void;
  /** The Library page: filters, dropped looks included, own templates can be deleted. Elsewhere dropped looks are hidden. */
  library?: boolean;
}

/** The template gallery: groups fold away; a card shows its name, shapes, a still (or our own rendered demo), its motion preview on hover and Keep / Maybe / Drop. */
export default function Gallery({ aspect, picked, onPick, toast, library }: Props) {
  const [all, setAll] = useState<Template[] | null>(null);
  const [hover, setHover] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [src, setSrc] = useState<string>('any');
  const [def, setDef] = useState(getDefault);
  const rated = useRatings();
  const reg = useDemoLoop();
  useEffect(() => { allTemplates().then(setAll).catch(() => setAll([])); }, []);
  if (!all) return <p className="note">Loading templates…</p>;
  const fits = (t: Template, s: Show) => (s === 'all' ? library || rated[t.id] !== 'drop' || picked?.id === t.id : s === 'works' ? !!t.look : s === 'off' ? !t.look : rated[t.id] === s);
  const from = all.filter((t) => src === 'any' || t.family === src);
  const groups = groupTemplates(from.filter((t) => fits(t, show)), aspect);
  const filters: { id: Show; name: string }[] = [{ id: 'all', name: 'All' }, { id: 'works', name: 'Ready to use' }, ...VERDICTS, { id: 'off', name: 'Not available yet' }];
  const makeDefault = (t: Template | null) => {
    try { setDefault(t?.id ?? null); } catch { toast("Couldn't save that in this browser."); return; }
    setDef(t?.id ?? null);
    toast(t ? `New videos now start with "${t.name}".` : 'No default: Auto picks a look from each script.');
  };
  const del = async (t: Template) => {
    if (!window.confirm(`Delete your template "${t.name}"? Videos made with it keep their look.`)) return;
    try { await removeMine(t.id); setAll((l) => l && l.filter((x) => x.id !== t.id)); } catch { toast("Couldn't delete it in this browser. Try again."); }
  };

  return (
    <div className="tgal">
      <MorphGroup className="cats" role="tablist" aria-label="Where templates come from" value={src} onChange={setSrc}
        options={SOURCES.filter((x) => x.id === 'any' || x.id === src || all.some((t) => t.family === x.id)).map((x) => ({ id: x.id, label: <>{x.name} <span>{x.id === 'any' ? all.length : all.filter((t) => t.family === x.id).length}</span></> }))} />
      {library && <MorphGroup className="cats" style={{ marginTop: 8 }} role="tablist" aria-label="Show templates" value={show} onChange={(v) => setShow(v as Show)}
        options={filters.map((f) => ({ id: f.id, label: <>{f.name} <span>{from.filter((t) => fits(t, f.id)).length}</span></> }))} />}
      {!groups.length && <p className="note">{show === 'all' ? 'No templates in this shape yet.' : 'Nothing here yet. Press Keep, Maybe or Drop on a template to sort it.'}</p>}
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
                <div key={t.id} className={'tcard' + (picked?.id === t.id ? ' on' : '') + (off || rated[t.id] === 'drop' ? ' off' : '')}>
                  <button type="button" className="tpick" disabled={off} title={library && !off ? 'Use in a new video' : undefined}
                    aria-pressed={library ? undefined : picked?.id === t.id} onClick={() => onPick(picked?.id === t.id ? null : t)}
                    onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover((x) => (x === t.id ? '' : x))}>
                    <div className="tprev" style={{ aspectRatio: `${w} / ${h}` }}>
                      {prev ? <img src={prev.still} alt="" loading="lazy" />
                        : t.look ? <canvas key={shape} ref={reg('t-' + t.id + shape, { packId: t.look.packId, cap: t.look.capStyle, layout: demoLayout(t), palette: t.look.palette, fx: t.look.fx, motif: t.look.motif })} width={Math.round(240 * w / Math.max(w, h))} height={Math.round(240 * h / Math.max(w, h))} />
                        : null}
                      {prev?.motion && hover === t.id && <video src={prev.motion} muted loop playsInline autoPlay preload="none" />}
                      <span className="pbadge">{t.aspects.join(' · ')}</span>
                    </div>
                    <div className="tname">{t.name}</div>
                  </button>
                  {off && <div className="tnote"><b>Not available yet</b></div>}
                  {t.note && <div className="tnote" title={t.note}>{t.note}</div>}
                  {!off && <Rate id={t.id} name={t.name} onError={toast} />}
                  {library && !off && <button type="button" className={'btn btn-sm tdel ' + (def === t.id ? 'btn-o' : 'btn-g')} aria-pressed={def === t.id} onClick={() => makeDefault(def === t.id ? null : t)}>{def === t.id ? 'Default look' : 'Make default'}</button>}
                  {library && t.family === 'mine' && <button type="button" className="btn btn-g btn-sm tdel" onClick={() => void del(t)}>Delete</button>}
                </div>
              );
            })}
          </div>
        </details>
      ))}
    </div>
  );
}
