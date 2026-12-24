// Hash routes for the top bar. No imports, so Node's test runner can load it directly.
export type Tab = 'projects' | 'editor' | 'library' | 'renders' | 'more';
// Plan Doc and Style Trainer are hidden; their code stays in views/pro.
export type MoreSub = 'new' | 'help' | 'status';

const TABS: Tab[] = ['projects', 'editor', 'library', 'renders', 'more'];
const SUBS: MoreSub[] = ['new', 'help', 'status'];

export function parseRoute(hash: string): { tab: Tab; sub: MoreSub } {
  const [head, rest] = hash.replace(/^#/, '').split('/');
  // Old Lite/Pro links: #pro and #pro/plan → Plan Doc, #pro/trainer → Style Trainer.
  if (head === 'pro') return { tab: 'more', sub: 'new' };
  if (!TABS.includes(head as Tab)) return { tab: 'projects', sub: 'new' };
  const sub = head === 'more' && SUBS.includes(rest as MoreSub) ? (rest as MoreSub) : 'new';
  return { tab: head as Tab, sub };
}

export const routeHash = (tab: Tab, sub?: MoreSub): string => '#' + tab + (tab === 'more' && sub ? '/' + sub : '');

/** Where the app goes when the editor's stage changes. Library, Renders and More are never yanked away when processing ends. */
export function stageTab(stage: string, tab: Tab): Tab | null {
  if (stage === 'drop') return tab === 'editor' ? 'projects' : null;
  return tab === 'library' || tab === 'renders' || tab === 'more' ? null : 'editor';
}
/** Show the "ready" toast when processing finishes (into the AI edit setup, or straight to the editor) while the user is somewhere else. */
export const readyNotice = (prev: string, next: string, tab: Tab): boolean => prev === 'working' && (next === 'setup' || next === 'editor') && tab !== 'editor';
/** Editor and Renders stay out of the top bar until there is something in them; the tab you are on always shows. */
export const tabShown = (id: Tab, tab: Tab, stage: string, jobs: number): boolean => id === tab || (id === 'editor' ? stage !== 'drop' : id !== 'renders' || jobs > 0);
export const canonicalHash = (hash: string): string => { const r = parseRoute(hash); return routeHash(r.tab, r.sub); };
/** "+ New video" would orphan a video that is still being read and captioned. */
/** I2: Create stays mounted (hidden) on other tabs, so its editor hotkeys act only on the Editor tab with no dialog open. */
export const editorKeysOn = (tab: Tab, dialogOpen: boolean): boolean => tab === 'editor' && !dialogOpen;
export const newVideoBlocked = (stage: string): boolean => stage === 'working';
/** R38: "+ New video" or opening another project from the AI edit setup drops what is on it (a new video is not saved yet), so ask first. */
export const leaveNeedsConfirm = (stage: string): boolean => stage === 'setup';
export const LEAVE_SETUP_CONFIRM = 'Leave the AI edit setup? A new video is not saved until you press "Edit with AI".';
/** Signing out mid-job (or on the AI edit setup, before the project is saved) would lose it, so ask first. */
export const signOutNeedsConfirm = (stage: string, exporting: boolean): boolean => stage === 'working' || stage === 'setup' || exporting;
