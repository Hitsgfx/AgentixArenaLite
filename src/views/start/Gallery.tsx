import { useEffect, useRef, useState } from 'react';
import { allTemplates, categoryOf, groupTemplates, demoLayout, CATEGORIES, type Template, type TemplateGroup } from '../../lib/templates';
import { getDefault, removeMine, setDefault, VERDICTS, type Verdict } from '../../lib/taste';
import { ASPECTS, type Aspect } from '../../lib/packs';
import { MorphGroup } from '../../components/Morph';
import Rate, { useRatings } from '../../components/Rate';
import { useDemoLoop } from '../Library';

type Show = 'all' | 'works' | Verdict | 'off';
interface Props {
  aspect: Aspect | 'all'; picked: Template | null; onPick: (t: Template | null) => void; toast: (m: string) => void;
  /** The Library page: filters, dropped looks included, own templates can be deleted. Elsewhere dropped looks are hidden. */
  library?: boolean;
}

/** The template gallery: a category lists its themes, a theme opens in its own section. A card shows its name, shapes, a still (or our own rendered demo), its motion preview on hover and Keep / Maybe / Drop. */
export default function Gallery({ aspect, picked, onPick, toast, library }: Props) {
  const [all, setAll] = useState<Template[] | null>(null);
  const [hover, setHover] = useState('');
  const [show, setShow] = useState<Show>('all');
  const [cat, setCat] = useState('All');
  const [open, setOpen] = useState<string | null>(null); // the theme being looked at
  const top = useRef<HTMLDivElement>(null);
  const [def, setDef] = useState(getDefault);
  const rated = useRatings();
  const reg = useDemoLoop();
  useEffect(() => { allTemplates().then(setAll).catch(() => setAll([])); }, []);
  if (!all) return <p className="note">Loading templates…</p>;
  const fits = (t: Template, s: Show) => (s === 'all' ? library || rated[t.id] !== 'drop' || picked?.id === t.id : s === 'works' ? !!t.look : s === 'off' ? !t.look : rated[t.id] === s);
  const from = all.filter((t) => cat === 'All' || categoryOf(t) === cat);
  const groups = groupTemplates(from.filter((t) => fits(t, show)), aspect);
  /** Neighbours get different speakers, in a theme and between themes; a look keeps its own in both places. */
  const whoOf = (g: TemplateGroup, i: number) => groups.indexOf(g) * 3 + i;
  const theme = groups.find((g) => g.key === open);
  const show1 = (key: string | null) => { setOpen(key); top.current?.scrollIntoView({ block: 'start' }); };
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

  const shapeOf = (t: Template): Aspect => (aspect !== 'all' && t.aspects.includes(aspect) ? aspect : t.aspects[0]);
  const prevOf = (t: Template) => t.previews[shapeOf(t)] ?? Object.values(t.previews)[0];
  /** Its still, or our own rendered demo. */
  const art = (t: Template, k: string, who: number) => {
    const shape = shapeOf(t), prev = prevOf(t), { w, h } = ASPECTS[shape], px = 240 / Math.max(w, h);
    if (prev) return <img src={prev.still} alt="" loading="lazy" />;
    return t.look && <canvas key={shape} ref={reg(k + t.id + shape, { packId: t.look.packId, cap: t.look.capStyle, layout: demoLayout(t), palette: t.look.palette, fx: t.look.fx, motif: t.look.motif, who })} width={Math.round(w * px)} height={Math.round(h * px)} />;
  };
  const card = (t: Template, who: number) => {
    const prev = prevOf(t);
    const { w, h } = ASPECTS[shapeOf(t)];
    const off = !t.look;
    return (
      <div key={t.id} className={'tcard' + (picked?.id === t.id ? ' on' : '') + (off || rated[t.id] === 'drop' ? ' off' : '')}>
        <button type="button" className="tpick" disabled={off} title={library && !off ? 'Use in a new video' : undefined}
          aria-pressed={library ? undefined : picked?.id === t.id} onClick={() => onPick(picked?.id === t.id ? null : t)}
          onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover((x) => (x === t.id ? '' : x))}>
          <div className="tprev" style={{ aspectRatio: `${w} / ${h}` }}>
            {art(t, 't-', who)}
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
  };
  return (
    <div className="tgal" ref={top}>
      <MorphGroup className="cats" role="tablist" aria-label="Template categories" value={cat} onChange={(v) => { setCat(v); setOpen(null); }}
        options={['All', ...CATEGORIES.map((c) => c.name)].filter((n) => n === 'All' || n === cat || all.some((t) => categoryOf(t) === n)).map((n) => ({ id: n, label: <>{n} <span>{n === 'All' ? all.length : all.filter((t) => categoryOf(t) === n).length}</span></> }))} />
      {library && <MorphGroup className="cats" style={{ marginTop: 8 }} role="tablist" aria-label="Show templates" value={show} onChange={(v) => setShow(v as Show)}
        options={filters.map((f) => ({ id: f.id, label: <>{f.name} <span>{from.filter((t) => fits(t, f.id)).length}</span></> }))} />}
      {!groups.length && <p className="note">{show === 'all' ? 'No templates in this shape yet.' : 'Nothing here yet. Press Keep, Maybe or Drop on a template to sort it.'}</p>}
      {theme ? (
        <section>
          <div className="lgroup"><button type="button" className="btn btn-g btn-sm" onClick={() => show1(null)}>← All themes</button><h2>{theme.group}</h2><span>{theme.category} · {theme.items.length}</span></div>
          <div className="tgrid">{theme.items.map((t, i) => card(t, whoOf(theme, i)))}</div>
        </section>
      ) : CATEGORIES.map((c) => ({ name: c.name, list: groups.filter((g) => g.category === c.name) })).filter((c) => c.list.length > 0).map((c) => (
        <section key={c.name}>
          <div className="lgroup"><h2>{c.name}</h2><span>{c.list.length} {c.list.length === 1 ? 'theme' : 'themes'}</span></div>
          <div className="thgrid">
            {c.list.map((g) => (
              <button key={g.key} type="button" className="theme" onClick={() => show1(g.key)}>
                <div className="theme-p">{g.items.slice(0, 3).map((t, i) => <div key={t.id} className="tprev">{art(t, 'g-', whoOf(g, i))}</div>)}</div>
                <b>{g.group}</b><span>{g.items.length} {g.items.length === 1 ? 'look' : 'looks'}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
