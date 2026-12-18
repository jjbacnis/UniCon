/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Declares Vite client assets and the public build-time API origin.
 */

/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
