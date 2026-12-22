<p align="center">
  <a href="https://agentix-arena-lite.vercel.app"><img src="docs/readme/banner.jpg" alt="Agentix Arena — Raw talking-head in. Finished reel out." width="100%"></a>
</p>

<p align="center">
  <a href="https://agentix-arena-lite.vercel.app"><img src="https://img.shields.io/badge/Open%20the%20app-DBFF4F?style=for-the-badge&labelColor=090B0E&color=DBFF4F&logoColor=090B0E" alt="Open the app"></a>
  &nbsp;
  <img src="https://img.shields.io/badge/version-0.6.1-14171B?style=for-the-badge&labelColor=090B0E" alt="v0.6.1">
  &nbsp;
  <img src="https://img.shields.io/badge/runs-in%20your%20browser-14171B?style=for-the-badge&labelColor=090B0E" alt="Runs in your browser">
</p>

<p align="center"><b>Agentix Arena</b> turns a raw talking-head clip into a finished, styled reel — captions, pause cuts, layouts, motion graphics and music — entirely on your own device.<br>No upload. Your video never leaves your computer.</p>

<p align="center"><a href="https://agentix-arena-lite.vercel.app"><b>agentix-arena-lite.vercel.app →</b></a></p>

<br>

<img src="docs/readme/stats.jpg" alt="40 presets, 8 style categories, 13 layouts, 46 backgrounds, 11 music tracks, 0 uploads" width="100%">

<img src="docs/readme/flow.jpg" alt="How it works: drop your clip, it listens, it styles, export" width="100%">

<img src="docs/readme/presets.jpg" alt="The library: a look for every subject" width="100%">

## Library

The Library reads the team Shared Drive through an index sheet. Connect Drive asks for read-only Drive access. The Stock tab searches Pexels and Pixabay. Setup steps are in [docs/setup-supabase-google.md](docs/setup-supabase-google.md), and the index refresh is in [scripts/README-library.md](scripts/README-library.md).

<img src="docs/readme/feat.jpg" alt="What's inside: captions, motion, look, sound, cut-out, Pro" width="100%">

<img src="docs/readme/screens.jpg" alt="The app" width="100%">

## Login

One admin login, nothing else: no Google sign-in, email links, preview mode or client access. The server checks it (`src/lib/session.ts`). Copy `.env.example` to `.env.local` and set `ADMIN_USER`, `ADMIN_PASSWORD` and `SESSION_SECRET`; on Vercel, add the same three as environment variables. Until all three are set, nobody can sign in.

Three wrong passwords lock that network for 24 hours; other networks and browsers already signed in carry on. The count lives in a private Vercel Blob store connected to the project (without one, each server instance counts on its own).

Forgot the password? Nobody can read the old one. In Vercel open the project → Settings → Environment Variables, set a new `ADMIN_PASSWORD` for Production and Preview, then redeploy. That also lifts any lock and signs every browser out.

## Built with

React 19 · TypeScript · Vite · WebCodecs (Mediabunny) · Whisper (transformers.js) · MediaPipe · three.js · Web Audio — all running in the browser. Hosted on Vercel.

<details>
<summary><b>For developers</b></summary>

### Develop

```bash
npm ci
npm run dev        # http://localhost:5173
npm run typecheck  # tsc -b, strict
npm run build      # copies MediaPipe WASM to public/mp, then vite build
```

Use desktop Chrome or Edge. Videos are limited to 5 minutes.

`vite.config.ts` and `vercel.json` set `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`. They make the page cross-origin isolated, which unlocks multi-threaded WebAssembly for captions; `credentialless` keeps Google Fonts and the Hugging Face model CDN loading.

### How it works

| Step | How |
| --- | --- |
| Decode / encode | WebCodecs through Mediabunny (H.264 + AAC, Opus fallback) |
| Captions | Whisper through transformers.js in `src/lib/whisper.worker.ts` (`?cpu` forces WASM) |
| Cut-out and face | MediaPipe Tasks Vision |
| Pause cutting | Gaps over 0.42 s removed, 0.12 s padding kept |
| Style engine | Keyword lexicons pick a preset (`src/lib/packs.ts`); its group (`src/lib/looks.ts`) sets the layout mix |
| Render | One canvas renderer (`src/lib/render.ts`) for preview and export, so they always match |
| Sound | Music and effects synthesised with Web Audio (`src/lib/sound.ts`) |
| Storage | Projects in IndexedDB (`src/lib/db.ts`) |

### Release

- Work on a branch. Every push gets a preview deployment on Vercel (team `soaring-media`, behind Vercel login).
- **Pushing to `main` deploys to production.** Merge only after the product owner's explicit go-ahead.
- Bump `version` in `package.json` and `src/lib/version.ts` (`VERSION`, `RELEASED`, `WHATS_NEW`) together.
- Rollback: Vercel → Deployments → previous production deployment → Instant Rollback.

### Notes

- This repo was recovered on 18 Nov 2026 from the v0.5.0 preview deployment `dpl_2x2t8PQuNYhoJXohzY6LUECEREWE`, which was deployed as compressed chunks. The source is byte-identical to that build: `npm run build` produces `dist/assets/index-BTnaftN8.js`, the same bundle as the reviewed preview.
- `lucide` is locked at 1.73.0 in `package-lock.json`. A newer lucide changes the bundle; that is fine for new work, but check icons when you upgrade.
- Local QC pages from earlier builds (`lab.html`, `sound-lab.html`) were never deployed and are not in this repo.

</details>

<p align="center"><img src="public/brand/emblem.png" width="56" alt=""><br><sub>Made by UGENTIC AI · Soaring Media</sub></p>
