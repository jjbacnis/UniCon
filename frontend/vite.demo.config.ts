/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Builds the demo HTML separately while retaining React and local API proxy conventions.
 */

import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api/': 'http://localhost:3000' } },
  build: {
    outDir: 'dist-demo',
    rollupOptions: { input: fileURLToPath(new URL('./demo.html', import.meta.url)) },
  },
});
