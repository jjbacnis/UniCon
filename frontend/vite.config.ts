/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Configures React, the existing local API proxy and component tests.
 */

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'unicon-production-boundary',
      apply: 'build',
      generateBundle() {
        const modules = Array.from(this.getModuleIds()).map((id) => id.replaceAll('\\', '/'));
        if (modules.some((id) => /\/src\/(demo|dev)\//.test(id) || /\/test\/browser\//.test(id))) {
          this.error('Production graph must not import demo or development-only modules.');
        }
      },
    },
  ],
  server: { proxy: { '/api/': 'http://localhost:3000' } },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    clearMocks: true,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
  },
});
