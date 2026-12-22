# Reboot Step 2 — Library v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The team's Shared Drive assets (B-roll, Music, SFX, Backgrounds, Lower thirds, Templates) and Pexels/Pixabay stock become browsable, filterable and usable from the app's Library tab. Sign-in opens to any Google account or magic link while the team gate is built but switched off. The 7 Step 1 minors are fixed.

**Architecture:**
- A local Node script indexes the Shared Drive into one Google Sheet, running as the user's own account. It keeps hand-edited tags and makes 3 s hover previews with ffmpeg.
- The browser reads that sheet as CSV with each user's own Drive read-only token. That token comes from a full-page redirect "Connect Drive" through Supabase. The parsed index is cached in IndexedDB.
- **Use** routes each asset into inputs the engine already has: `brolls`, `music` upload, `bg`/`canvas` photo. The one engine change is a user-SFX list mixed in `buildBed`.
- Stock search goes through one Vercel function, so the API keys stay server-side.

**Tech Stack:**
- React 19, TypeScript strict, Vite 8
- Supabase Auth (Google provider + OTP)
- Google Drive v3 REST via `fetch` (no client library)
- idb-keyval
- Vercel functions (`api/`)
- Node 26 + ffmpeg for the local script
- `node --test` with native TS stripping

**Spec:** `docs/superpowers/specs/2026-12-08-reboot-step2-design.md` (master copy: `Documents/Agentix Arena Reboot/03 Agentix Arena Reboot (new)/Step 2 Design — Library v2.md`)

## Global Constraints

- Branch `reboot-step2`, cut from `reboot`. Its own Vercel preview. `main` and production (`agentix-arena-lite.vercel.app`) untouched.
- No new runtime dependencies. The virtual grid is hand-written (no virtual-list library is present).
- Pure logic goes in `src/lib/*.ts` with **no runtime imports**, so `node --test` can load it (`import type` is fine). Tests go in `tests/*.test.ts`.
- Secrets live only in the Vercel environment and `api/`: Pexels and Pixabay keys, the Google desktop client secret. None of them may appear in `src/` or the bundle.
- No Drive file name, link or id is published outside the team's Google accounts.
  - No asset names in the repo, commits, test fixtures or preview screenshots.
  - The Shared Drive id comes from env `VITE_LIBRARY_DRIVE_ID`, with no default in code.
- Sign-in scopes stay `email profile`. `https://www.googleapis.com/auth/drive.readonly` is requested only by **Connect Drive**, through a full-page redirect that returns to `#library`. Never use a pop-up: COOP `same-origin` breaks it.
- `VITE_TEAM_ONLY` defaults to `false`. `supabase/team-only.sql` ships but is not enabled.
- Outsider copy, exactly: "Your Google account can't see the team library."
- Sign-out confirm copy, exactly: "A video is still processing. Sign out anyway?"
- Ready toast copy, exactly: "Your video is ready — Open editor"
- Library tab order: Presets · Captions · B-roll · Music · SFX · Backgrounds · Lower thirds · Templates · Stock.
- Index sheet name "Agentix Library Index". Its columns are, in order: `id, name, tab, folder_path, mime, size, duration_s, width, height, orientation, thumb_id, preview_id, subject, mood, colour, bpm, people, license, updated`.
- Excluded folders: Subtitles, Images Ai model Training. The indexer skips `._*` and `.cfa` junk.
- The render, caption and export engine is unchanged, apart from user SFX in `buildBed`.
- Version `0.8.0-reboot.2`.

## Review Focus

1. **Drive token expires mid-session.** Supabase's `provider_token` lasts about 1 h and is not refreshed. A preview, thumbnail or **Use** then gets a 401. Expected: "Drive connection expired — Reconnect Drive" with a button, never a blank grid or a silent no-op. (Test in Task 6.)
2. **Use with no video open, or while one is processing.** Expected: **Use** is disabled with the reason "Open a video first" or "Wait for this video to finish". It never silently does nothing. (Test in Task 7.)
3. **File names with commas, quotes or line breaks**, and a sheet whose columns were reordered or extended by hand. Expected: the index parses by header name, and every row survives. (Test in Task 4.)
4. **An outsider, or a team account without Shared Drive access.** The sheet search returns zero files, or 403/404. Expected: the exact outsider copy, not an error stack or an empty grid. (Test in Task 6.)
5. **Very large assets.** Template MP4s are 70–180 MB; a long music file may be large. Expected:
   - The download shows progress and can be cancelled.
   - Template ZIPs are only ever "Open in Drive", never downloaded into the app.
   - If IndexedDB refuses to store a blob, **Use** still works and the asset just isn't cached.

   (Test in Task 6.)

---

### Task 1: Part A — routing and ready-toast fixes (minors 5, 6)

**Files:**
- Modify: `src/lib/route.ts`, `src/App.tsx`, `src/views/More.tsx`
- Test: `tests/route.test.ts`

**Interfaces:**
- Produces:
  - `stageTab(stage: string, tab: Tab): Tab | null` (changed rule)
  - `readyNotice(prev: string, next: string, tab: Tab): boolean`
  - `canonicalHash(hash: string): string`

- [ ] **Step 1: Write the failing tests** in `tests/route.test.ts`. Replace the old `stageTab` expectations that conflict with these:

```ts
test('stageTab: processing finished while on Library stays on Library', () => {
  assert.equal(stageTab('editor', 'library'), null);
  assert.equal(stageTab('editor', 'more'), null);
  assert.equal(stageTab('working', 'projects'), 'editor');
  assert.equal(stageTab('drop', 'editor'), 'projects');
  assert.equal(stageTab('drop', 'library'), null);
});
test('readyNotice only on working → editor away from the editor', () => {
  assert.equal(readyNotice('working', 'editor', 'library'), true);
  assert.equal(readyNotice('working', 'editor', 'editor'), false);
  assert.equal(readyNotice('drop', 'editor', 'library'), false);
});
test('canonicalHash rewrites legacy and unknown hashes', () => {
  assert.equal(canonicalHash('#create'), '#projects');
  assert.equal(canonicalHash('#pro'), '#more/plan');
  assert.equal(canonicalHash('#more/help'), '#more/help');
});
```

- [ ] **Step 2: Run it.** `npm test` → FAIL: `readyNotice` / `canonicalHash` are not exported, and the `stageTab('editor','library')` assertion fails.
- [ ] **Step 3: Implement the rules.**
  - `stageTab`: on `drop` → `'projects'` if the tab is editor, else `null`. Any other stage → `null` if the tab is `library` or `more`, else `'editor'`.
  - `readyNotice`: `prev === 'working' && next === 'editor' && tab !== 'editor'`.
  - `canonicalHash`: `routeHash` of `parseRoute`.
- [ ] **Step 4: Wire it in the app.**
  - `App.tsx` `onStage`: keep `prevStage` in a ref. When `readyNotice` is true, `toast('Your video is ready — Open editor')`. The toast gets an "Open editor" button that calls `go('editor')`: give the toast an optional action `{label, run}` and render it as a `.btn-sm`.
  - The `hashchange` handler: if `location.hash !== canonicalHash(location.hash)`, `history.replaceState` to the canonical hash.
  - `More.tsx`: each nav `<a>` gets `onClick={(e) => { e.preventDefault(); go(...) }}` through a new `go` prop. `onLite` uses `go('projects')` instead of assigning `location.hash`.
- [ ] **Step 5: Verify.** `npm test` → all pass. Then `npm run typecheck` → no errors.
- [ ] **Step 6: Commit** `fix(shell): stay on Library when processing ends, ready toast, canonical hashes`.

### Task 2: Part A — timeline click, refocus, buttons (minors 3, 4, 7)

**Files:**
- Modify: `src/lib/timeline.ts`, `src/views/Player.tsx:171-240`, `src/views/editor/ShotsPanel.tsx:30-44`, `src/views/Create.tsx:95,575,787`
- Test: `tests/timeline.test.ts`

**Interfaces:**
- Produces:
  - `CLICK_SLOP = 4`
  - `movedPast(downX: number, x: number): boolean` (true when `|x − downX| > CLICK_SLOP`)
  - `blockLabel(b: TlBlock): string` (returns `"{name} · {kw}"`, or just `name` when `kw` is empty)
  - ShotsPanel prop `focus?: { key: string; n: number }`

- [ ] **Step 1: Write the failing tests.**
  - `movedPast(100, 104) === false`
  - `movedPast(100, 105) === true`
  - `movedPast(100, 95) === true`
  - `blockLabel` of a block `{name:'Split', kw:'growth'}` → `'Split · growth'`
  - `blockLabel` with `kw:''` → `'Split'`
- [ ] **Step 2: Run.** `npm test` → FAIL (not exported).
- [ ] **Step 3: Implement both in `timeline.ts`.**
- [ ] **Step 4: Player changes.**
  - A `moved` ref is reset on pointer down and set in `onPointerMove` when `movedPast(downX, e.clientX)`.
  - `onPointerUp` calls `onShot` only when `!moved`.
  - Each `.tl-blk` span becomes `<button type="button" aria-label={blockLabel(b)} title={blockLabel(b)}>`. Keyboard Enter/Space → `onShot(b.key)`. Its `onPointerDown` must not start the scrub's pointer capture twice: the button sits inside the scrub, so stop propagation only for keyboard events.
  - Style: buttons reset in CSS (`.tl-blk button{all:unset;…}` plus keep the existing look, `:focus-visible` outline).
- [ ] **Step 5: Refocus on every click.**
  - Create keeps `focusShot` as `{key, n}`, and increments `n` on every `onShot`.
  - The ShotsPanel effect depends on `[focus?.key, focus?.n]` and uses `scrollIntoView({ block: 'nearest', behavior: 'smooth' })`.
- [ ] **Step 6: Verify.**
  - `npm test` → pass. `npm run typecheck` → clean.
  - Browser (dev server `npx vite --port 5174 --strictPort`, test clip trick):
    - A drag across the timeline does not open Shots.
    - Clicking the same block twice scrolls twice.
    - Tab to a block, press Enter → Shots opens on it.
- [ ] **Step 7: Commit** `fix(timeline): drag vs click flag, re-click refocus, blocks are buttons`.

### Task 3: Part A minors 1–2 + Part B open sign-in + Part C setup guide

**Files:**
- Modify: `src/lib/team.ts`, `src/lib/auth.ts`, `src/lib/route.ts`, `src/App.tsx`, `src/views/Create.tsx` (new `onBusy` prop), `src/views/pro/ProLogin.tsx`, `src/styles.css`
- Create: `supabase/team-only.sql`, `docs/setup-supabase-google.md`, `.env.example`
- Test: `tests/team.test.ts`, `tests/route.test.ts`

**Interfaces:**
- Produces:
  - `signInAllowed(email: string, teamOnly: boolean, domains: string[], invites: string[]): boolean` (true when `!teamOnly`, otherwise `isTeamEmail`)
  - `bypassAllowed(configured: boolean, vercelEnv: string | undefined): boolean` (`!configured && vercelEnv !== 'production'`)
  - `flagOn(v: string | undefined): boolean` (true only for `'true'` or `'1'`, case-insensitive)
  - `signOutNeedsConfirm(stage: string, exporting: boolean): boolean` (`stage === 'working' || exporting`)
  - Create prop `onBusy?: (exporting: boolean) => void`

- [ ] **Step 1: Write the failing tests.**
  - `signInAllowed('a@gmail.com', false, ['ugenticai.com'], [])` → true. With `teamOnly` true → false.
  - `bypassAllowed(false, 'preview')` → true. `bypassAllowed(false, 'production')` → false. `bypassAllowed(true, 'preview')` → false. `bypassAllowed(false, undefined)` → true (local dev).
  - `flagOn('TRUE')` → true. `flagOn('false')`, `flagOn(undefined)`, `flagOn('yes')` → false.
  - `signOutNeedsConfirm('working', false)` → true. `('editor', true)` → true. `('editor', false)` → false.
- [ ] **Step 2: Run.** `npm test` → FAIL (not exported).
- [ ] **Step 3: Implement the four functions** (`team.ts` holds the first three, `route.ts` the last).
- [ ] **Step 4: Rewire `auth.ts`.**
  - `TEAM_ONLY = flagOn(import.meta.env.VITE_TEAM_ONLY)`.
  - `isAllowed` → `signInAllowed(email, TEAM_ONLY, DOMAINS, INVITES)`.
  - `previewBypassAllowed` → `bypassAllowed(authConfigured, import.meta.env.VITE_VERCEL_ENV)`.
  - Delete `PRODUCTION_HOST`.
  - The `signInEmail` refusal copy is only reachable when `TEAM_ONLY` is on.
  - `ProLogin` copy: when not team-only, "Sign in with Google or get an email link." No domain list.
- [ ] **Step 5: Sign-out confirm and login overlay (minor 1).**
  - Create calls `onBusy(exp.running)` whenever `exp.running` changes.
  - `logout`: if `signOutNeedsConfirm(stage, exporting)` and `!confirm('A video is still processing. Sign out anyway?')`, return.
  - Once the app shell has mounted, `!user` renders `<ProLogin>` inside a fixed full-screen `.login-over` layer *over* the still-mounted shell, instead of replacing it. Before the first mount, it still replaces it.
- [ ] **Step 6: Write `supabase/team-only.sql`.**
  - A `public.team_only_before_user_created(event jsonb) returns jsonb` function for Supabase's "Before User Created" auth hook.
  - It allows emails ending `@ugenticai.com` or `@soaringmedia.in`, or present in a `public.team_invites(email text primary key)` table.
  - Otherwise it returns `{"error": {"http_code": 403, "message": "This app is for the Agentix team."}}`.
  - Grants: execute to `supabase_auth_admin`, revoke from `authenticated, anon, public`.
  - Header comment: "Not enabled. To turn team-only on: set VITE_TEAM_ONLY=true in Vercel AND enable this hook in Supabase → Authentication → Hooks."
- [ ] **Step 7: Write `docs/setup-supabase-google.md`.**
  - The 6 steps from the spec's Part C, in plain words, with the exact redirect URLs:
    - `https://agentix-arena-lite-git-reboot-step2-soaring-media.vercel.app/**`
    - `http://localhost:5174/**`
    - `https://agentix-arena-lite.vercel.app/**`
  - The consent screen: External, In production, not verified; scopes `email`, `profile`, plus `drive.readonly`, which is requested later.
  - Step 6: the Admin console Trusted marking for both domains.
  - Env vars go into Vercel **Preview only**:
    - `VITE_SUPABASE_URL`
    - `VITE_SUPABASE_ANON_KEY`
    - `VITE_LIBRARY_DRIVE_ID`
    - `PEXELS_API_KEY`
    - `PIXABAY_API_KEY`
  - A "Turn team-only on later" section.
  - `.env.example` lists every env var above plus `VITE_TEAM_ONLY=false`, with empty values.
- [ ] **Step 8: Verify.**
  - `npm test` → pass. `npm run typecheck` → clean.
  - Browser (no keys locally): the bypass still shows.
  - Start a processing job, press Sign out → the confirm appears. Cancel keeps the job running.
- [ ] **Step 9: Commit** `feat(auth): open sign-in behind VITE_TEAM_ONLY, safe sign-out, env-based bypass, setup guide`.

### Task 4: Library index model — CSV, rows, filters

**Files:**
- Create: `src/lib/libindex.ts`
- Test: `tests/libindex.test.ts`

**Interfaces:**
- Produces:
  - `type LibTab = 'broll' | 'music' | 'sfx' | 'backgrounds' | 'lower' | 'templates'`
  - `const LIB_TABS: { id: LibTab; name: string }[]`, in the spec's order: B-roll, Music, SFX, Backgrounds, Lower thirds, Templates
  - `const INDEX_COLUMNS: readonly string[]` (the 19 columns, in order)
  - `interface LibRow` — one field per column:
    - numbers: `size`, `duration_s`, `width`, `height`, `bpm` (`number | null`)
    - `orientation: 'portrait' | 'landscape' | 'square' | ''`
    - `people: boolean | null`
    - `tab: LibTab`
    - everything else is a `string`
  - `parseCsv(text: string): string[][]` (RFC 4180: quoted fields, `""` escapes, CRLF or LF, line breaks inside quotes)
  - `rowsFromCsv(text: string): LibRow[]` (maps by header name, ignores unknown columns, missing columns → empty/null, drops rows with no `id` or an unknown `tab`)
  - `interface LibQuery { tab: LibTab; text?: string; mood?: string; subject?: string; orientation?: string; minS?: number; maxS?: number; minBpm?: number; maxBpm?: number }`
  - `filterRows(rows: LibRow[], q: LibQuery): LibRow[]` (text matches name, subject or folder_path, case-insensitive, all words must match; empty filters ignored; order kept)
  - `facets(rows: LibRow[], tab: LibTab): { mood: string[]; subject: string[]; orientation: string[] }` (distinct non-empty values, most frequent first, top 12 each). A `subject` cell may hold several words separated by `;`; each counts on its own.
- [ ] **Step 1: Write the failing tests.**
  - `parseCsv('a,"b,c","d ""q"""\r\n1,"x\ny",3')` → `[['a','b,c','d "q"'],['1','x\ny','3']]`
  - `rowsFromCsv` with header `name,id,tab,extra,bpm` (reordered, an extra column, most columns missing) and the row `"Clip, one",X1,broll,zz,` → one row: `id 'X1'`, `name 'Clip, one'`, `bpm null`, `mood ''`
  - A row with `tab` `subtitles` → dropped
  - `filterRows` with `{tab:'broll', text:'city night'}` matches the row whose subject is `city;night` and skips the one with only `city`
  - `{minS:2,maxS:10}` keeps 5 s and drops 12 s
  - The `orientation:'portrait'` filter works
  - `facets` counts `city;night` + `city` → subject `['city','night']`
- [ ] **Step 2: Run.** `npm test` → FAIL (module missing).
- [ ] **Step 3: Implement `libindex.ts`.**
- [ ] **Step 4: Verify.** `npm test` → pass.
- [ ] **Step 5: Commit** `feat(library): index CSV parser, rows and filters`.

### Task 5: Refresh rules + `scripts/refresh-library.mjs`

**Files:**
- Create: `src/lib/librefresh.ts`, `scripts/refresh-library.mjs`, `scripts/README-library.md`
- Modify: `.gitignore` (add `.agentix/`)
- Test: `tests/librefresh.test.ts`

**Interfaces:**
- Consumes: `LibRow`, `INDEX_COLUMNS`, `LibTab`, `rowsFromCsv` from Task 4
- Produces:
  - `FOLDER_TABS: Record<string, LibTab>`, the top-level folder → tab map:
    - `'B-Rolls'` → `broll`
    - `'SFX'` → `sfx`
    - `'Background Audio'` → `music`
    - `'Static Images for Green Screen swap'` → `backgrounds`
    - `'Lower Third'` → `lower`
    - `'Video Templates'` → `templates`
  - `tabOf(folderPath: string): LibTab | null` (matches the first path segment, ignoring a trailing ` (N)` count in the folder name; null for anything else)
  - `isJunk(name: string): boolean` (`._` prefix, `.cfa` suffix, `.DS_Store`)
  - `orientationOf(w: number | null, h: number | null): LibRow['orientation']` (within 5 % → `square`)
  - `subjectOf(name: string, folderPath: string): string` (lower-case words of 3+ letters from the name without its extension and from the sub-folders below the tab folder, `;`-joined, de-duplicated; drops numbers, `final`, `copy`, `edit`, resolution tokens like `1080p`/`4k`, and codec tokens)
  - `TAG_COLUMNS = ['subject','mood','colour','bpm','people','license']`
  - `mergeRows(old: LibRow[], fresh: LibRow[]): LibRow[]` (output follows fresh order; for a fresh row whose `id` is in old, every TAG_COLUMNS cell that is non-empty in old is kept from old; rows gone from Drive are dropped; `preview_id` is kept from old when fresh has none)
  - `toCsv(rows: LibRow[]): string` (header = INDEX_COLUMNS; round-trips through `rowsFromCsv`)
  - `estimateBpm(mono: Float32Array, sr: number): number | null` (onset-energy autocorrelation over 60–180 BPM, rounded; null under 4 s of audio)
- [ ] **Step 1: Write the failing tests.**
  - `tabOf('B-Rolls (1660)/City')` → `'broll'`
  - `tabOf('Subtitles (625)')` → null
  - `isJunk('._clip.mp4')` → true
  - `orientationOf(1080,1920)` → `'portrait'`, `(1000,1030)` → `'square'`
  - `subjectOf('City_Night_4K_final.mp4','B-Rolls/Urban')` → `'city;night;urban'`
  - `mergeRows`: old row `X1` has `mood 'calm'` and `subject 'hand'`; fresh `X1` has `mood ''` and `subject 'auto'` → merged `mood 'calm'`, `subject 'hand'`. A fresh-only row is added; an old-only row is gone.
  - `rowsFromCsv(toCsv(rows))` deep-equals `rows` for a row whose name contains a comma and a quote
  - `estimateBpm` on a synthetic 10 s click track at 120 BPM (sr 11025) → within ±2 of 120; on 2 s of audio → null
- [ ] **Step 2: Run.** `npm test` → FAIL.
- [ ] **Step 3: Implement `librefresh.ts`.**
- [ ] **Step 4: Write `scripts/refresh-library.mjs`** (Node 26, no dependencies; imports `../src/lib/librefresh.ts` and `../src/lib/libindex.ts` directly through type stripping). Modes:
  - **Auth.** A desktop OAuth client. The client id/secret are read from `.agentix/oauth-client.json`, which the user downloads from Google Cloud and which is git-ignored.
    - Loopback redirect on `http://127.0.0.1:<random port>` with PKCE.
    - Scope `https://www.googleapis.com/auth/drive`.
    - The refresh token is cached in `.agentix/token.json`.
  - **Default run (index).**
    1. List the drive (`--drive <id>`, or `VITE_LIBRARY_DRIVE_ID` from `.env.local`) recursively with `corpora=drive&includeItemsFromAllDrives=true&supportsAllDrives=true`, fields `id,name,mimeType,size,parents,modifiedTime,videoMediaMetadata,imageMediaMetadata,thumbnailLink`.
    2. Build fresh rows. Use `thumb_id` = id. `license` is empty except for files in `_topup` (Task 10).
    3. Find or create the Google Sheet "Agentix Library Index" in the drive root and export its current CSV.
    4. `mergeRows`.
    5. Write it back: `PATCH upload/drive/v3/files/<sheetId>?uploadType=media` with `text/csv`, which replaces the sheet's contents.
    6. Print the counts per tab and how many tags were kept.
  - **`--previews`.** For rows in `broll`, `lower`, and the `templates` MP4s with no `preview_id`:
    1. Download to a temp dir.
    2. `ffmpeg -ss 1 -t 3 -i in -an -vf "scale=-2:360" -c:v libx264 -crf 30 -preset veryfast -movflags +faststart out.mp4`.
    3. Upload to the `_previews` folder (create it if missing).
    4. Set `preview_id`, delete the temp file.
    5. Resumable: write the sheet every 50 files.
  - **`--colour`.** Fetch each thumbnail, run `ffmpeg -i thumb -vf scale=1:1 -f rawvideo -pix_fmt rgb24 -`, and map the RGB value to one of these names (nearest hue/lightness): red, orange, yellow, green, teal, blue, purple, pink, brown, black, white, grey.
  - **`--bpm`.** For `music` rows without a bpm: `ffmpeg -t 60 -ac 1 -ar 11025 -f f32le -`, then `estimateBpm`.
  - **`--export-thumbs <dir>`** writes `<id>.jpg` thumbnails for rows with an empty `mood` or `people`, for Claude to view.
  - **`--apply-tags <file.csv>`** (columns `id,mood,people`) fills only empty cells.
  - `scripts/README-library.md` documents the one-time client setup and each mode in 6 lines.
- [ ] **Step 5: Verify.**
  - `npm test` → pass.
  - `node scripts/refresh-library.mjs --help` prints the modes without touching the network.
  - The real first run happens once the user has placed `oauth-client.json`. Counts must roughly match the spec table: B-roll ~1,660, SFX ~3,797, Music 22, Backgrounds 125, Lower thirds 144, Templates 115.
  - Then hand-edit one `mood` cell, re-run, and confirm it is kept.
- [ ] **Step 6: Commit** `feat(library): refresh rules and local Drive indexer script`.

### Task 6: Drive client in the browser — connect, index, blobs, errors

**Files:**
- Create: `src/lib/drivecore.ts` (pure), `src/lib/drive.ts` (browser)
- Modify: `src/lib/auth.ts` (export `connectDrive`)
- Test: `tests/drivecore.test.ts`

**Interfaces:**
- Consumes: `rowsFromCsv`, `LibRow` (Task 4); `sb()` from auth
- Produces (pure, `drivecore.ts`):
  - `type DriveState = 'disconnected' | 'expired' | 'outsider' | 'ok' | 'error'`
  - `stateFromStatus(status: number, sheetFound: boolean): DriveState`:
    - 401 → `expired`
    - 403/404 → `outsider`
    - 200 with no sheet → `outsider`
    - 200 with the sheet → `ok`
    - anything else → `error`
  - `DRIVE_COPY: Record<DriveState, string>`:
    - `outsider` = "Your Google account can't see the team library."
    - `expired` = "Drive connection expired — Reconnect Drive"
    - `disconnected` = "Connect Google Drive to see the team library."
    - `error` = "Couldn't reach Google Drive. Try again."
  - `cacheFresh(cached: { modifiedTime: string } | undefined, modifiedTime: string): boolean`
  - `shouldCache(bytes: number): boolean` (≤ 200 MB)
  - `tokenValid(t: { token: string; exp: number } | null, now: number): boolean` (requires a 60 s margin)
- Produces (browser, `drive.ts`):
  - `connectDrive(): Promise<void>`: `signInWithOAuth({ provider: 'google', options: { scopes: 'https://www.googleapis.com/auth/drive.readonly', redirectTo: origin + path + '#library', queryParams: { prompt: 'consent', include_granted_scopes: 'true' } } })`
  - `driveToken(): string | null`: reads `session.provider_token` on return and stores `{token, exp: now + 55 min}` in sessionStorage `aal.drive`
  - `loadIndex(): Promise<{ state: DriveState; rows: LibRow[] }>`:
    1. Find the sheet by name in `VITE_LIBRARY_DRIVE_ID`.
    2. Compare `modifiedTime` with the idb-keyval cache `lib.index`.
    3. If stale, `files/<id>/export?mimeType=text/csv` → `rowsFromCsv`.
  - `fetchAsset(id: string, o: { signal?: AbortSignal; onProgress?: (p: number) => void; range?: number }): Promise<Blob>`:
    - `alt=media&supportsAllDrives=true`, streamed for progress
    - checks the idb-keyval cache `lib.asset.<id>` first
    - stores the blob only if `shouldCache`, inside try/catch (a quota failure is ignored)
    - `range` sends `Range: bytes=0-<range>` and is never cached
  - `thumb(id: string): Promise<string>`: an object URL. Fetches `files/<id>?fields=thumbnailLink` with the token, then the image as a blob with the token; caches it in `lib.thumb.<id>`; at most 6 run at once (a simple queue)
  - Every call maps a non-2xx response through `stateFromStatus` and throws a `DriveError { state }`
- [ ] **Step 1: Write the failing tests.**
  - The `stateFromStatus` cases: 401, 403, 404, 200 without the sheet, 200 with it, 500
  - `DRIVE_COPY.outsider` equals the exact outsider copy
  - `cacheFresh(undefined,'x')` → false; `({modifiedTime:'a'},'a')` → true
  - `shouldCache(150e6)` → true; `shouldCache(250e6)` → false
  - `tokenValid({token:'t',exp:1000_000},1000_000-30_000)` → false (inside the margin)
- [ ] **Step 2: Run.** `npm test` → FAIL.
- [ ] **Step 3: Implement `drivecore.ts`, then `drive.ts`.**
  - Ruling for the spec's open question on thumbnails: always fetch them with the token as blobs. That sidesteps COEP `credentialless` and Shared Drive cookie rules.
- [ ] **Step 4: Verify.**
  - `npm test` → pass. `npm run typecheck` → clean.
  - Real-Drive checks happen in Task 11 (they need keys).
- [ ] **Step 5: Commit** `feat(library): Drive connect, cached index, asset and thumbnail fetch`.

### Task 7: Use routing + user SFX in the sound bed

**Files:**
- Create: `src/lib/libuse.ts`
- Modify: `src/lib/sound.ts` (`soundOn`, `buildBed`), `src/lib/db.ts` (Project gets `userSfx?: UserSfx[]`), `src/views/Create.tsx`, `src/views/editor/SoundPanel.tsx`
- Test: `tests/libuse.test.ts`, `tests/sound-user.test.ts`

**Interfaces:**
- Consumes: `LibTab` (Task 4)
- Produces:
  - `type UseAction = 'broll' | 'music' | 'sfx' | 'bg' | 'canvas' | 'download' | 'open'`
  - `useAction(tab: LibTab | 'stock', greenOn: boolean): UseAction`:
    - `broll` and `stock` → `broll`
    - `music` → `music`
    - `sfx` → `sfx`
    - `backgrounds` → `bg` when `greenOn`, else `canvas`
    - `lower` → `download`
    - `templates` → `open`
  - `useBlocked(stage: string): string | null`:
    - `drop` → "Open a video first"
    - `working` → "Wait for this video to finish"
    - else null
  - `interface UserSfx { id: string; name: string; blob: Blob; t: number }`
  - `userSfxTimes(list: { t: number }[], duration: number): number[]` (sorted; keeps `0 ≤ t ≤ duration − 0.05`)
  - `soundOn(s, userSfxCount = 0)` (true also when `userSfxCount > 0`)
  - `buildBed(edit, s, o: { sr; group; upload?; user?: { t: number; buf: AudioBuffer }[] })`:
    - user SFX are mixed after the built-in events with the same `fxVol` and duck rule
    - anchor 0 and level 1, after peak-normalising to −6 dBFS like `renderSfx`
    - the mixing loop is extracted into `addAt(L, R, buf, start, g)` and used by both
  - Create prop `useSignal?: { n: number; row: LibRowLike; blob: Blob; shot?: string }` with `LibRowLike = { id: string; name: string; tab: LibTab | 'stock' }`
  - Create callback `onUsed?: (msg: string) => void`
- [ ] **Step 1: Write the failing tests.**
  - The `useAction` table, all rows. `useAction('backgrounds', true)` → `'bg'`, and `false` → `'canvas'`.
  - `useBlocked` for drop, working and editor.
  - `userSfxTimes([{t:5},{t:1},{t:99}], 10)` → `[1,5]`.
  - `soundOn({...SOUND_DEFAULT, music:'off', sfx:[]}, 1)` → true, and with `0` → false (`sound.ts` has only type imports, so the test can import it).
- [ ] **Step 2: Run.** `npm test` → FAIL.
- [ ] **Step 3: Implement `libuse.ts` and the `sound.ts` changes.**
- [ ] **Step 4: Handle `useSignal` in Create.** `greenOn` = `project.screen.on`. An effect on `useSignal.n`:
  - `broll`:
    1. `addBroll([new File([blob], name)])`.
    2. Set the shot edit `broll: { id: <new asset id>, mode: 'full' }` on `shot` if given, else on the shot at the playhead (`shotAt(edit.shots, now)`).
    3. `onUsed('B-roll added to shot N')`.
  - `music`: `pickMusic(file)` → "Music set".
  - `sfx`:
    1. Append `{id: row.id, name, blob, t: now}` to `project.userSfx`.
    2. "Sound effect added at m:ss".
    3. SoundPanel lists the user SFX with a remove button.
    4. The bed effects pass `user` (decoded with `decodeMusic`) to all 3 `buildBed` calls (Create.tsx:264, 371, 387).
  - `bg`: the existing photo-background setter (Create.tsx:418), fed the file.
  - `canvas`: `pickCanvasPhoto(file)`.
  - `addBroll` must return the new asset ids. Change its return type and update its callers.
- [ ] **Step 5: Verify.**
  - `npm test` → pass. `npm run typecheck` → clean.
  - Browser: with a local file standing in for a Drive blob (temporarily call the `useSignal` path from the console), check each action changes the preview, and an exported MP4 carries B-roll, music, the user SFX and the background photo.
- [ ] **Step 6: Commit** `feat(library): Use routing into B-roll, music, user SFX and backgrounds`.

### Task 8: Library v2 screen

**Files:**
- Create: `src/lib/vgrid.ts`, `src/views/library/DriveTab.tsx`, `src/views/library/AssetDetail.tsx`
- Modify: `src/views/Library.tsx`, `src/App.tsx`, `src/views/editor/ShotsPanel.tsx` (add "Pick from Library"), `src/styles.css`
- Test: `tests/vgrid.test.ts`

**Interfaces:**
- Consumes: Tasks 4, 6, 7 (`filterRows`, `facets`, `LIB_TABS`, `loadIndex`, `thumb`, `fetchAsset`, `connectDrive`, `DRIVE_COPY`, `useAction`, `useBlocked`)
- Produces:
  - `visibleRange(scrollTop: number, viewH: number, rowH: number, cols: number, n: number, overscan = 2): { from: number; to: number; padTop: number; padBottom: number }` (item indices `[from, to)`)
  - Library props: `stage: string`, `pick?: { shot: string } | null`, `onUse(row, blob, shot?)`
  - ShotsPanel prop `onPick?: (shotKey: string) => void`
- [ ] **Step 1: Write the failing tests.**
  - Rule: first row = `max(0, floor(scrollTop/rowH) − overscan)`, last row = `min(totalRows, ceil((scrollTop+viewH)/rowH) + overscan)`; `from`/`to` = rows × cols (capped at n); pads = hidden rows × rowH.
  - `visibleRange(0, 600, 200, 4, 100)` → `{from 0, to 20, padTop 0, padBottom 4000}`
  - `visibleRange(2000, 600, 200, 4, 100)` → `{from 32, to 60, padTop 1600, padBottom 2000}`
  - `visibleRange(0, 600, 200, 4, 3)` → `{from 0, to 3, padTop 0, padBottom 0}`
- [ ] **Step 2: Run.** `npm test` → FAIL.
- [ ] **Step 3: Implement `vgrid.ts`.**
- [ ] **Step 4: Build the screen.**
  - **Tab bar:** Presets and Captions are unchanged; then the six `LIB_TABS`, then Stock (Task 9 fills it).
  - **`DriveTab`:**
    - On mount, `loadIndex()`. It must not block: show the cached rows immediately and refresh in the background. The editor never waits on it.
    - States:
      - `disconnected` → "Connect Drive" button
      - `expired` → the copy plus a Reconnect button
      - `outsider` / `error` → `DRIVE_COPY`
    - Filter chips come from `facets`: mood, subject, orientation. There is a length range and, on Music, a BPM range. One search box.
    - The grid is virtualised with `visibleRange`; cells are 16:9 or 1:1 thumbs plus a name line.
    - Hover (250 ms delay), video tabs: `fetchAsset(preview_id)` into a muted looping `<video>`. Rows without a `preview_id` show the thumbnail only.
    - Hover, Music/SFX: `fetchAsset(id, { range: 512_000 })`, played for 3 s.
    - Leaving cancels the hover through `AbortController`.
  - **`AssetDetail`:**
    - Shows the tags, size and duration.
    - "Open in Drive" (`https://drive.google.com/file/d/<id>/view`, new tab).
    - The **Use** button is labelled by `useAction`: "Use on shot" / "Set as music" / "Add at playhead" / "Use as background".
      - Disabled with the `useBlocked` reason as its title and visible hint.
      - For `download`, it is "Download"; for `open`, "Open in Drive".
    - Download progress bar plus Cancel.
    - After **Use**:
      - With a `pick`: `go('editor')`.
      - Otherwise: stay, and show the toast from `onUsed` with an "Open editor" action.
  - **App:** keeps `useSignal` (counter) and `pick` state.
    - ShotsPanel "Pick from Library" → `setPick({shot}); go('library')`, with Library opening on B-roll.
    - Leaving Library clears `pick`.
- [ ] **Step 5: Verify.**
  - `npm test` → pass. `npm run typecheck` → clean. `npm run build` → succeeds.
  - Browser without keys: Library shows the `disconnected` state, and Presets/Captions still work.
- [ ] **Step 6: Commit** `feat(library): Library v2 tabs, filters, virtual grid, previews, detail and Use`.

### Task 9: Stock tab — Pexels + Pixabay via a Vercel function

**Files:**
- Create: `src/lib/stock.ts` (pure), `api/stock.ts`, `src/views/library/StockTab.tsx`
- Modify: `src/views/Library.tsx` (Vite dev does not serve `api/`; stock is checked on the preview)
- Test: `tests/stock.test.ts`

**Interfaces:**
- Produces:
  - `interface StockItem { src: 'pexels' | 'pixabay'; id: string; thumb: string; dur: number; w: number; h: number; file: string; page: string; author: string }`
  - `normPexels(json: unknown): StockItem[]` (from `/videos/search`: picks the smallest `video_files` entry with height ≥ 720, else the largest)
  - `normPixabay(json: unknown): StockItem[]` (from `/api/videos/`: `videos.medium`, else `small`)
  - `interleave(a: StockItem[], b: StockItem[]): StockItem[]`
  - `STOCK_HOSTS = ['videos.pexels.com', 'cdn.pixabay.com', 'player.vimeo.com']`
  - `stockUrlAllowed(u: string): boolean` (https and a host in `STOCK_HOSTS`)
  - `api/stock.ts`: `GET /api/stock?q=&orientation=portrait|landscape|` → `{ items: StockItem[] }`
    - calls both providers in parallel with `process.env.PEXELS_API_KEY` / `PIXABAY_API_KEY`
    - per-page 20
    - a provider that fails or has no key is skipped
    - 400 when `q` is empty or longer than 100 chars
    - `Cache-Control: s-maxage=3600`
- [ ] **Step 1: Write the failing tests.**
  - `normPexels` on a minimal fixture (2 videos, invented ids/URLs, no real names) picks the 720p file
  - `normPixabay` picks `medium`
  - `interleave([a1,a2],[b1])` → `[a1,b1,a2]`
  - `stockUrlAllowed('https://cdn.pixabay.com/x.mp4')` → true
  - `stockUrlAllowed('http://cdn.pixabay.com/x')` → false
  - `stockUrlAllowed('https://evil.com/x')` → false
  - `normPexels(null)` → `[]`
- [ ] **Step 2: Run.** `npm test` → FAIL.
- [ ] **Step 3: Implement `stock.ts` and `api/stock.ts`.** The function imports the pure helpers from `../src/lib/stock.ts`.
- [ ] **Step 4: Build `StockTab`.**
  - Search box plus an orientation chip. Results go in the same virtual grid, with a source badge (Pexels / Pixabay) and an author line.
  - Hover plays the file at low resolution.
  - **Use:**
    1. Refuse unless `stockUrlAllowed(file)`.
    2. Browser `fetch(file)` with progress.
    3. `onUse({ id: 'stock:'+src+':'+id, name, tab:'stock' }, blob)`.
    4. If the fetch is blocked by CORS: "This clip can't be downloaded here — Open on {Pexels|Pixabay}", linking `page`. Ledger it as a finding.
- [ ] **Step 5: Verify.**
  - `npm test` → pass. `npm run typecheck` → clean. `npm run build` → succeeds.
  - The live check happens on the preview in Task 11.
- [ ] **Step 6: Commit** `feat(library): Stock tab with Pexels and Pixabay through api/stock`.

### Task 10: Part F — music and SFX top-up shortlist

**Files:**
- Create (master folder, not the repo): `Documents/Agentix Arena Reboot/03 Agentix Arena Reboot (new)/Music top-up shortlist.md`

- [ ] **Step 1: Research.**
  - 60 music tracks: 5 moods (calm, upbeat, inspiring, dramatic, playful) × 3 BPM bands (<90, 90–120, >120) × 4 each.
  - ~30 SFX: whoosh, riser, impact, click/UI, pop, transition, ambience.
  - Source them only from catalogues whose licence allows commercial client work on any platform with no credit required (for example the Pixabay Content License). Check each track's own licence page.
- [ ] **Step 2: Write the shortlist.** One table per mood plus one for SFX. Columns: title, artist, source link, licence + licence link, length, BPM band.
  - At the top: the licence rule, the count, and "Nothing is downloaded until you approve."
- [ ] **Step 3: Verify.** Count 60 music rows + ≥25 SFX rows. Every row has a licence link. No YouTube-Audio-Library-only or credit-required track.
- [ ] **Step 4:** The file lives outside the repo (no commit). Ledger "shortlist written, waiting for approval".
  - Downloads into `Background Audio/_topup/` plus `--apply-tags`/`license` fill are a separate follow-up after the user approves.

### Task 11: Version, preview, end-to-end check

**Files:**
- Modify: `src/lib/version.ts`, `package.json`, `package-lock.json`, `README.md` (Library section, 5 lines)

- [ ] **Step 1: Version.**
  - `VERSION = '0.8.0-reboot.2'`, `RELEASED = '8 Dec 2026'`.
  - `WHATS_NEW` (4 lines): Library v2 from Drive; Stock; open sign-in for testing; timeline and shell fixes.
  - Bump the package files with `npm version 0.8.0-reboot.2 --no-git-tag-version`.
- [ ] **Step 2: Verify locally.** `npm test` → all pass (25 old + new). `npm run typecheck` → clean. `npm run build` → succeeds.
- [ ] **Step 3: Commit** `chore: v0.8.0-reboot.2`, then push the branch (`git push -u origin reboot-step2`) and wait for the Vercel preview to be READY.
- [ ] **Step 4: Preview without keys** (always possible). The bypass works, Library shows "Connect Drive", Presets/Captions work, and production still shows v0.6.1.
- [ ] **Step 5: Preview with keys** (after the user follows `docs/setup-supabase-google.md`). Every item of the spec's "Done means":
  - **Accounts.** A personal Gmail signs in → Library shows the exact outsider copy. A team account → the full library, first load cold < 6 s, cached < 2 s.
  - **Drive assets.** B-roll, Music, SFX and Backgrounds each go from Library → **Use** → an exported MP4 that contains them.
  - **Stock.** Search returns both sources, and a stock clip exports.
  - **Index refresh.** It keeps a hand-edited tag (Task 5, Step 5).
  - **Production** is unchanged.

  Any item that can't run yet (no keys) is reported as **not verified** with the reason.
- [ ] **Step 6:** The final whole-branch review per the executing skill. Then open a PR `reboot-step2 → reboot`, only with the user's OK.
