# Agentix Arena Reboot — Step 2 Design: Library v2

**Date:** 8 Dec 2026 · **Status:** APPROVED by the user, 8 Dec 2026
**Builds on:** Step 1 (branch `reboot`, PR #1, v0.7.0-reboot.1) · **Decisions:** Question Paper 02 (answers in `Question Paper 02 — Answers.md`)

## Why

The user's point 7 calls the asset library "most important". Auto-pick (Step 3) can only choose well from a library that is indexed and tagged. Today the team's assets (~6,500 files) sit in a Shared Drive that the app can't see. Editors leave the app to hunt for B-roll, music and SFX, then upload them by hand.

**Success:** an editor opens Library, filters "B-roll · calm · 9:16", hovers to preview, presses **Use**, and the clip lands on the current shot. Music and SFX work the same way. Nothing is published outside the team's Google accounts.

## What's in the Drive today

The team library folder in the Shared Drive (id kept in VITE_LIBRARY_DRIVE_ID, not in the repo):

| Folder | Files | What the files are | Library tab |
|---|---|---|---|
| B-Rolls | 1,660 | video clips | **B-roll** |
| SFX | 3,797 | audio | **SFX** |
| Background Audio | 22 | music tracks | **Music** |
| Static Images for Green Screen swap | 125 | images | **Backgrounds** |
| Lower Third | 144 | rendered MP4s (no transparent background) | **Lower thirds** |
| Video Templates | 115 | finished example MP4s (70–180 MB) + project ZIPs (0.3–2 GB, for Premiere or After Effects) | **Templates** |
| Subtitles | 625 | not checked yet | not in Step 2 (the user didn't pick it in Paper 01) |
| Images Ai model Training | 1,024 | training images | never shown |

Hidden-file junk (`._*.mp4`, `.cfa`) is skipped by the indexer.

## Goals

- **Part A — tidy Step 1.** Fix the 7 small review issues.
- **Part B — sign-in for testing.** Any Google account or email magic link can sign in. The team-only gate (browser and server) is built but switched off.
- **Part C — Supabase and Google setup guide.** 5 steps. The user creates the projects; Claude writes the guide.
- **Part D — Drive index.** One Google Sheet, built by Claude Code when the user says "refresh library".
- **Part E — Library v2 in the app.** 6 tabs, filter chips, search, thumbnails, hover previews, a Stock tab, and **Use**.
- **Part F — Music top-up.** A 60-track shortlist; the user approves it; Claude downloads and tags the tracks into Drive.

## Non-goals (agreed in Paper 02)

- Auto-pick, custom templates by link or file, copying a reference style, and learning the Pinterest board → **Step 3**. Step 2 only adds tags those features will need.
- **Shots** power-ups, caption editing and drag-to-trim → a later step.
- Desktop app (Tauri) → later (Paper 02, Q15 = B).
- Merging PR #1 → only after Step 2 ships and the Supabase keys are in (Q1).
- No changes to the render, caption or export engine. **Use** feeds the inputs that already exist: `project.brolls`, `project.music` and the background photo.

## Anti-goals (Step 2 fails if any of these happen)

- A file name, link or asset is reachable without a Google account that can already see the Shared Drive.
- The library makes the editor slower to open or blocks it while it loads.
- **Use** silently does nothing, or puts an asset somewhere the export ignores.
- Production (`agentix-arena-lite.vercel.app`) changes.

## Approaches considered (decided in Paper 02)

| How the app reads Drive | Trade-off | Decision |
|---|---|---|
| **Each user's own Google sign-in, Drive read-only** | Nothing public; Drive's own sharing protects assets. Needs the Supabase keys and a Google OAuth app. | **Picked (Q5 = A)** |
| Publish the index sheet as a link | Simple, but names and links are public to anyone with the link | Rejected |
| Copy the index into the app code | Works offline, but lands in a repo that may be public | Rejected |

## Design

### Part A — the 7 small review issues

1. Signing out while processing or exporting asks first: "A video is still processing. Sign out anyway?" The same applies to a `SIGNED_OUT` event: Create stays mounted and the sign-in screen is shown over it.
2. The preview bypass uses `VITE_VERCEL_ENV !== 'production'` instead of one hostname.
3. Timeline click vs. drag: a `moved` flag set in `onPointerMove` (more than 4 px from the down point), checked on pointer up.
4. Clicking the same timeline block again scrolls again (a counter next to the key). Use `block: 'nearest'` so the page doesn't jump.
5. When processing finishes and the user is on Library or More, they stay there and see a toast "Your video is ready — Open editor".
6. More's links use `replaceState`, like the rest of the app. A typed `#create` is rewritten to `#projects`.
7. Timeline blocks become buttons (Tab plus Enter opens the shot), with `aria-label` "{name} · {keyword}".

### Part B — sign-in for testing (Paper 02 Extra + Q16)

- **Who can sign in:** any Google account, or any email by magic link.
- **One switch:** `VITE_TEAM_ONLY`, default `false`.
  - `true` brings back the Step 1 browser check (`isTeamEmail`).
- **Server side:** a Supabase "before user created" hook rejects non-team emails. It is shipped as SQL in `supabase/team-only.sql`, ready but **not enabled**. Turning team-only on = set the env var + enable the hook. The guide says how.
- **Why this is safe while open:** the app stores nothing on a server, and Drive assets are read with each user's own Google token. An outsider who signs in sees an empty library with the message "Your Google account can't see the team library."

### Part C — setup guide (Q2 = A)

Saved as `docs/setup-supabase-google.md`. It covers 5 steps:

1. Create the Supabase project.
2. Turn on the Google provider and email magic link.
3. Create a Google Cloud OAuth client.
4. Add the redirect URLs: preview, `localhost:5174` and production.
5. Paste `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` into Vercel for the Preview environment only.

**Google app setting (my call):**

- **Setting:** user type External, publishing status "In production", app not verified.
  - "Internal" would block non-workspace Google accounts, which the user wants to allow while testing.
  - "Testing" status would block everyone who isn't on a manual list.
- **Cost:** when someone connects Drive, Google shows a "Google hasn't verified this app" screen; they click *Advanced → Go to Agentix Arena*. There is also a 100-user lifetime cap for the Drive permission. That is fine for a team; full verification is weeks of work and not needed now.
- **Sign-in scopes:** only `email profile`. Drive read-only (`drive.readonly`) is asked for **only when the user first opens Library** ("Connect Drive"). Sign-in therefore never shows the warning screen.
- **Admin step (user is the Workspace admin):** the guide adds a step 6: in the Google Admin console (Security → API controls → App access control), mark the OAuth client as **Trusted** for both ugenticai.com and soaringmedia.in, so team accounts are never blocked from giving Drive read-only access.
- **Connect Drive uses a full-page redirect, not a pop-up:** `vercel.json` sends `Cross-Origin-Opener-Policy: same-origin`, which breaks Google's pop-up sign-in. The redirect goes through Supabase with the extra permission and comes back to `#library`.

### Part D — the Drive index (Q6, Q7)

- **The sheet:** "Agentix Library Index", in the Shared Drive root, one row per asset.
- **Columns:** `id`, `name`, `tab`, `folder_path`, `mime`, `size`, `duration_s`, `width`, `height`, `orientation`, `thumb_id`, `preview_id`, `subject`, `mood`, `colour`, `bpm`, `people`, `license`, `updated`.
- **Who runs it:** a local Node script (`scripts/refresh-library.mjs`) signed in as the user's own work account (Content manager or higher on the Shared Drive) through a desktop OAuth client. Claude Code's Drive connector can't move files this size. The Sheet and `_previews` live in the Shared Drive root (user confirmed they can write there).
- **How it's built:** Claude Code runs the script when the user says "refresh library". Steps:
  1. List Drive.
  2. Read file details (Drive's video metadata gives duration, width and height).
  3. Write the rows.
  4. Keep any tags the team edited by hand: match on `id`, and never overwrite a non-empty tag cell.
- **Tags — automatic:**
  - `orientation` and `duration_s`, from Drive's file details
  - `tab`, from the folder
  - `subject`, from words in the file and folder names
  - `colour`, the main colour of the thumbnail (a local script)
  - `bpm`, from audio analysis (music only)
- **Tags — Claude-assisted:** `mood` and `people` (yes/no), from Claude looking at thumbnails in batches. The team fixes mistakes in the sheet.
- **How the app reads it:** it exports the sheet as CSV through the Drive API with the user's token (`files.export`). One scope covers everything.
- **Cache:** the parsed index is kept in IndexedDB with the sheet's `modifiedTime`, and refetched only when that changes.

### Previews (Q8)

- **Thumbnails:** Drive's own `thumbnailLink`, which needs no generating.
- **Hover previews:** a muted 3-second, 360p MP4 (~200–400 KB), made **once** by a local script (ffmpeg) for B-roll, Lower thirds and Templates (~1,900 files). It is uploaded to a `_previews` folder in the Shared Drive and linked through `preview_id`.
  - This is a long batch job: it downloads each source once. It runs as part of "refresh library" and only for new files.
- **Music and SFX** have no video preview: hovering plays the first 3 s of the audio.
- **Backgrounds** use the thumbnail only.

### Part E — Library v2 (Q9, Q10, Q12)

The Library top tab becomes: **Presets · Captions** (what Lite has today, unchanged) **· B-roll · Music · SFX · Backgrounds · Lower thirds · Templates · Stock**.

- **Filters:** chips for mood, subject and orientation, plus a length range and BPM for music. A search box covers name, subject and folder.
- **Grid:** virtualised, so scrolling 3,797 SFX stays smooth. Hover → preview. Click → a detail panel with the tags, **Use**, and "Open in Drive".
- **Use** — routed by tab, through the existing pieces, so the engine is unchanged:

| Tab | What **Use** does | Existing piece it uses |
|---|---|---|
| B-roll | downloads the clip, adds it to the project, and places it on the current shot | `project.brolls` + the shot's `broll` edit |
| Music | sets it as the project's music track | `project.music` (the "Your music" path) |
| SFX | adds it to the project's sound effects at the playhead | **new:** a user SFX list mixed with the existing SFX bus (the only engine-side change; see Open questions) |
| Backgrounds | **green screen on:** replaces the green (`bg: { type: 'photo' }`, drawn only when the key is on). **Green screen off:** becomes the Look background layer behind cards and graphics (`canvas: { base: 'photo' }` + `canvasPhoto`). Use always changes something visible (user decision) | `bg` / `canvas` |
| Lower thirds | **Open in Drive / Download only** in Step 2 (rendered MP4s have no transparent background) | — |
| Templates | **Preview + Open in Drive / Download project ZIP** in Step 2. Applying a template's style is Step 3 | — |

- **"Pick from Library":** the Shots panel gets this button on each shot, which opens Library filtered to B-roll. **Use** then targets that shot.
- **Download progress:** shown in the detail panel. Assets are cached in IndexedDB by Drive `id`, so the same clip is never downloaded twice.
- **Stock tab (Q12, both providers):**
  - one search box, with results from Pexels and Pixabay side by side, each labelled with its source
  - API keys stay server-side in a Vercel function `api/stock.ts`, never in the browser bundle
  - **Use** downloads the clip into the project the same way as B-roll; nothing is stored until it is used

### Part F — Music and SFX top-up (Q11)

- **Licence rule (user decision):** only tracks free for **commercial client work on any platform with no credit needed** (for example the Pixabay Content License). YouTube Audio Library tracks that need a credit or are YouTube-only are left out. The `license` column records the licence and its link for every top-up file.
- **The shortlist:** Claude makes a list of 60 tracks across 5 moods × BPM bands, plus ~30 SFX to fill gaps. It is saved as `Music top-up shortlist.md` with the title, source link, licence and length of each.
- **Approval:** the user approves the list.
- **After approval:**
  - Claude downloads the files into `Background Audio/_topup/` and tags them through the index.
- Pixabay Music has no download API, so the downloads go through the browser.

## Constraints

- Branch `reboot-step2`, cut from `reboot`. Its own Vercel preview. `main` untouched.
- No new runtime dependencies except a virtual-list helper if one isn't already present (the builder checks first).
- Pure logic goes in `src/lib/*.ts` with `node --test` tests: index CSV parsing, filtering and search, the **Use** routing, and keeping hand-edited tags during a refresh.
- Secrets (Pexels and Pixabay keys) live only in the Vercel environment and `api/`.

## My calls (please check these)

1. Lower thirds and Templates are **browse and download only** in Step 2. Using them in the editor needs Step 3's template work, or transparent-background renders.
2. The Google app is External + unverified, and you mark it Trusted as Workspace admin. Outside accounts see Google's warning screen once; there is a 100-user cap.
3. Drive is asked for only when Library first opens, not at sign-in.
4. The team-only gate (browser and server) is built but switched off, per your login note.
5. The Subtitles (625) and AI-training (1,024) folders stay out of the library.
6. Hover previews are generated once by a local batch job running as your account. The first full run is long (~1,900 downloads).

**Answered after the builder check (8 Dec):** you are the Workspace admin · only commercial no-credit licences · Backgrounds go to the Look background when there's no green screen · the refresh script writes to the Shared Drive root as your account.

## Open questions for the builder

- How SFX from Drive join the existing synthesised SFX bus. Check `sound.ts`'s event mixer before choosing where user SFX go.
- Whether Drive `thumbnailLink` URLs load inside the app with COEP `credentialless` (`vercel.json`). If not, fetch thumbnails with the user's token as blobs.
- Speed of the first index load at ~6,500 rows. Target: under 2 s from cache, under 6 s cold.

## Done means

- Part A's 7 fixes have tests where the logic is pure, and the existing 25 tests still pass.
- On the preview link with real keys:
  - a personal Google account signs in, sees "can't see the team library"
  - a team account sees the full library
- B-roll, Music, SFX and Backgrounds each go from Library into an exported MP4.
- Stock search returns Pexels and Pixabay results, and a stock clip exports.
- The index sheet exists, a refresh keeps a hand-edited tag, and the 60-track top-up is in Drive after approval.
- Production is unchanged.
