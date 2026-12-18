import react from '@vitejs/plugin-react';
import { rmSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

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

export default defineConfig({
  plugins: [react(), dropLocal()],
  worker: { format: 'es' },
  server: { headers: isolation },
  preview: { headers: isolation },
  build: { chunkSizeWarningLimit: 1500 },
});
