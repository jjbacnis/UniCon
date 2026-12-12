/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks the existing JavaScript/React frontend and its Node-based configuration.
 */

import javascript from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import hooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier';

export default [
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**'] },
  {
    files: ['**/*.{js,jsx}'],
    ...javascript.configs.recommended,
    rules: {
      ...javascript.configs.recommended.rules,
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['**/*.{js,jsx}'],
    ignores: ['**/*.config.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['**/*.jsx'],
    ...react.configs.flat.recommended,
    settings: { react: { version: '18.3' } },
    plugins: { react, 'react-hooks': hooks },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...react.configs.flat['jsx-runtime'].rules,
      ...hooks.configs.recommended.rules,
      // Keep legacy JavaScript props; static prop types arrive with the P7 migration.
      'react/prop-types': 'off',
    },
  },
  {
    files: ['vite.config.js', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
  prettier,
];
