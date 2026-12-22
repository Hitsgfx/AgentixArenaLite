# Agentix Arena Reboot — Step 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put Lite's working editor inside the old Arena shell: a top bar with 4 tabs, a team-only login, a timeline with named blocks and a roomier Style tab, on a `reboot` preview branch.

**Architecture:** A frame-only change in the existing AgentixArenaLite React app. `App.tsx` swaps the left sidebar for a top bar and hash routes. One `Create` instance stays mounted and reports its stage, so the upload view shows under **Projects** and the editor under **Editor**. Logic that can be tested lives in 3 small modules with no imports (`route.ts`, `team.ts`, `timeline.ts`), tested with Node's built-in runner (no new dependencies).

**Tech Stack:** React 19, TypeScript (strict), Vite, Supabase Auth (existing), Node 26 `node --test` (strips TS types natively).

**Spec:** `03 Agentix Arena Reboot (new)/Step 1 Design — Shell, Login, Timeline, Style.md` (copied to `docs/superpowers/specs/2026-12-08-reboot-step1-design.md` in Task 1).

**Repo:** `~/Clone Github Repo/AgentixArenaLite`, branch `reboot` from `main` (v0.6.1).

## Global Constraints

- Production (`agentix-arena-lite.vercel.app`, branch `main`) must not change. Push only to `reboot`. Never merge to `main` in Step 1.
- Do not touch the render, caption, cut-out or export engine (`src/lib/render.ts`, `whisper.worker.ts`, `export.ts`, `segment.ts`, `style.ts` `buildEdit`).
- No new npm dependencies.
- Team domains: `VITE_PRO_DOMAINS`, default `ugenticai.com,soaringmedia.in`, plus `VITE_PRO_INVITES`.
- Tabs and their order: **Projects · Editor · Library · More**.
- More menu items and their order: What's new · Help · System status · Plan Doc · Style Trainer.
- Style groups: **Look** (Preset, Look, Caption template) · **Motion** (Motion) · **Subject** (Green screen, Subject cut-out) · **Frame** (Format, Framing). Every group starts open; no control is removed.
- Right panel width: 440px (was 360px).
- Must pass `npm run typecheck`, `npm run build` and `npm test`.
- Bump `package.json` `version` and `src/lib/version.ts` (`VERSION`, `RELEASED`, `WHATS_NEW`) together to `0.7.0-reboot.1`.

## Review Focus

1. **An old bookmark** (`#create`, `#pro`, `#pro/trainer`, empty hash) lands on a real page, never a blank screen. Covered by the `parseRoute` tests in Task 2.
2. **A non-team Google account** must not get in, even for a moment after the OAuth redirect. Covered by `isTeamEmail` tests in Task 1, plus a manual check in Task 6.
3. **Switching tabs during processing or export** must not lose the job: `Create` must never unmount. Manual check in Task 6: start an export, switch to Library, come back, and the export finishes.
4. **Very short shots** (under ~3% of the duration): the label hides, the block stays clickable and the tooltip shows the name. Covered by the `timelineBlocks` tests in Task 4.
5. **Clicking the timeline vs. dragging it:** a drag scrubs and must not jump to the Shots tab; a click with no movement opens the Shots tab. Manual check in Task 6.

---

### Task 1: Branch, test runner, team-only sign-in

**Files:**
- Create: `src/lib/team.ts`, `tests/team.test.ts`, `docs/superpowers/specs/2026-12-08-reboot-step1-design.md`, `docs/superpowers/plans/2026-12-08-reboot-step1.md` (copies of the two master-folder files)
- Modify: `package.json` (add `"test": "node --test tests/"`), `src/lib/auth.ts`, `src/views/pro/ProLogin.tsx`

**Interfaces:**
- Produces: `isTeamEmail(email: string, domains: string[], invites: string[]): boolean` in `src/lib/team.ts`
- Produces in `auth.ts`: `takeRefused(): string | null` (returns and clears the last refused email); `previewBypassAllowed` now also requires `!authConfigured`; `redirect()` returns `location.origin + location.pathname + (location.hash || '#projects')`.

- [ ] **Step 1:** `git switch -c reboot` from an up-to-date `main`. Copy the design and this plan into `docs/superpowers/`. Add the `test` script.
- [ ] **Step 2: Write the failing test** `tests/team.test.ts` (imports `../src/lib/team.ts`):

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTeamEmail } from '../src/lib/team.ts';
const D = ['ugenticai.com', 'soaringmedia.in'];
test('team domain allowed, any case/space', () => assert.equal(isTeamEmail('  Ana@UgenticAI.com ', D, []), true));
test('other domain refused', () => assert.equal(isTeamEmail('ana@gmail.com', D, []), false));
test('lookalike subdomain refused', () => assert.equal(isTeamEmail('ana@evil.ugenticai.com', D, []), false));
test('invited email allowed', () => assert.equal(isTeamEmail('Guest@gmail.com', D, ['guest@gmail.com']), true));
test('no @ refused', () => assert.equal(isTeamEmail('ugenticai.com', D, []), false));
```

- [ ] **Step 3:** Run `npm test`. Expected: FAIL, cannot find `team.ts`.
- [ ] **Step 4:** Implement `isTeamEmail` (trim, lowercase, exact match of the domain after the last `@`, or an exact invite). Make `auth.ts` `isAllowed` call it.
- [ ] **Step 5:** Run `npm test`. Expected: 5 pass.
- [ ] **Step 6:** In `auth.ts`, change `toUser`: if `!isAllowed(u.email)`, remember the email for `takeRefused()`, call `sb()?.auth.signOut()` without awaiting, and return `null`. Apply the `previewBypassAllowed` and `redirect()` changes. Replace "Pro sign-in" with "Sign-in" in the user-facing messages.
- [ ] **Step 7:** `ProLogin.tsx`:
  - remove the `onLite` prop and the "Use Lite" button
  - heading: "Sign in to Agentix Arena"
  - on mount, if `takeRefused()` returns an email, show: "`<email>` isn't a team account. Use your `@ugenticai.com` or `@soaringmedia.in` email." (built from `allowedDomains()`)
- [ ] **Step 8:** Run `npm run typecheck`. Expected: only errors from `App.tsx` passing `onLite`, which Task 2 fixes. If you'd rather keep the build green, temporarily remove that prop at the call site.
- [ ] **Step 9: Commit** `feat(auth): team-only sign-in, refuse non-team Google accounts`

### Task 2: Top bar, 4 tabs, routes, Projects + Editor split

**Files:**
- Create: `src/lib/route.ts`, `tests/route.test.ts`
- Modify: `src/App.tsx` (rewrite the shell), `src/views/Create.tsx` (2 new props), `src/styles.css` (`.app`, `.rail*`, new `.topbar`, `.tabs`, `.tab`, `.morebtn`)

**Interfaces:**
- Produces: `type Tab = 'projects' | 'editor' | 'library' | 'more'`; `type MoreSub = 'new' | 'help' | 'status' | 'plan' | 'trainer'`; `parseRoute(hash: string): { tab: Tab; sub: MoreSub }` and `routeHash(tab: Tab, sub?: MoreSub): string` in `src/lib/route.ts`.
- Produces in `Create` props: `onStage?: (s: 'drop' | 'working' | 'relink' | 'editor') => void` (called whenever the stage changes); `newSignal?: number` (when it changes and is > 0, run the existing `reset()`).
- Consumes: `ProLogin` without `onLite`, and `currentUser` / `onAuthChange` from Task 1.

- [ ] **Step 1: Write the failing test** `tests/route.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoute, routeHash } from '../src/lib/route.ts';
test('empty → projects', () => assert.deepEqual(parseRoute(''), { tab: 'projects', sub: 'new' }));
test('#create → projects', () => assert.deepEqual(parseRoute('#create'), { tab: 'projects', sub: 'new' }));
test('#editor', () => assert.equal(parseRoute('#editor').tab, 'editor'));
test('#library', () => assert.equal(parseRoute('#library').tab, 'library'));
test('#more/status', () => assert.deepEqual(parseRoute('#more/status'), { tab: 'more', sub: 'status' }));
test('#more alone → what\'s new', () => assert.deepEqual(parseRoute('#more'), { tab: 'more', sub: 'new' }));
test('#pro → plan doc', () => assert.deepEqual(parseRoute('#pro'), { tab: 'more', sub: 'plan' }));
test('#pro/trainer', () => assert.deepEqual(parseRoute('#pro/trainer'), { tab: 'more', sub: 'trainer' }));
test('junk → projects', () => assert.equal(parseRoute('#zzz/9').tab, 'projects'));
test('round trip', () => assert.deepEqual(parseRoute(routeHash('more', 'help')), { tab: 'more', sub: 'help' }));
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL, cannot find `route.ts`.
- [ ] **Step 3:** Implement `parseRoute` and `routeHash`. `sub` defaults to `'new'`; `routeHash` adds `/sub` only for `more`.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** `Create.tsx`: add `onStage` (a `useEffect` on `stage`) and `newSignal` (a `useEffect` that calls `reset()`). Change nothing else.
- [ ] **Step 6:** Rewrite `App.tsx`:
  - Auth gate: while `!authReady`, show "Checking sign-in…". When there is no user, render only `<ProLogin onUser={setUser} />`.
  - Top bar, left to right: brand (emblem + "ΛGENTIX ΛRENΛ", no tier badge) · tabs Projects (with project count) / Editor / Library / More · spacer · user email + Sign out · **+ New video** (bumps `newSignal`, goes to `#projects`).
  - Keep exactly one `<Create>` mounted. Its wrapper is visible when `(tab==='projects' && stage==='drop') || (tab==='editor' && stage!=='drop')`.
  - When `stage` changes away from `'drop'`, go to `#editor`.
  - Under it, when `tab==='projects'`: `<Projects>`. Its `onOpen` sets `openId` and goes to `#editor`.
  - `tab==='editor' && stage==='drop'`: empty state "Open a project or upload a video" + a button to `#projects`.
  - `tab==='library'`: existing `<Library>`, with `onUse` going to `#projects`.
  - `tab==='more'`: placeholder `<div className="page">` until Task 3.
  - Keep the `supported` (WebCodecs) check and the toast as they are.
  - Remove the Lite/Pro mode, the sidebar and the version block (What's new moves to More in Task 3).
- [ ] **Step 7:** CSS:
  - `.app` becomes a column: sticky `.topbar` on top, `.main` below.
  - Delete the `.rail*` rules.
  - Top bar look: dark bar, pill tabs (`border-radius: 999px`), the active tab gets a `--panel2` background with `--ink` text, inactive tabs `--mute`.
  - Reference: the old artifact's ".topbar / .tab" CSS.
- [ ] **Step 8:** Run `npm run typecheck && npm run build`. Expected: both pass.
- [ ] **Step 9:** Run `npm run dev` and check in Chrome:
  - the empty hash opens Projects with the upload area on top and projects below
  - dropping a video jumps to Editor
  - Library shows; More shows the placeholder
  - `#pro/trainer` lands on More
- [ ] **Step 10: Commit** `feat(shell): top bar with Projects, Editor, Library, More`

### Task 3: More page

**Files:**
- Create: `src/views/More.tsx`
- Modify: `src/App.tsx` (render `<More>` for `tab==='more'`), `src/styles.css` (`.more`, `.more-nav`, `.status-list`)

**Interfaces:**
- Consumes: `MoreSub`, `routeHash` (Task 2); `VERSION`, `RELEASED`, `WHATS_NEW` (`lib/version.ts`); `storageInfo()` (`lib/db.ts`); `authConfigured`, `ProUser` (`lib/auth.ts`); `PlanDoc` / `StyleTrainer` as App uses them today (`toast` prop; `PlanDoc`'s `onLite` now goes to `#projects`).
- Produces: `export default function More({ sub, user, toast }: { sub: MoreSub; user: ProUser; toast: (m: string) => void })`.

- [ ] **Step 1:** Left column: a list of the 5 items in the order from Global Constraints. Each links with `routeHash('more', sub)`, and the active one is highlighted.
- [ ] **Step 2:** **What's new:** `v{VERSION} · Updated {RELEASED}` and the `WHATS_NEW` list.
- [ ] **Step 3:** **Help:**
  - 4 steps: Drop video → it listens → it styles → export. Copy them from README "How it works", one line each.
  - The editor's keyboard shortcuts: copy the keys handled by the `keydown` listener in `Player.tsx` (around line 160).
  - Link: "Full guide on GitHub" → `https://github.com/agentixclaude/AgentixArenaLite#readme`.
- [ ] **Step 4:** **System status**, one row each, with a green or amber dot:
  - Sign-in configured (`authConfigured`)
  - Signed in as (`user.email`, "(preview)" if `user.preview`)
  - Browser storage (`storageInfo()` → "x MB of y MB")
  - App version
  - Video engine (`'VideoEncoder' in window`)
  - Browser — Chrome or Edge recommended (from `navigator.userAgent`)
- [ ] **Step 5:** **Plan Doc** / **Style Trainer:** render the existing components.
- [ ] **Step 6:** Run `npm run typecheck && npm run build`. Expected: pass. In `npm run dev`, each of the 5 items opens and the URL changes to `#more/<sub>`.
- [ ] **Step 7: Commit** `feat(more): what's new, help, system status, plan doc, style trainer`

### Task 4: Named timeline + click to open the shot

**Files:**
- Create: `src/lib/timeline.ts`, `tests/timeline.test.ts`
- Modify: `src/views/Player.tsx` (timeline markup, legend removed, `LAYOUT_NAMES` / `LAYOUT_COLORS` re-exported from `timeline.ts`), `src/views/Create.tsx` (wire `onShot`), `src/views/editor/ShotsPanel.tsx` (`focus` prop), `src/styles.css` (`.tl`, `.tl-kw`, `.tl-blk`, remove `.legend`)

**Interfaces:**
- Produces in `src/lib/timeline.ts` (no imports except `import type`):
  - `LAYOUT_NAMES`, `LAYOUT_COLORS`, moved here from `Player.tsx`. `Player.tsx` re-exports both, so `Create.tsx` and `ShotsPanel.tsx` keep working.
  - `interface TlShot { key: string; outS: number; outE: number; layout: string; kw: string }`
  - `interface TlBlock { key: string; leftPct: number; widthPct: number; name: string; kw: string; color: string; showLabel: boolean }`
  - `timelineBlocks(shots: TlShot[], duration: number, trackPx: number, minLabelPx = 56): TlBlock[]`
  - `shotAt(shots: TlShot[], t: number): number`: index of the shot containing `t`; clamps to the first/last shot; returns `-1` for an empty list.
- Produces: `Player` prop `onShot?: (key: string) => void`; `ShotsPanel` prop `focus?: string`.

- [ ] **Step 1: Write the failing test** `tests/timeline.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timelineBlocks, shotAt } from '../src/lib/timeline.ts';
const S = [
  { key: 'a', outS: 0, outE: 5, layout: 'full', kw: 'hello' },
  { key: 'b', outS: 5, outE: 5.5, layout: 'punch', kw: 'quick' },
  { key: 'c', outS: 5.5, outE: 10, layout: 'behind', kw: 'money' },
];
test('positions sum to 100%', () => {
  const b = timelineBlocks(S, 10, 1000);
  assert.equal(b[0].leftPct, 0); assert.equal(b[1].leftPct, 50); assert.equal(b[2].widthPct, 45);
});
test('names come from LAYOUT_NAMES', () => assert.equal(timelineBlocks(S, 10, 1000)[1].name, 'Punch-in'));
test('narrow block hides its label', () => {
  const b = timelineBlocks(S, 10, 1000); // b is 50px < 56
  assert.equal(b[0].showLabel, true); assert.equal(b[1].showLabel, false);
});
test('unknown layout falls back to its key', () => assert.equal(timelineBlocks([{ ...S[0], layout: 'zzz' }], 5, 500)[0].name, 'zzz'));
test('shotAt finds, clamps, handles empty', () => {
  assert.equal(shotAt(S, 5.2), 1); assert.equal(shotAt(S, -1), 0); assert.equal(shotAt(S, 99), 2); assert.equal(shotAt([], 1), -1);
});
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL, cannot find `timeline.ts`.
- [ ] **Step 3:** Implement `timeline.ts`. Move the two maps over unchanged. `duration <= 0` gives `widthPct` 0 for every block.
- [ ] **Step 4:** Run `npm test`. Expected: all pass.
- [ ] **Step 5:** `Player.tsx`:
  - Replace `.scrub-track` and `.legend` with a `.tl` of 2 rows (both inside the existing `.scrub` pointer area, so scrubbing still works):
    - row 1, `.tl-kw`: `kw` text per block, shown only when `showLabel`
    - row 2, `.tl-blk`: a coloured block with `name`, shown when `showLabel`
  - Every block gets `title="{name} · {kw}"`.
  - Measure `trackPx` with a `ResizeObserver` on `.tl`.
  - Pointer: record the x position on down. On up, if the pointer moved less than 4px and `shotAt(edit.shots, t) >= 0`, call `onShot?.(edit.shots[i].key)`.
- [ ] **Step 6:** `Create.tsx`: add `const [focusShot, setFocusShot] = useState<string>()`. Pass `onShot={(k) => { setFocusShot(k); setTab('shots'); }}` to `<Player>` and `focus={focusShot}` to `<ShotsPanel>`.
- [ ] **Step 7:** `ShotsPanel.tsx`:
  - Each `.shot` gets `data-key={s.key}` and the class `focus` when `s.key === focus`.
  - A `useEffect` on `focus` scrolls that element into view (`block: 'center'`).
  - CSS `.shot.focus` gets a lime outline.
- [ ] **Step 8:** CSS:
  - `.tl` height about 46px
  - `.tl-blk` 22px tall, 11px bold dark text on the layout colour, no wrapping, ellipsis
  - `.tl-kw` 10.5px, `--mute`, one line
  - Delete `.legend`.
- [ ] **Step 9:** Run `npm run typecheck && npm run build`. Expected: pass. In the dev editor:
  - the blocks show names
  - dragging scrubs and stays on the current tab
  - a click opens Shots with that shot outlined and scrolled into view
- [ ] **Step 10: Commit** `feat(timeline): named blocks, spoken keywords, click to open shot`

### Task 5: Style tab with room

**Files:**
- Modify: `src/views/Create.tsx` (Style tab JSX, around lines 595–755), `src/styles.css` (`.ed` columns, `.sgroup`)

**Interfaces:**
- Consumes: nothing new. This is a JSX regroup only.

- [ ] **Step 1:** `.ed` `grid-template-columns: minmax(0, 1fr) 440px`. Below 1100px viewport width, the side panel drops under the video (`grid-template-columns: 1fr`).
- [ ] **Step 2:** Inside `{tab === 'style' && (…)}`, wrap the existing cards, unchanged, in 4 `<details className="sgroup" open>` with `<summary>` titles, in this order:
  - **Look:** Preset, Look, Caption template
  - **Motion:** Motion
  - **Subject:** Green screen, Subject cut-out
  - **Frame:** Format, Framing

  Move whole card blocks only; don't edit their contents. The Export card above the tabs stays where it is.
- [ ] **Step 3:** CSS:
  - `.sgroup` with a 22px gap between groups and 16px between the cards inside one
  - `summary` in uppercase 11px mono `--mute` with a chevron that rotates when open
  - more padding inside `.card` in the Style tab (`.sgroup .card { padding: 18px; }`)
- [ ] **Step 4:** Run `npm run typecheck && npm run build`. Expected: pass. In the dev editor, all 8 cards are present and work (change a preset, a caption template, the format), and collapsing a group hides only that group.
- [ ] **Step 5: Commit** `feat(style): wider panel, four grouped sections`

### Task 6: Version, full check, preview link

**Files:**
- Modify: `package.json`, `src/lib/version.ts`

- [ ] **Step 1:** Set the version to `0.7.0-reboot.1` in both files. `RELEASED` = the build date. `WHATS_NEW`, 4 lines:
  - "New top bar: Projects, Editor, Library, More"
  - "Team sign-in"
  - "Timeline shows names — click a block to edit that shot"
  - "Roomier Style tab"
- [ ] **Step 2:** Run `npm test && npm run typecheck && npm run build`. Expected: all pass.
- [ ] **Step 3:** Manual check in `npm run dev`, Chrome, with a ~30 s talking-head clip:
  - upload → it processes → the editor opens
  - export MP4 works and plays
  - Premiere XML + SRT + WAV downloads
  - start an export → switch to Library → come back: the export is still running and finishes
  - the Review Focus items 1, 3 and 5 hold
- [ ] **Step 4: Commit** `chore: v0.7.0-reboot.1`
- [ ] **Step 5:** `git push -u origin reboot`. The user agreed to a branch with a preview link (Paper 01, Q1). Do **not** merge to `main`.
- [ ] **Step 6:** Get the preview URL from Vercel (team `soaring-media`, project `agentix-arena-lite`, branch `reboot`). Open it and confirm the bypass button shows (no Supabase keys yet) and the 4 tabs work. Confirm production still shows the old sidebar.
