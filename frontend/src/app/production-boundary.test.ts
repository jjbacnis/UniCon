// @vitest-environment node
/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies the real production build rejects a development-only entry graph.
 */

import { expect, test } from 'vitest';
import { build } from 'vite';

test.each(['ui-preview.html', 'demo.html', 'test/browser/harness.html'])(
  'production build rejects the isolated %s entry',
  async (input) => {
    await expect(
      build({
        configFile: 'vite.config.ts',
        logLevel: 'silent',
        build: { write: false, rollupOptions: { input } },
      }),
    ).rejects.toThrow('Production graph must not import demo or development-only modules.');
  },
  15000,
);
