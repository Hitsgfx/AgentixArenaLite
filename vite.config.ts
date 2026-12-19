import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import { handleLogin, type AdminEnv } from './src/lib/session.ts';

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

// Vercel runs api/login.ts; on this Mac the dev and preview servers answer /api/login with the same code.
const localLogin = (env: AdminEnv): Plugin => {
  const use = ({ middlewares }: { middlewares: Connect.Server }) => {
    middlewares.use('/api/login', async (req, res, next) => {
      try {
        let body = '';
        for await (const c of req) body += c;
        const r = await handleLogin(new Request('http://localhost/api/login', { method: req.method, headers: { cookie: req.headers.cookie ?? '' }, body: body || undefined }), env);
        res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
      } catch (e) { next(e); }
    });
  };
  return { name: 'local-login', configureServer: use, configurePreviewServer: use };
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), dropLocal(), localLogin(loadEnv(mode, import.meta.dirname, ['ADMIN_', 'SESSION_']))],
  worker: { format: 'es' },
  // Only the caption worker imports this, so Vite would find it at the first upload and reload the page, losing that video.
  optimizeDeps: { include: ['@huggingface/transformers'] },
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { chunkSizeWarningLimit: 1500 },
}));
