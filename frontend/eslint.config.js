/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks strict TypeScript, React hooks and Node tooling separately from formatting.
 */

import javascript from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
import typescript from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default typescript.config(
  {
    ignores: [
      'dist/**',
      'dist-demo/**',
      'node_modules/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  {
    files: ['**/*.js'],
    extends: [javascript.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    // Playwright callbacks execute in the page while the review runner uses Node.
    files: [
      'test/browser-review.js',
      'test/shell-browser-review.js',
      'test/auth-browser-review.js',
    ],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [javascript.configs.recommended, ...typescript.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.json', './tsconfig.node.json'],
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'test/**/*.ts'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['**/*.tsx'],
    extends: [react.configs.flat.recommended, react.configs.flat['jsx-runtime']],
    settings: { react: { version: '18.3' } },
    plugins: { 'react-hooks': hooks },
    rules: {
      ...hooks.configs.recommended.rules,
      // Component props use TypeScript instead of runtime prop-types.
      'react/prop-types': 'off',
    },
  },
  prettier,
);
