import react from '@vitejs/plugin-react';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const uiRoot = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: uiRoot,
  plugins: [react()],
  base: '/',
  resolve: {
    alias: {
      '@': join(uiRoot, 'src'),
    },
  },
  build: {
    outDir: join(uiRoot, '..', 'dist', 'ui'),
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:4100',
    },
  },
});
