import { useEffect, useRef, useState } from 'react';
import Create, { type Stage } from './views/Create';
import Projects from './views/Projects';
import Library from './views/Library';
import BatchList, { useBatching, useBatchReady } from './views/BatchList';
import { batch } from './lib/batchrun';
import { BATCH_NOTICE, batchSummary } from './lib/batch';
import type { SpeechOpts } from './lib/prepare';
import StartDialog, { type BatchPick, type StartPick } from './views/start/StartDialog';
import type { Template } from './lib/templates';
import { listProjects } from './lib/db';
import { loadIndex } from './lib/drive';
import { currentUser, signOut, type ProUser } from './lib/auth';
import { parseRoute, routeHash, stageTab, readyNotice, canonicalHash, newVideoBlocked, signOutNeedsConfirm, leaveNeedsConfirm, LEAVE_SETUP_CONFIRM, editorKeysOn, tabShown, type Tab, type MoreSub } from './lib/route';
import ProLogin from './views/pro/ProLogin';
import More from './views/More';
import Renders, { useActive, useJobs } from './views/Renders';
import { RENDER_NOTICE, renders, transitions } from './lib/renderqueue';
import { download } from './lib/export';
import type { LibTab } from './lib/libindex';
import type { LibRowLike } from './lib/libuse';
import { MorphGroup } from './components/Morph';

const Icon = {
  projects: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 4v5" /></svg>,
  editor: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5v5l4-2.5z" /></svg>,
  library: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></svg>,
  renders: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>,
  more: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></svg>,
  plus: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
};
const TABS: { id: Tab; name: string }[] = [
  { id: 'projects', name: 'Projects' }, { id: 'editor', name: 'Editor' }, { id: 'library', name: 'Library' }, { id: 'renders', name: 'Renders' }, { id: 'more', name: 'More' },
];

type ToastAction = { label: string; run: () => void };
export default function App() {
  const [route, setRoute] = useState(() => parseRoute(location.hash));
  const [user, setUser] = useState<ProUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const closeRef = useRef<((ids: string[]) => Promise<void>) | null>(null); // R42: Projects closes the editor's project before trashing/deleting it
  const [stage, setStage] = useState<Stage>('drop');
  const [starting, setStarting] = useState(false);
  const [startTpl, setStartTpl] = useState<Template | null>(null); // Library → a template: the start dialog opens with it picked
  const [startSignal, setStartSignal] = useState<(StartPick & { n: number }) | undefined>();
  const active = useActive(); // queued + running renders
  const jobs = useJobs().length;
  const exporting = active > 0;
  const batching = useBatching(), batchReady = useBatchReady();
  const speechRef = useRef<SpeechOpts>({ aspect: '9:16', lang: 'en', acc: 'accurate' }); // kept by Create, whose upload page sets them
  const [dropped, setDropped] = useState<File[]>([]); // several videos dropped on the upload page
  const [useSignal, setUseSignal] = useState<{ n: number; row: LibRowLike; blob: Blob; shot?: string } | null>(null);
  const [pick, setPick] = useState<{ shot: string } | null>(null);
  const shellMounted = useRef(false);
  const [msg, setMsg] = useState('');
  const [act, setAct] = useState<ToastAction | null>(null);
  const toast = (m: string, action?: ToastAction) => { setMsg(m); setAct(action ?? null); window.setTimeout(() => setMsg((x) => { if (x !== m) return x; setAct(null); return ''; }), 7000); };
  const prevStage = useRef<Stage>('drop');
  const [count, setCount] = useState(0);
  const supported = typeof window !== 'undefined' && 'VideoEncoder' in window && 'VideoDecoder' in window;

  const go = (tab: Tab, sub?: MoreSub) => { if (tab !== 'library') setPick(null); const h = routeHash(tab, sub); setRoute(parseRoute(h)); history.replaceState(null, '', h); };
  const logout = async () => {
    if (signOutNeedsConfirm(stage, exporting || batching) && !window.confirm('A video is still processing. Sign out anyway?')) return;
    try { await signOut(); setUser(null); } catch { toast("Couldn't sign out. Try again."); }
  };
  const refresh = () => listProjects().then((l) => setCount(l.filter((m) => m.trashedAt == null).length)).catch(() => {});
  const onStage = (s: Stage) => {
    const prev = prevStage.current; prevStage.current = s; setStage(s);
    const to = stageTab(s, route.tab); if (to) go(to);
    if (readyNotice(prev, s, route.tab)) toast('Your video is ready — Open editor', { label: 'Open editor', run: () => go('editor') });
  };
  const newVideo = (t: Template | null = null) => {
    if (newVideoBlocked(stage)) { toast('Wait for this video to finish, then start a new one.'); return; }
    if (leaveNeedsConfirm(stage) && !window.confirm(LEAVE_SETUP_CONFIRM)) return;
    setStartTpl(t);
    setStarting(true);
  };
  const start = (s: StartPick) => { setStartSignal((x) => ({ ...s, n: (x?.n ?? 0) + 1 })); go('projects'); };
  const startBatch = ({ files, template, aspect }: BatchPick) => {
    const o = speechRef.current;
    batch.start(files, { ...o, template, aspect: aspect ?? o.aspect });
    go('projects');
    window.scrollTo(0, 0);
  };
  const openProject = (id: string) => { if (leaveNeedsConfirm(stage) && !window.confirm(LEAVE_SETUP_CONFIRM)) return; setOpenId(id); go('editor'); };
  const openBatch = async (id: string) => {
    if ((await listProjects()).some((m) => m.id === id && m.trashedAt == null)) openProject(id);
    else toast('That video is in Trash or was deleted.');
  };

  useEffect(() => {
    refresh();
    const h = () => {
      const c = canonicalHash(location.hash); // old #create / #pro / junk links
      if (location.hash !== c) history.replaceState(null, '', c);
      const r = parseRoute(c);
      if (r.tab !== 'library') setPick(null);
      if ((r.tab === 'editor' && prevStage.current === 'drop') || (r.tab === 'renders' && !renders.list().length)) { go('projects'); return; } // an old link to an empty tab
      setRoute(r);
    };
    h();
    addEventListener('hashchange', h);
    return () => removeEventListener('hashchange', h);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // dev only: try Library → Use from the console before the Library screen sends it
    if (import.meta.env.DEV) (window as any).__aalUse = (blob: Blob, name: string, tab: LibTab | 'stock', shot?: string) => setUseSignal((s) => ({ n: (s?.n ?? 0) + 1, row: { id: 'dev:' + name, name, tab }, blob, shot }));
  }, []);
  useEffect(() => {
    // The old export downloaded by itself; now say when a render finishes or fails.
    let prev = renders.list();
    return renders.subscribe((next) => {
      for (const { job, to } of transitions(prev, next)) {
        if (to === 'done') toast(`Render done: ${job.name}`, { label: 'Download', run: () => job.blob && download(job.blob, job.file ?? `${job.name}.mp4`) });
        else toast(`Render failed: ${job.name}`, { label: 'Open Renders', run: () => go('renders') });
      }
      prev = next;
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (batchReady) refresh(); }, [batchReady]);
  useEffect(() => {
    let was = batch.queue.busy();
    return batch.queue.subscribe((jobs) => {
      const now = batch.queue.busy(), text = was && !now ? batchSummary(jobs) : null;
      was = now;
      if (text) toast(text, { label: 'Open Projects', run: () => go('projects') });
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!exporting && !batching) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    addEventListener('beforeunload', h);
    return () => removeEventListener('beforeunload', h);
  }, [exporting, batching]);
  useEffect(() => { if (user) void loadIndex(); }, [user]); // read the library ahead, so the first edit has its B-roll
  useEffect(() => {
    currentUser().then((u) => { setUser(u); setAuthReady(true); }).catch(() => setAuthReady(true));
  }, []);

  if (!authReady) return <div className="page"><p className="note">Checking sign-in…</p></div>;
  // Before the shell has ever mounted the login replaces it; after, it sits over the still-mounted shell so a running job survives.
  if (!user && !shellMounted.current) return <ProLogin onUser={setUser} />;
  if (user) shellMounted.current = true;

  const { tab } = route;
  // One Create stays mounted so a running job or export survives tab switches.
  const showCreate = (tab === 'projects' && stage === 'drop') || (tab === 'editor' && stage !== 'drop');

  return (
    <div className="app">
      <header className="topbar" inert={!user}>
        <a className="brand" href="#projects" onClick={(e) => { e.preventDefault(); go('projects'); }}>
          <img className="brand-emblem" src="/brand/emblem.png" alt="" width={34} height={26} />
          <span className="brand-name">ΛGENTIX ΛRENΛ</span>
        </a>
        <nav className="topnav" aria-label="Main">
          <MorphGroup className="topnav-g" nav value={tab} onChange={(v) => go(v as Tab)}
            options={TABS.filter((t) => tabShown(t.id, tab, stage, jobs)).map((t) => ({ id: t.id, label: <>{Icon[t.id]}{t.name}{t.id === 'projects' && count > 0 && <span className="num">{count}</span>}{t.id === 'renders' && active > 0 && <span className="num">{active}</span>}</> }))} />
        </nav>
        <div className="topbar-user">
          <span>{user?.name}</span>
          <button className="btn btn-g btn-sm" onClick={logout}>Sign out</button>
        </div>
        <button className="btn btn-o btn-sm" onClick={() => newVideo()}>{Icon.plus}New video</button>
      </header>
      {(exporting || batching) && <div className="render-banner" role="status">{batching ? BATCH_NOTICE : RENDER_NOTICE}</div>}
      <main className="main" inert={!user}>
        {!supported ? (
          <div className="unsupported page">
            <h1 className="h1">This browser can't edit video yet</h1>
            <p className="lede">Agentix Arena needs WebCodecs. Open this page in Chrome or Edge on a desktop or laptop.</p>
          </div>
        ) : (
          <>
            {tab === 'projects' && <BatchList onOpen={openBatch} />}
            <div style={{ display: showCreate ? 'block' : 'none' }}>
              <Create openId={openId} onOpened={() => setOpenId(null)} onSaved={refresh} toast={toast} onStage={onStage} startSignal={startSignal}
                useSignal={useSignal ?? undefined} onPickShot={(shot) => { setPick({ shot }); go('library'); }} onUsed={(m) => toast(m, { label: 'Open editor', run: () => go('editor') })} onRestart={() => { setStartTpl(null); setStarting(true); }} onMany={(fs) => { setStartTpl(null); setDropped(fs); setStarting(true); }} speechRef={speechRef} closeRef={closeRef} active={editorKeysOn(tab, starting || !user)} />
            </div>
            {tab === 'projects' && <Projects onOpen={openProject} onChange={refresh} onNew={() => newVideo()} toast={toast} onClose={async (ids) => { await closeRef.current?.(ids); }} />}
            {tab === 'editor' && stage === 'drop' && (
              <div className="page empty-ed">
                <h1 className="h1">Open a project or upload a video</h1>
                <button className="btn btn-o" onClick={() => go('projects')}>Go to Projects</button>
              </div>
            )}
            {tab === 'library' && <Library key={user?.name ?? ''} onUseTemplate={newVideo} toast={toast}
              stage={stage} exporting={exporting} pick={pick} onUseAsset={(row, blob, shot) => { setUseSignal((s) => ({ n: (s?.n ?? 0) + 1, row, blob, shot })); if (pick) go('editor'); }} />}
            {tab === 'renders' && <Renders />}
            {tab === 'more' && user && <More sub={route.sub} user={user} toast={toast} go={go} />}
          </>
        )}
      </main>
      {starting && <StartDialog initial={startTpl} toast={toast} dropped={dropped} onConfirm={start} onBatch={startBatch} onClose={() => { setStarting(false); setDropped([]); }} />}
      {!user && <div className="login-over"><ProLogin onUser={setUser} /></div>}
      {msg && <div className="toast" onClick={() => { setMsg(''); setAct(null); }}>{msg}{act && <button className="btn-sm" onClick={() => act.run()}>{act.label}</button>}</div>}
    </div>
  );
}
