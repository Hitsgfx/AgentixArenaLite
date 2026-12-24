import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import { handleLogin, signedIn, type AdminEnv } from './src/lib/session.ts';
import { handleDrive } from './src/lib/drivefolder.ts';
import { handleStock } from './api/stock.ts';
import { fileStore } from './server/claudestore.ts';

// Cross-origin isolation unlocks multi-threaded WebAssembly (faster captions).
// "credentialless" keeps Google Fonts and the Hugging Face model CDN loading.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

// public/local/ holds private previews (team avatars) for dev only; never ship it (R28).
const dropLocal = (): Plugin => ({
  name: 'drop-public-local',
  apply: 'build',
  closeBundle() { rmSync(new URL('./dist/local', import.meta.url), { recursive: true, force: true }); },
});

// Vercel runs api/login.ts, api/drive.ts and api/stock.ts; on this Mac the dev and preview servers answer them with the same code.
const localApi = (env: AdminEnv): Plugin => {
  const use = ({ middlewares }: { middlewares: Connect.Server }) => {
    middlewares.use('/api/login', async (req, res, next) => {
      try {
        let body = '';
        for await (const c of req) body += c;
        const r = await handleLogin(new Request('http://localhost/api/login', { method: req.method, headers: { cookie: req.headers.cookie ?? '' }, body: body || undefined }), env);
        res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
      } catch (e) { next(e); }
    });
    middlewares.use('/api/drive', async (req, res, next) => {
      try {
        const ok = await signedIn(new Request('http://localhost/', { headers: { cookie: req.headers.cookie ?? '' } }), env);
        const r = ok ? await handleDrive(req.url ?? '/', env, req.headers.range) : new Response('{"error":"Sign in first"}', { status: 401 });
        res.writeHead(r.status, Object.fromEntries(r.headers));
        if (!r.body) { res.end(); return; }
        const clip = Readable.fromWeb(r.body as ReadableStream);
        clip.on('error', () => {}); // Google dropped the clip after the page left: without a listener that ends the whole server
        await pipeline(clip, res).catch(() => {}); // the page stopped reading, or the clip broke off

      } catch (e) { next(e); }
    });
    middlewares.use('/api/stock', async (req, res, next) => {
      try {
        const r = await handleStock(new Request(`http://localhost/api/stock${req.url ?? ''}`, { headers: { cookie: req.headers.cookie ?? '' } }), env);
        res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
      } catch (e) { next(e); }
    });
    // On this Mac Claude edit keeps its private texts in .agentix/claude; the website (api/claude.ts) keeps them in its private Blob store.
    const claude = fileStore(new URL('./.agentix/claude', import.meta.url).pathname.replace(/%20/g, ' '));
    middlewares.use('/api/claude', async (req, res, next) => {
      try {
        const { handleClaude } = await import('./src/lib/claudeserver.ts'), { SCHEMA } = await import('./src/lib/claudeschema.ts'), gone = new AbortController(); let body = '';
        for await (const c of req) { body += c; if (body.length > 400000) { res.writeHead(413).end(); return; } }
        res.on('close', () => gone.abort());
        const r = await handleClaude(new Request('http://localhost/api/claude', { method: req.method, headers: { cookie: req.headers.cookie ?? '' }, body: body || undefined, signal: gone.signal }), env, claude, { signedIn, schema: SCHEMA });
        res.writeHead(r.status, Object.fromEntries(r.headers));
        if (r.body) await pipeline(Readable.fromWeb(r.body as ReadableStream), res).catch(() => {}); else res.end();
      } catch (e) { next(e); }
    });
  };
  return { name: 'local-api', configureServer: use, configurePreviewServer: use };
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), dropLocal(), localApi(loadEnv(mode, import.meta.dirname, ['ADMIN_', 'SESSION_', 'LIBRARY_', 'PIXABAY_', 'PEXELS_', 'ANTHROPIC_', 'CLAUDE_']))],
  worker: { format: 'es' },
  // Only the caption worker imports this, so Vite would find it at the first upload and reload the page, losing that video.
  optimizeDeps: { include: ['@huggingface/transformers'] },
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { chunkSizeWarningLimit: 1500 },
}));
