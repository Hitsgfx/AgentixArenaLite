import { useEffect, useMemo, useState } from 'react';
import { filterRows, type LibRow } from '../../lib/libindex';
import { loadIndex, cachedIndex, type DriveState } from '../../lib/drive';
import { parseClipName, type NameFields } from '../../lib/brollname';
import type { LibRowLike } from '../../lib/libuse';
import DriveTab, { Cell } from '../library/DriveTab';
import AssetDetail from '../library/AssetDetail';
import { useGrid, ROW_H, GAP } from '../library/useGrid';
import Icon from '../../components/Icon';

export type FieldRow = LibRow & { fields: NameFields };
type Chip = 'industry' | 'sub' | 'shot' | 'orientation';
const CHIPS: { k: Chip; name: string }[] = [{ k: 'industry', name: 'Industry' }, { k: 'sub', name: 'Sub' }, { k: 'shot', name: 'Shot' }, { k: 'orientation', name: 'Orientation' }];
const val = (r: FieldRow, k: Chip) => (k === 'orientation' ? r.orientation : r.fields[k]);
const top = (vals: string[]) => {
  const c = new Map<string, number>();
  for (const v of vals) if (v) c.set(v, (c.get(v) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([v]) => v);
};

interface Props { stage: string; exporting: boolean; onAuto: (rows: FieldRow[]) => void; onUseAsset: (row: LibRowLike, blob: Blob) => void }

/** Drive B-roll inside the editor: Add automatically (on-device match), and a browser with Step 2's hover previews and Use. */
export default function BrollBrowser({ stage, exporting, onAuto, onUseAsset }: Props) {
  const [idx, setIdx] = useState<{ state: DriveState; rows: LibRow[]; loading: boolean }>({ state: 'disconnected', rows: [], loading: true });
  useEffect(() => { let dead = false; cachedIndex().then((c) => { if (c && !dead) setIdx((x) => (x.loading ? { state: 'ok', rows: c, loading: true } : x)); }); loadIndex().then((r) => { if (!dead) setIdx({ ...r, loading: false }); }).catch(() => { if (!dead) setIdx({ state: 'error', rows: [], loading: false }); }); return () => { dead = true; }; }, []);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [pick, setPick] = useState<Partial<Record<Chip, string>>>({});
  const [sel, setSel] = useState<LibRow | null>(null);
  const rows = useMemo<FieldRow[]>(() => idx.rows.filter((r) => r.tab === 'broll').map((r) => ({ ...r, fields: parseClipName(r.name, r.folder_path) })), [idx.rows]);
  const chips = useMemo(() => Object.fromEntries(CHIPS.map(({ k }) => [k, top(rows.map((r) => val(r, k)))])) as Record<Chip, string[]>, [rows]);
  const list = useMemo(() => {
    const hit = new Set(filterRows(rows, { tab: 'broll', text }).map((r) => r.id));
    return rows.filter((r) => hit.has(r.id) && CHIPS.every(({ k }) => !pick[k] || val(r, k) === pick[k]));
  }, [rows, text, pick]);
  const { box, onScroll, cols, r } = useGrid(list.length, open && idx.state);
  const lost = (state: DriveState) => setIdx((x) => ({ ...x, state }));

  return (
    <div style={{ marginTop: 16 }}>
      <div className="card-h" style={{ marginBottom: 8 }}>
        <div className="card-t">B-roll library {idx.state === 'ok' && <span className="card-n">· {rows.length}</span>}</div>
        <div className="row" style={{ gap: 6 }}>
          <button className="btn btn-o btn-sm" disabled={idx.loading && !rows.length} onClick={() => onAuto(rows)}><Icon name="wand" size={14} /> Add B-roll automatically</button>
          <button className="btn btn-g btn-sm" onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Browse'}</button>
        </div>
      </div>
      {open && (idx.state !== 'ok'
        ? <DriveTab tab="broll" state={idx.state} rows={[]} loading={idx.loading} stage={stage} exporting={exporting} onUseAsset={onUseAsset} onLost={lost} onRows={(rows) => setIdx({ state: 'ok', rows, loading: false })} />
        : (
          <div>
            <input className="input" style={{ width: '100%', marginBottom: 8 }} placeholder="Search" value={text} onChange={(e) => setText(e.target.value)} />
            {CHIPS.map(({ k, name }) => chips[k].length > 0 && (
              <div key={k} className="cats" aria-label={name}>
                {chips[k].map((v) => <button key={v} className={pick[k] === v ? 'on' : ''} onClick={() => setPick((p) => ({ ...p, [k]: p[k] === v ? undefined : v }))}>{v}</button>)}
              </div>
            ))}
            {sel && <AssetDetail row={sel} stage={stage} exporting={exporting} onUseAsset={(row, blob) => onUseAsset(row, blob)} onClose={() => setSel(null)} />}
            <div className="lscroll" ref={box} onScroll={onScroll}>
              {list.length === 0 ? <div className="note">{idx.loading ? 'Loading…' : 'Nothing matches.'}</div> : (
                <div style={{ paddingTop: r.padTop, paddingBottom: r.padBottom }}>
                  <div className="lvgrid wide" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridAutoRows: ROW_H - GAP }}>
                    {list.slice(r.from, r.to).map((x) => <Cell key={x.id} row={x} on={sel?.id === x.id} onOpen={() => setSel(x)} onLost={lost} />)}
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
    </div>
  );
}
