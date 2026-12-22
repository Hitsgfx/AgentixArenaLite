<p align="center">
  <a href="https://agentix-arena-lite.vercel.app"><img src="docs/readme/banner.jpg" alt="Agentix Arena: raw talking-head in, finished reel out" width="100%"></a>
</p>

<p align="center">
  <a href="https://agentix-arena-lite.vercel.app"><img src="https://img.shields.io/badge/Open%20the%20app-DBFF4F?style=for-the-badge&labelColor=090B0E&color=DBFF4F&logoColor=090B0E" alt="Open the app"></a>
  &nbsp;
  <a href="CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/agentixclaude/AgentixArenaLite/main?style=for-the-badge&label=version&labelColor=090B0E&color=14171B" alt="Version"></a>
  &nbsp;
  <a href="https://github.com/agentixclaude/AgentixArenaLite/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/agentixclaude/AgentixArenaLite/ci.yml?branch=main&style=for-the-badge&label=tests&labelColor=090B0E" alt="Tests"></a>
</p>

<p align="center"><b>Agentix Arena</b> turns a raw talking-head clip into a finished, styled reel.<br>Editing and export run on your own computer, and your video is never uploaded.</p>

<p align="center">
  <a href="#smart-ai-edit">Smart AI edit</a> ·
  <a href="#library">Library</a> ·
  <a href="#features">Features</a> ·
  <a href="#run-it-yourself">Run it yourself</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<img src="docs/readme/stats.jpg" alt="240 ready templates, 38 layouts, 13 caption styles, 18 effects, 57 drawn objects, 4 video formats" width="100%">

<img src="docs/readme/flow.jpg" alt="Four steps: drop your clip, pick a look, Smart AI edit, export" width="100%">

## Smart AI edit

<img src="docs/readme/smart.jpg" alt="Motion graphics drawn by Smart AI edit, and 20 of its drawn objects" width="100%">

The app reads your transcript and gives each idea its own scene. Graphics share the frame with the speaker, using the layouts of the template you picked. 9:16, 4:5 and 16:9 each have their own arrangement.

For a hand-directed edit, load a scene plan written for your script by Claude.

## Library

<img src="docs/readme/screens.jpg" alt="The Library, showing every template" width="100%">

| Category | Looks | What it holds |
| --- | --- | --- |
| Editor's Choice | 100 | Talking head, before / after, real estate, health, documentary, motion posters |
| Classic | 85 | Speaker layouts, transitions, studio, text styles, brand themes, full edits |
| Social Media | 55 | Subject presets, from motivation to finance |

<img src="docs/readme/presets.jpg" alt="Twelve of the 240 looks" width="100%">

## Features

<img src="docs/readme/feat.jpg" alt="Timeline, captions, B-roll, themes, sound and the Premiere package" width="100%">

**What you can export**

| Export | What you get |
| --- | --- |
| MP4 | The finished video |
| Premiere package | One ZIP with a Premiere project, an XML timeline, the media and an SRT: the original video cut at each shot, B-roll, backgrounds, text and graphics, captions, voice, music and effects, each on its own named track |
| Subtitles | SRT or VTT |

## Run it yourself

You need Node 26 and desktop Chrome or Edge.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Set `ADMIN_USER`, `ADMIN_PASSWORD` and `SESSION_SECRET` in `.env.local`, then open http://localhost:5173. There is one admin login, checked on the server; until all three are set, nobody can sign in.

| Optional | Setting |
| --- | --- |
| Stock search | `PIXABAY_API_KEY` |
| Default B-roll folder | `LIBRARY_FOLDER`, a Google Drive folder shared by link |
| Private team drive | [Set up Supabase and Google](docs/setup-supabase-google.md) |

### Login

Three wrong passwords lock that network for 24 hours; other networks and browsers already signed in carry on. The count lives in a private Vercel Blob store connected to the project (without one, each server instance counts on its own).

Forgot the password? Nobody can read the old one. In Vercel open the project → Settings → Environment Variables, set a new `ADMIN_PASSWORD` for Production and Preview, then redeploy. That also lifts any lock and signs every browser out.

## Project files

| File | For |
| --- | --- |
| [CHANGELOG.md](CHANGELOG.md) | What changed in each version |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the app works inside |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Branches, checks and releases |
| [SECURITY.md](SECURITY.md) | What stays on your device, and reporting a problem |

**Built with** React 19, TypeScript, Vite, WebCodecs (Mediabunny), Whisper (transformers.js), MediaPipe, three.js and Web Audio. Hosted on Vercel.

<p align="center"><img src="public/brand/emblem.png" width="56" alt=""><br><sub>Made by UGENTIC AI · Soaring Media</sub></p>
