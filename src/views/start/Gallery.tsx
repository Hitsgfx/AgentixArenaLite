import { useEffect, useRef, useState, type ReactNode } from 'react';
import { allTemplates, categoryOf, groupTemplates, demoLayout, CATEGORIES, type Template, type TemplateGroup } from '../../lib/templates';
import { getDefault, setDefault } from '../../lib/taste';
import { ASPECTS, type Aspect } from '../../lib/packs';
import { MorphGroup } from '../../components/Morph';
import { useDemoLoop } from '../Library';

/** Editor's Choice rows, in the order people look for them; any other theme follows. */
const FIRST = ['Talking head', 'Cards & before/after', 'Real estate'];
const rank = (g: TemplateGroup) => { const i = FIRST.indexOf(g.group); return i < 0 ? FIRST.length : i; };

/** One theme as a row of cards that slides sideways. */
function SlideRow({ id, title, count, onAll, children }: { id: string; title: string; count: number; onAll: () => void; children: ReactNode }) {
  const row = useRef<HTMLDivElement>(null);
  const [end, setEnd] = useState<[boolean, boolean]>([true, false]);
  const look = () => { const e = row.current; if (e) setEnd([e.scrollLeft < 4, e.scrollLeft + e.clientWidth > e.scrollWidth - 4]); };
  useEffect(() => { look(); const ro = new ResizeObserver(look); ro.observe(row.current!); return () => ro.disconnect(); }, []);
  const slide = (d: number) => row.current?.scrollBy({ left: d * row.current.clientWidth * 0.85, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return (
    <section className="srow" id={id}>
      <div className="lgroup"><h2>{title}</h2><button type="button" className="srow-all" onClick={onAll}>See all {count}</button>
        <div className="srow-nav"><button type="button" aria-label={`Back in ${title}`} disabled={end[0]} onClick={() => slide(-1)}>←</button><button type="button" aria-label={`More in ${title}`} disabled={end[1]} onClick={() => slide(1)}>→</button></div></div>
      <div className="srow-t" ref={row} onScroll={look}>{children}</div>
    </section>
  );
}

interface Props {
  aspect: Aspect | 'all'; picked: Template | null; onPick: (t: Template | null) => void; toast: (m: string) => void;
  /** The Library page: filters and Make default. */
  library?: boolean;
}

/** The template gallery: a category lists its themes, a theme opens in its own section. A card shows its name, shapes, a still (or our own rendered demo) and its motion preview on hover. */
export default function Gallery({ aspect, picked, onPick, toast, library }: Props) {
  const [all, setAll] = useState<Template[] | null>(null);
  const [hover, setHover] = useState('');
  const [cat, setCat] = useState('All');
  const [open, setOpen] = useState<string | null>(null); // the theme being looked at
  const top = useRef<HTMLDivElement>(null);
  const [def, setDef] = useState(getDefault);
  const reg = useDemoLoop();
  useEffect(() => { allTemplates().then(setAll).catch(() => setAll([])); }, []);
  if (!all) return <p className="note">Loading templates…</p>;
  const from = all.filter((t) => cat === 'All' || categoryOf(t) === cat);
  const groups = groupTemplates(from, aspect);
  /** Neighbours get different speakers, in a theme and between themes; a look keeps its own in both places. */
  const whoOf = (g: TemplateGroup, i: number) => groups.indexOf(g) * 3 + i;
  const theme = groups.find((g) => g.key === open);
  const show1 = (key: string | null) => { setOpen(key); top.current?.scrollIntoView({ block: 'start' }); };
  const makeDefault = (t: Template | null) => {
    try { setDefault(t?.id ?? null); } catch { toast("Couldn't save that in this browser."); return; }
    setDef(t?.id ?? null);
    toast(t ? `New videos now start with "${t.name}".` : 'No default: Auto picks a look from each script.');
  };

  const shapeOf = (t: Template): Aspect => (aspect !== 'all' && t.aspects.includes(aspect) ? aspect : t.aspects[0]);
  const prevOf = (t: Template) => t.previews[shapeOf(t)] ?? Object.values(t.previews)[0];
  /** Its still, or our own rendered demo. */
  const art = (t: Template, k: string, who: number) => {
    const shape = shapeOf(t), prev = prevOf(t), { w, h } = ASPECTS[shape], px = 240 / Math.max(w, h);
    if (prev) return <img src={prev.still} alt="" loading="lazy" />;
    return t.look && <canvas key={shape} ref={reg(k + t.id + shape, { packId: t.look.packId, cap: t.look.capStyle, layout: demoLayout(t), palette: t.look.palette, fonts: t.look.fonts, fx: t.look.fx, motif: t.look.motif, who })} width={Math.round(w * px)} height={Math.round(h * px)} />;
  };
  const card = (t: Template, who: number) => {
    const prev = prevOf(t);
    const { w, h } = ASPECTS[shapeOf(t)];
    const off = !t.look;
    return (
      <div key={t.id} className={'tcard' + (picked?.id === t.id ? ' on' : '') + (off ? ' off' : '')}>
        <button type="button" className="tpick" disabled={off} title={library && !off ? 'Use in a new video' : undefined}
          aria-pressed={library ? undefined : picked?.id === t.id} onClick={() => onPick(picked?.id === t.id ? null : t)}
          onMouseEnter={() => setHover(t.id)} onMouseLeave={() => setHover((x) => (x === t.id ? '' : x))}>
          <div className={'tprev' + (w > h ? ' wide' : '')} style={{ aspectRatio: w > h ? '9 / 16' : `${w} / ${h}` }}>
            {art(t, 't-', who)}
            {prev?.motion && hover === t.id && <video src={prev.motion} muted loop playsInline autoPlay preload="none" />}
            <span className="pbadge">{t.aspects.join(' · ')}</span>
          </div>
          <div className="tname">{t.name}</div>
        </button>
        {off && <div className="tnote"><b>Not available yet</b></div>}
        {t.note && <div className="tnote" title={t.note}>{t.note}</div>}
        {library && !off && <button type="button" className={'btn btn-sm tdel ' + (def === t.id ? 'btn-o' : 'btn-g')} aria-pressed={def === t.id} onClick={() => makeDefault(def === t.id ? null : t)}>{def === t.id ? 'Default look' : 'Make default'}</button>}
      </div>
    );
  };
  const names = ['All', ...CATEGORIES.map((c) => c.name)].filter((n) => n === 'All' || n === cat || all.some((t) => categoryOf(t) === n));
  const rowId = (g: TemplateGroup) => 'row-' + g.key.replace(/[^a-z0-9]+/gi, '-');
  if (library) {
    const cats = CATEGORIES.map((c) => ({ name: c.name, list: groups.filter((g) => g.category === c.name).sort((a, b) => rank(a) - rank(b)) })).filter((c) => c.list.length > 0);
    return (
      <div className="tgal libside" ref={top}>
        <nav className="libnav" aria-label="Template categories">
          {names.map((n) => (
            <div key={n}>
              <button type="button" className={cat === n ? 'on' : ''} aria-current={cat === n ? 'true' : undefined} onClick={() => { setCat(n); setOpen(null); }}>{n}<span className="num">{n === 'All' ? all.length : all.filter((t) => categoryOf(t) === n).length}</span></button>
              {n !== 'All' && cat === n && <div className="libsub">{cats[0]?.list.map((g) => <button key={g.key} type="button" onClick={() => { setOpen(null); requestAnimationFrame(() => document.getElementById(rowId(g))?.scrollIntoView({ block: 'start', behavior: 'smooth' })); }}>{g.group}</button>)}</div>}
            </div>
          ))}
        </nav>
        <div className="libmain">
          {theme ? (
            <section>
              <div className="lgroup"><button type="button" className="btn btn-g btn-sm" onClick={() => show1(null)}>← Back</button><h2>{theme.group}</h2><span>{theme.category} · {theme.items.length}</span></div>
              <div className="tgrid">{theme.items.map((t, i) => card(t, whoOf(theme, i)))}</div>
            </section>
          ) : cats.map((c) => (
            <div key={c.name} className="libcat">
              {cat === 'All' && <h2 className="libcat-h">{c.name}</h2>}
              {c.list.map((g) => <SlideRow key={g.key} id={rowId(g)} title={g.group} count={g.items.length} onAll={() => show1(g.key)}>{g.items.slice(0, 12).map((t, i) => card(t, whoOf(g, i)))}</SlideRow>)}
            </div>
          ))}
          {!groups.length && <p className="note">Nothing here.</p>}
        </div>
      </div>
    );
  }
  return (
    <div className="tgal" ref={top}>
      {(() => {
        return names.length > 2 && <MorphGroup className="cats" role="tablist" aria-label="Template categories" value={cat} onChange={(v) => { setCat(v); setOpen(null); }}
          options={names.map((n) => ({ id: n, label: <>{n} <span>{n === 'All' ? all.length : all.filter((t) => categoryOf(t) === n).length}</span></> }))} />;
      })()}
      {!groups.length && <p className="note">No templates in this shape yet.</p>}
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
