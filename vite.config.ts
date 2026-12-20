import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('./web', import.meta.url));
const backend = `http://127.0.0.1:${process.env.YUKI_WEB_PORT ?? '8790'}`;

// The production build must not emit inline scripts or styles (CSP: script-src/style-src 'self');
// scripts/check-no-inline.mjs verifies the output after every build.
export default defineConfig({
  root,
  publicDir: 'static',
  plugins: [react(), tailwindcss()],
  // The Mind graph's layout runs in a same-origin module worker (the CSP allows no blob: workers).
  worker: { format: 'es' },
  build: {
    outDir: fileURLToPath(new URL('./public', import.meta.url)),
    emptyOutDir: true,
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    sourcemap: false,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: false },
      '/auth': { target: backend, changeOrigin: false },
      '/healthz': { target: backend, changeOrigin: false },
      '/admin': { target: backend, changeOrigin: false },
    },
  },
});
