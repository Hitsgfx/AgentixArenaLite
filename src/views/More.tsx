import { useEffect, useState } from 'react';
import { VERSION, RELEASED, WHATS_NEW } from '../lib/version';
import { storageInfo } from '../lib/db';
import { type ProUser } from '../lib/auth';
import { routeHash, type MoreSub, type Tab } from '../lib/route';
import PlanDoc from './pro/PlanDoc';
import StyleTrainer from './pro/StyleTrainer';

const ITEMS: { id: MoreSub; name: string }[] = [
  { id: 'new', name: "What's new" }, { id: 'help', name: 'Help' }, { id: 'status', name: 'System status' },
  { id: 'plan', name: 'Plan Doc' }, { id: 'trainer', name: 'Style Trainer' },
];

const STEPS = [
  ['Drop your video', 'A raw talking-head clip, up to 5 minutes. It stays on your computer.'],
  ['It listens', 'Captions are written from your voice and long pauses are cut.'],
  ['It styles', 'A look is picked from what you say: layouts, motion, captions and music.'],
  ['Export', 'Tweak any shot in the editor, then export an MP4.'],
];
const KEYS = [['Space', 'Play or pause'], ['Esc', 'Deselect the layer on the video']];

const mb = (b: number) => `${Math.round(b / 1048576).toLocaleString()} MB`;

function Status({ user }: { user: ProUser }) {
  const [store, setStore] = useState<string>('Checking…');
  useEffect(() => { void storageInfo().then((s) => setStore(s ? `${mb(s.used)} of ${mb(s.quota)}` : 'Not available')); }, []);
  const ua = navigator.userAgent;
  const chromium = /Chrome\//.test(ua) || /Edg\//.test(ua);
  const rows: [string, string, boolean][] = [
    ['Signed in as', `${user.name} (admin)`, true],
    ['Browser storage', store, store !== 'Not available'],
    ['App version', `v${VERSION} · ${RELEASED}`, true],
    ['Video engine', 'VideoEncoder' in window ? 'WebCodecs ready' : 'Not supported in this browser', 'VideoEncoder' in window],
    ['Browser', chromium ? 'Chrome or Edge' : 'Chrome or Edge recommended', chromium],
  ];
  return (
    <ul className="status-list">
      {rows.map(([k, v, ok]) => (
        <li key={k}><span className={'dot' + (ok ? '' : ' amber')} /><b>{k}</b><span>{v}</span></li>
      ))}
    </ul>
  );
}

export default function More({ sub, user, toast, go }: { sub: MoreSub; user: ProUser; toast: (m: string) => void; go: (tab: Tab, sub?: MoreSub) => void }) {
  return (
    <div className="page more">
      <nav className="more-nav" aria-label="More">
        {ITEMS.map((i) => (
          <a key={i.id} href={routeHash('more', i.id)} onClick={(e) => { e.preventDefault(); go('more', i.id); }} className={sub === i.id ? 'on' : ''} aria-current={sub === i.id ? 'page' : undefined}>{i.name}</a>
        ))}
      </nav>
      <section className="more-body">
        {sub === 'new' && (<>
          <h1 className="h1">What's new</h1>
          <p className="lede">v{VERSION} · Updated {RELEASED}</p>
          <ul className="more-list">{WHATS_NEW.map((w) => <li key={w}>{w}</li>)}</ul>
        </>)}
        {sub === 'help' && (<>
          <h1 className="h1">Help</h1>
          <ol className="more-list">{STEPS.map(([h, d]) => <li key={h}><b>{h}.</b> {d}</li>)}</ol>
          <h2 className="h2">Editor shortcuts</h2>
          <ul className="more-list">{KEYS.map(([k, d]) => <li key={k}><kbd>{k}</kbd> {d}</li>)}</ul>
          <p><a href="https://github.com/agentixclaude/AgentixArenaLite#readme" target="_blank" rel="noreferrer">Full guide on GitHub →</a></p>
        </>)}
        {sub === 'status' && (<>
          <h1 className="h1">System status</h1>
          <Status user={user} />
        </>)}
        {sub === 'plan' && <PlanDoc toast={toast} onLite={() => go('projects')} />}
        {sub === 'trainer' && <StyleTrainer toast={toast} />}
      </section>
    </div>
  );
}
