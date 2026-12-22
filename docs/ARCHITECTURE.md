# How Agentix Arena works

Editing, captions and rendering run in the browser. Three small server functions handle what a browser can't do safely.

## In the browser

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
| Smart AI edit | `src/lib/smart.ts` turns the words into scenes, `src/lib/smartdraw.ts` draws them |
| Templates | `src/lib/templates.ts`, with the shipped looks in `public/looks/` |
| Premiere package | `src/lib/xmlpack.ts` writes the XML, `src/lib/prproj.ts` writes the same layers as a Premiere project, `src/lib/xmlpack.browser.ts` renders the media and zips it |

## On the server

| Route | Job |
| --- | --- |
| `/api/login` | The one admin login (`src/lib/session.ts`) |
| `/api/drive` | B-roll from the shared Google Drive folder |
| `/api/stock` | Stock search; keeps the API key off the page |

On the Mac, `vite.config.ts` answers the same three routes with the same code.

## Cross-origin isolation

`vite.config.ts` and `vercel.json` set `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless`. They make the page cross-origin isolated, which unlocks multi-threaded WebAssembly for captions; `credentialless` keeps Google Fonts and the Hugging Face model CDN loading.

## History

- This repo was recovered on 18 Nov 2026 from the v0.5.0 preview deployment `dpl_2x2t8PQuNYhoJXohzY6LUECEREWE`, which was deployed as compressed chunks. The source is byte-identical to that build: `npm run build` produces `dist/assets/index-BTnaftN8.js`, the same bundle as the reviewed preview.
- `lucide` is locked at 1.73.0 in `package-lock.json`. A newer lucide changes the bundle; that is fine for new work, but check icons when you upgrade.
- Local QC pages from earlier builds (`lab.html`, `sound-lab.html`) were never deployed and are not in this repo.
