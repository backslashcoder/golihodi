import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: '127.0.0.1', port: 5174 },
  preview: { host: '127.0.0.1', port: 4174 },
  build: {
    // Top-level await (physics WASM init) needs ES2022.
    target: 'es2022',
    // Build into the repo root's dist/, which Vercel serves.
    outDir: fileURLToPath(new URL('../../dist', import.meta.url)),
    emptyOutDir: true,
    // The physics engine ships its WASM inlined as base64 (~4 MB per bundle); known, see README.
    chunkSizeWarningLimit: 6000,
  },
  worker: { format: 'es' },
});
