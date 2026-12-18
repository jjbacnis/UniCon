/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks backend TypeScript and CommonJS tests/tooling without changing module output.
 */

const javascript = require('@eslint/js');
const globals = require('globals');
const typescript = require('typescript-eslint');
const prettier = require('eslint-config-prettier');

module.exports = [
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**'] },
  {
    files: ['**/*.{js,cjs}'],
    ...javascript.configs.recommended,
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
    rules: {
      ...javascript.configs.recommended.rules,
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  ...typescript.configs.recommended.map((config) => ({ ...config, files: ['src/**/*.ts'] })),
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: globals.node },
    rules: {
      // import = require is the approved TypeScript/CommonJS runtime boundary.
      '@typescript-eslint/no-require-imports': ['error', { allowAsImport: true }],
      // Express Request augmentation uses ambient namespace declarations.
      '@typescript-eslint/no-namespace': ['error', { allowDeclarations: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  { files: ['load/scenarios.js'], languageOptions: { sourceType: 'module' } },
  prettier,
];
