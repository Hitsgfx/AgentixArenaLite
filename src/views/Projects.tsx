import { useEffect, useRef, useState } from 'react';
import { listProjects, deleteProject, removeVideo, storageInfo, listFolders, saveFolder, deleteFolder, moveProject, trashProject, restoreProject, purgeDue, type ProjectMeta, type Folder } from '../lib/db';
import { inView, forgetText, TRASH_DAYS_MS, type ProjectTab } from '../lib/folders';
import { renders } from '../lib/renderqueue';
import { useBatchReady } from './BatchList';
import { packById } from '../lib/packs';
import Icon from '../components/Icon';

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
const gb = (b: number) => (b > 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.round(b / 1048576)} MB`);
const ago = (ts: number) => {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString();
};

export default function Projects({ onOpen, onChange, onNew, toast, onClose }: { onOpen: (id: string) => void; onChange: () => void; onNew: () => void; toast: (m: string) => void; onClose: (ids: string[]) => Promise<void> }) {
  const [list, setList] = useState<ProjectMeta[] | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [where, setWhere] = useState<string | null>(null); // null = all folders, 'trash', or a folder id
  const [tab, setTab] = useState<ProjectTab>('all');
  const [naming, setNamingState] = useState<string | null>(null); // new folder name being typed
  const nameRef = useRef<string | null>(null); // live value, so a blur after Enter/Escape can't save (again)
  const setNaming = (v: string | null) => { nameRef.current = v; setNamingState(v); };
  const [store, setStore] = useState<{ used: number; quota: number } | null>(null);
  const load = async () => {
    storageInfo().then(setStore);
    listFolders().then(setFolders).catch(() => setFolders([]));
    let l: ProjectMeta[];
    try { l = await listProjects(); } catch { setList([]); return; }
    // 30-day trash: never while a render for that project is queued or running.
    const busy = new Set(renders.list().filter((j) => j.state === 'queued' || j.state === 'running').map((j) => j.projectId));
    const due = purgeDue(l, Date.now(), busy);
    if (due.length) {
      await onClose(due);
      const gone: string[] = [];
      try { for (const id of due) { await deleteProject(id); gone.push(id); } } catch (e) { console.warn('Trash purge failed', e); toast('Could not empty old projects from Trash. They stay there for now.'); }
      l = l.filter((m) => !gone.includes(m.id));
      onChange();
    }
    setList(l);
  };
  const batchReady = useBatchReady(); // a batch video just landed here
  useEffect(() => { load(); }, [batchReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (f: () => Promise<unknown>) => {
    try { await f(); } catch (e) { console.warn(e); toast("That didn't save: the browser's storage may be full. Free some space and try again."); }
    await load(); onChange();
  };
  const addFolder = async () => {
    const name = nameRef.current?.trim();
    setNaming(null);
    if (name) await act(() => saveFolder({ id: crypto.randomUUID(), name, created: Date.now() }));
  };
  const dropFolder = async (f: Folder) => {
    if (!window.confirm(`Delete the folder "${f.name}"? Its projects stay in All projects.`)) return;
    if (where === f.id) setWhere(null);
    await act(() => deleteFolder(f.id));
  };
  const trashed = (list ?? []).filter((p) => p.trashedAt != null);
  const shown = (list ?? []).filter((p) => inView(p, where, tab));
  const folderIds = new Set(folders.map((f) => f.id));

  const freeAll = async () => {
    for (const p of list ?? []) if (p.hasVideo) await removeVideo(p.id);
    load(); onChange();
  };
  const saved = (list ?? []).filter((p) => p.hasVideo);

  return (
    <div className="page">
      <div className="page-head">
        <h1 className="h1">Projects</h1>
      </div>
      <p className="lede">Every edit is saved in this browser. Videos stay on your computer — nothing is uploaded.</p>
      {store && (
        <div className="storebar">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span><Icon name="chart" size={15} /> Browser storage: <b>{gb(store.used)}</b> of {gb(store.quota)}</span>
            {saved.length > 0 && <button className="btn btn-g btn-sm" onClick={freeAll}>Free up space ({saved.length} video{saved.length > 1 ? 's' : ''})</button>}
          </div>
          <div className="bar" style={{ height: 6 }}><i style={{ width: `${Math.min(100, (store.used / Math.max(1, store.quota)) * 100)}%` }} /></div>
          <div className="note" style={{ marginTop: 6 }}>Freeing space removes the saved copy of each video but keeps the edit. Re-attach the original file to keep working. When storage fills up, the oldest videos are removed automatically.</div>
        </div>
      )}
      {list === null ? null : list.length === 0 ? (
        <div className="empty"><h3>No projects yet</h3>Upload a video and it will show up here.<div style={{ marginTop: 16 }}><button className="btn btn-o" onClick={onNew}>New video</button></div></div>
      ) : (
        <div className="pwrap">
          <nav className="fside" aria-label="Folders">
            <button className={where === null ? 'on' : ''} onClick={() => setWhere(null)}>All projects</button>
            {folders.map((f) => (
              <div key={f.id} className="frow">
                <button className={where === f.id ? 'on' : ''} onClick={() => setWhere(f.id)} title={f.name}>{f.name}</button>
                <button className="fx" aria-label={`Delete folder ${f.name}`} onClick={() => dropFolder(f)}>×</button>
              </div>
            ))}
            {naming === null ? (
              <button className="fnew" onClick={() => setNaming('')}>+ New</button>
            ) : (
              <input className="input fin" autoFocus placeholder="Folder name" aria-label="New folder name" value={naming} onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') addFolder(); if (e.key === 'Escape') setNaming(null); }} onBlur={addFolder} />
            )}
            <button className={`ftrash ${where === 'trash' ? 'on' : ''}`} onClick={() => setWhere('trash')}><Icon name="trash" size={14} /> Trash{trashed.length > 0 && <span className="num">{trashed.length}</span>}</button>
          </nav>
          <div>
            {where === 'trash' ? (
              <p className="note" style={{ margin: '0 0 12px' }}>Projects in Trash are deleted for good after 30 days. Restore one to open it again.</p>
            ) : (
              <div className="seg small" style={{ maxWidth: 360, marginBottom: 14 }} role="tablist">
                {(['all', 'edited', 'exported'] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{t === 'all' ? 'All' : t === 'edited' ? 'Edited' : 'Exported'}</button>
                ))}
              </div>
            )}
            {shown.length === 0 ? (
              <div className="empty" style={{ padding: '40px 20px' }}>{where === 'trash' ? 'Trash is empty.' : 'No projects here.'}</div>
            ) : (
              <div className="pgrid">
                {shown.map((p) => {
                  const pk = packById(p.packId === 'auto' ? p.autoPackId : p.packId);
                  const inTrash = p.trashedAt != null;
                  const daysLeft = inTrash ? Math.max(0, Math.ceil((p.trashedAt! + TRASH_DAYS_MS - Date.now()) / 86_400_000)) : 0;
                  return (
                    <div key={p.id} className="pcard">
                      <div className="pthumb" style={{ backgroundImage: p.thumb ? `url(${p.thumb})` : undefined, cursor: inTrash ? 'default' : undefined }} onClick={inTrash ? undefined : () => onOpen(p.id)}>
                        <span className="pbadge">{fmt(p.srcDur)} · {p.aspect}</span>
                        {!p.hasVideo && <span className="pbadge warn">video removed</span>}
                      </div>
                      <div className="pbody">
                        <div className="pname" title={p.name}>{p.name}</div>
                        <div className="pmeta row"><Icon name={pk.icon} size={13} /> {inTrash ? `in Trash · deleted in ${daysLeft} day${daysLeft === 1 ? '' : 's'}` : `${pk.subject} · edited ${ago(p.updated)}${p.exported ? ' · exported' : ''}`}</div>
                        {inTrash ? (
                          <div className="pacts">
                            <button className="btn btn-o btn-sm" onClick={() => act(() => restoreProject(p.id))}>Restore</button>
                            <button className="btn btn-sm" style={{ background: '#5a3127', color: '#ffd9cf' }} onClick={() => { if (window.confirm(forgetText(p.name))) { act(async () => { await onClose([p.id]); await deleteProject(p.id); }); } }}>Delete forever</button>
                          </div>
                        ) : (
                          <>
                            <div className="pacts">
                              <button className="btn btn-o btn-sm" onClick={() => onOpen(p.id)}>Open</button>
                              <button className="btn btn-g btn-sm" onClick={() => act(async () => { await onClose([p.id]); await trashProject(p.id); })}>Move to Trash</button>
                            </div>
                            {folders.length > 0 && (
                              <select className="fsel" aria-label={`Folder for ${p.name}`} value={p.folderId && folderIds.has(p.folderId) ? p.folderId : ''} onChange={(e) => act(() => moveProject(p.id, e.target.value || null))}>
                                <option value="">No folder</option>
                                {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                              </select>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
