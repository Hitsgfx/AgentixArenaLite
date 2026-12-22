# Agentix Arena Reboot — Step 1 design

Date: 8 Dec 2026 · Status: waiting for approval · Answers this builds on: `Question Paper 01 — Answers.md`

## Why

The old Agentix Arena artifact grew to 7,395 lines by adding layers and never removing any, and it stopped producing results. The Reboot starts from **Agentix Arena Lite**, which already does the real work in the browser (captions, cut-out, pause cuts, render, MP4 / Premiere XML / SRT export). Step 1 changes only the frame around that engine, so the team can test the new shape within 1–2 days before bigger features land.

## Goals (Step 1 only)

1. **Old Arena look:** a top bar with 4 tabs (**Projects · Editor · Library · More**) replaces Lite's left sidebar.
2. **Team login:** the whole app sits behind sign-in (Google or email magic link), team domains only.
3. **Projects tab:** a large upload area on top, like Lite, with the project grid below it.
4. **Named timeline:** each block under the video shows its layout name ("Punch-in", "Text behind"…), with a row above showing what is being said in that shot.
5. **Style tab with room:** a wider right panel, controls grouped with more space between them.

## Non-goals (later steps, already agreed in Paper 01)

- Library rebuild (Drive index sheet, Music/SFX tabs, stock and AI B-roll) → Step 2+.
- Shots power-ups, caption editing with preview → later step.
- Auto-pick templates, copy a reference style, learning the Pinterest board → later steps.
- Desktop app (installable web app first) → later step.
- No changes to the render, caption or export engine.

## Anti-goals (Step 1 fails if any of these happen)

- Any existing project, edit or export stops working.
- Production (`agentix-arena-lite.vercel.app`) changes. Step 1 lives only on the `reboot` branch and its Vercel preview.
- New features sneak in beyond the 5 goals.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Branch `reboot` in the AgentixArenaLite repo; reshape App.tsx and CSS, reuse the existing views | Smallest change; keeps the working engine; preview link per push |
| B | New repo copied from Lite | Two codebases to keep in sync; no gain |
| C | Rebuild inside a Claude artifact | Can't run the engine or the team's skills; this is what failed before |

You picked A in Q1.

## How it's built (as decided)

**Shell** (`src/App.tsx`, `src/styles.css`)
- Top bar: logo · 4 tabs · signed-in user · "+ New video". The left sidebar and the Lite/Pro switch are removed (team-only now).
- Colours stay as they are. Lite's lime-on-black is already close to the old Arena's, so this is a layout change, not a repaint.
- Reference for the look: the old artifact's CSS block "30 Nov · Phase 1 redesign" (`.topbar`, `.tab`, `.morewrap`, `.moremenu`).
  - pill tabs
  - the active tab gets a lit background
  - "More" opens a dropdown on the right
- Hash routes: `#projects`, `#editor`, `#library`, `#more`. Old links (`#create`) redirect to `#projects`.

**Login** (reuses `src/lib/auth.ts` and `views/pro/ProLogin.tsx`)
- Signed out → the login screen fills the page. Signed in → the app.
- Allowed: emails on `VITE_PRO_DOMAINS` (default `ugenticai.com, soaringmedia.in`) plus `VITE_PRO_INVITES`.
- **Fix:** today Google sign-in lets in any Google account, because `toUser` never calls `isAllowed`. A Google account outside the team is signed straight out with a "team accounts only" message.
- **Today Vercel has no Supabase keys** (checked 8 Dec: the project has zero env vars), so real sign-in can't work yet.
  - Until the keys exist, the preview keeps the "review without sign-in" bypass. Preview links already sit behind Vercel's team login.
  - Once the keys are set, the bypass hides automatically.
  - Production never bypasses.
- Redirect after sign-in goes back to the page you came from, not `#pro`.

**Projects tab:** the Lite upload block (drop area + format / preset / captions / language / accuracy) on top; the existing project grid below. Opening a project goes to **Editor**.

**Editor tab:** the existing Create editor. With no project open, it shows "Open a project or upload a video" with a button to Projects.

**Library tab:** the existing Library, unchanged in Step 1.

**More tab:** a menu of
- What's new (from `WHATS_NEW` in `lib/version.ts`)
- Help: the 4-step "how it works" from the README, the editor's keyboard shortcuts, and a link to the GitHub README. No new long copy.
- System status: read-only checks of what exists today
  - login configured?
  - signed in as who
  - browser storage used (`storageInfo`)
  - app version
  - browser support (WebCodecs, Chrome or Edge)
  - Drive is added when the Library step connects it.
- Plan Doc
- Style Trainer

**Timeline** (`src/views/Player.tsx`)
- The bar becomes 2 rows:
  - top row: the shot's spoken keyword (`shot.kw`)
  - bottom row: a coloured block with the layout name (`LAYOUT_NAMES`)
- Names hide on blocks too narrow to fit them; hovering shows a tooltip.
- Clicking a block selects that shot and opens the Shots tab on it.
- The separate legend below the player is removed, since the names are now on the blocks.

**Style tab** (`src/views/Create.tsx` + CSS)
- The right panel widens from 360px to about 440px, which the freed sidebar space allows.
- The 8 existing cards go into 4 groups with more spacing. Each group can be collapsed, starts open, and no control is removed:
  - **Look:** Preset, Look, Caption template
  - **Motion:** Motion
  - **Subject:** Green screen, Subject cut-out
  - **Frame:** Format, Framing

## My calls (please check these)

1. **Drag-to-trim moves to the Shots step.** Shot boundaries come from the speech today (`buildEdit`) and can't be changed by a user edit yet. Making them draggable means changing the edit engine, and you already picked "trim start / end" for Shots (Q8), so it belongs there.
2. **"Backend review" in More = a System status page.** It shows whether login, storage, Drive and the version are working. Tell me if you meant something else.
3. **Plan Doc and Style Trainer move into More**, since everyone is signed in now.
4. **Your unpushed commit is not carried over** (Q3: drop).
5. **Style groups** are Look · Motion · Subject · Frame. That's my grouping of the 8 existing cards.
6. **Help** is short: steps + shortcuts + a link to the README. No new manual.
7. **Step 1 ships with the preview bypass** until Supabase keys exist. Real sign-in turns on as soon as they're added; no code change is needed then.

## Left to the builder

- Exact spacing values, icons, tooltip style, mobile layout (it must not break; it doesn't need polish).
- Whether `#create` redirects or aliases.

## Done means

- A preview link on the `reboot` branch that opens to the 4 tabs:
  - with the preview bypass, until the Supabase keys exist
  - with real team sign-in, once they do
  - non-team Google accounts are refused
- Uploading, editing and exporting MP4 work exactly as on production.
- The timeline shows names, and clicking a block opens that shot.
- The Style tab is visibly roomier.
- `npm run typecheck` and `npm run build` pass.
