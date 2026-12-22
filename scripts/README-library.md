# Library refresh (`scripts/refresh-library.mjs`)

1. **One-time setup:** in Google Cloud, create an OAuth client of type *Desktop app* and download its JSON to `.agentix/oauth-client.json` (git-ignored). In that Cloud project, **APIs & Services → Library**: enable the Google Drive API and the Google Sheets API. Put `VITE_LIBRARY_DRIVE_ID=<shared drive id>` in `.env.local`, or pass `--drive <id>`. The first run opens a Google sign-in; the refresh token is cached in `.agentix/token.json`.
2. **Index (every run):** `node scripts/refresh-library.mjs` lists the Shared Drive, writes the "Agentix Library Index" sheet in the drive root, keeps any non-empty hand-edited tag cell (`subject mood colour bpm people license`), and prints counts per tab.
3. **`--previews`:** makes a muted 3 s, 360p MP4 for each B-roll, Lower third and Template MP4 with no `preview_id`, uploads it to `_previews`, and saves the sheet every 50 files (safe to stop and re-run). Needs `ffmpeg` on PATH.
4. **`--colour`** fills empty `colour` cells from the thumbnail's average colour; **`--bpm`** fills empty `bpm` cells for Music.
5. **`--export-thumbs <dir>`** writes `<id>.jpg` for rows missing `mood` or `people`, for Claude to look at in batches.
6. **`--apply-tags <file.csv>`** (columns `id,mood,people`) fills only empty cells; `--help` lists everything without touching the network.
7. **Sheet rules:** the script owns the sheet's first tab and its 19 columns. Extra columns or extra tabs you add are overwritten on the next save. Hand-typed tag cells are kept, even ones typed during a long run. It refuses to save if a key header is renamed, or if over 20% of the rows vanished from Drive (`--force` overrides). A pass stops after 5 failures in a row.
