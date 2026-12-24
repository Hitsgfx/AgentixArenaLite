import { useEffect, useMemo, useState } from 'react';
import { CAPTION_STYLES, packById, type CaptionStyleId } from '../../lib/packs';
import { allTemplates, demoLayout, type Template } from '../../lib/templates';
import { THEME_FONTS, deleteTheme, fromStyleMd, loadThemes, readTheme, saveTheme, writeTheme, type ThemeFile } from '../../lib/theme';
import { download } from '../../lib/export';
import { useDemoLoop } from '../Library';

interface Props { onUseTemplate: (t: Template) => void; toast: (m: string) => void }
type Draft = ThemeFile & { id?: string };
const FONTS = Object.keys(THEME_FONTS).sort();
const fileName = (n: string) => (n.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'theme') + '.theme.json';

/** Library > My themes: looks made here, kept in this browser, shared as a file. */
export default function MyThemes({ onUseTemplate, toast }: Props) {
  const [mine, setMine] = useState<Template[]>([]);
  const [looks, setLooks] = useState<Template[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const reg = useDemoLoop();
  const reload = () => loadThemes().then(setMine).catch(() => toast('Could not read your themes.'));
  useEffect(() => { reload(); allTemplates().then((ts) => setLooks(ts.filter((t) => t.look && t.family !== 'mine'))).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fromLook = (t: Template, name = t.name + ' (mine)'): Draft => { const l = t.look!, p = packById(l.packId); return { agentixTheme: 1, name: name.slice(0, 40), look: { ...l, palette: l.palette ?? { bg: p.bg, ink: p.ink, accent: p.accent }, capStyle: l.capStyle ?? p.capStyle, fx: undefined, hook: undefined, motion: undefined } }; };
  const set = (f: (d: Draft) => Draft) => setDraft((d) => (d ? f(d) : d));
  const save = async () => {
    if (!draft) return;
    const t = readTheme(writeTheme(draft)); // the same check a file gets
    if (typeof t === 'string') { toast(t); return; }
    await saveTheme(t, draft.id); setDraft(null); await reload(); toast(`Saved "${t.name}" in this browser.`);
  };
  const open = async (f: File) => {
    if (f.size > 200_000) { toast('That file is too big to be a theme.'); return; }
    const text = await f.text();
    const t = /\.json$/i.test(f.name) ? readTheme(text) : fromStyleMd(text, f.name.replace(/\.(md|txt)$/i, '').replace(/^STYLE$/i, 'StyleRef theme').slice(0, 40), draft?.look.packId ?? 'career');
    if (!t || typeof t === 'string') { toast(t ?? 'No colours found in that file.'); return; }
    setDraft(t); toast('Opened. Check it, then press Save.');
  };
  // One look from each theme, so the first choices differ.
  const starters = useMemo(() => [...new Map(looks.map((t) => [t.group, t])).values()].slice(0, 8), [looks]);
  const preview = useMemo(() => draft && { packId: draft.look.packId, palette: draft.look.palette, fonts: draft.look.fonts, cap: draft.look.capStyle, motif: draft.look.motif, layout: demoLayout({ look: draft.look } as Template) }, [draft]);

  return (
    <div className="mythemes">
      <p className="note">Your own looks: colours, fonts and captions. They stay in this browser. Export one to share it as a file.</p>
      <div className="row" style={{ gap: 8, marginBottom: 16 }}>
        <select className="sel" style={{ width: 280 }} value="" aria-label="Start a theme from a template" onChange={(e) => { const t = looks.find((x) => x.id === e.target.value); if (t) setDraft(fromLook(t)); }}>
          <option value="">New theme from a template…</option>
          {looks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <label className="btn btn-g">Import<input type="file" accept=".json,.md,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void open(f); e.target.value = ''; }} /></label>
      </div>

      {draft && preview && (
        <div className="card theme-edit">
          <canvas ref={reg('draft', preview)} width={216} height={384} className="theme-prev" />
          <div className="theme-form">
            <label className="field">Name<input className="input" value={draft.name} maxLength={40} onChange={(e) => set((d) => ({ ...d, name: e.target.value }))} /></label>
            <div className="row" style={{ gap: 14 }}>
              {(['bg', 'ink', 'accent'] as const).map((k) => (
                <label key={k} className="field">{{ bg: 'Background', ink: 'Text', accent: 'Accent' }[k]}
                  <input type="color" value={draft.look.palette![k].toLowerCase()} onChange={(e) => set((d) => ({ ...d, look: { ...d.look, palette: { ...d.look.palette!, [k]: e.target.value.toUpperCase() } } }))} /></label>
              ))}
            </div>
            <div className="row" style={{ gap: 14 }}>
              {(['display', 'caption'] as const).map((k) => (
                <label key={k} className="field" style={{ flex: 1 }}>{k === 'display' ? 'Titles and graphics font' : 'Caption font'}
                  <select className="sel" value={draft.look.fonts?.[k] ?? ''} onChange={(e) => set((d) => ({ ...d, look: { ...d.look, fonts: { ...d.look.fonts, [k]: e.target.value || undefined } } }))}>
                    <option value="">The template's own</option>
                    {FONTS.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select></label>
              ))}
            </div>
            <label className="field">Caption style
              <select className="sel" value={draft.look.capStyle ?? 'box'} onChange={(e) => set((d) => ({ ...d, look: { ...d.look, capStyle: e.target.value as CaptionStyleId } }))}>
                {CAPTION_STYLES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select></label>
            <div className="row" style={{ gap: 8 }}><button className="btn btn-o" onClick={() => void save()}>Save</button><button className="btn btn-g" onClick={() => setDraft(null)}>Cancel</button></div>
          </div>
        </div>
      )}

      {!mine.length && !draft && (
        <section className="lib-start">
          <h2>Make your first theme</h2>
          <p className="note">Pick a look, change its colours and fonts, press Save.</p>
          <div className="theme-grid">
            {starters.map((t) => (
              <button key={t.id} type="button" className="card theme-card starter" onClick={() => setDraft(fromLook(t))}>
                <canvas ref={reg('start' + t.id, { packId: t.look!.packId, palette: t.look!.palette, fonts: t.look!.fonts, cap: t.look!.capStyle, motif: t.look!.motif, layout: demoLayout(t) })} width={162} height={288} className="theme-prev" />
                <span className="card-t">{t.name}</span><span className="btn btn-g btn-sm">Make it mine</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <div className="theme-grid">
        {mine.map((t) => (
          <div key={t.id} className="card theme-card">
            <canvas ref={reg('mine' + t.id, { packId: t.look!.packId, palette: t.look!.palette, fonts: t.look!.fonts, cap: t.look!.capStyle, motif: t.look!.motif, layout: demoLayout(t) })} width={162} height={288} className="theme-prev" />
            <div className="card-t">{t.name}</div>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className="btn btn-o btn-sm" onClick={() => onUseTemplate(t)}>Use</button>
              <button className="btn btn-g btn-sm" onClick={() => setDraft({ agentixTheme: 1, name: t.name, look: t.look!, id: t.id })}>Edit</button>
              <button className="btn btn-g btn-sm" onClick={() => download(writeTheme({ agentixTheme: 1, name: t.name, look: t.look! }), fileName(t.name), 'application/json')}>Export</button>
              <button className="btn btn-g btn-sm" onClick={async () => { if (!confirm(`Delete "${t.name}" from this browser? This can't be undone.`)) return; await deleteTheme(t.id); await reload(); toast(`Deleted "${t.name}".`); }}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
