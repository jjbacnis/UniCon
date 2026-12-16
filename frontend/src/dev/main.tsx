/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mounts the development-only component gallery outside the production entry graph.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { UiPreview } from './UiPreview';
import '../styles/global.css';

if (!import.meta.env.DEV) throw new Error('UI Preview is development-only.');
const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('UI Preview root is missing.');
createRoot(rootElement).render(
  <StrictMode>
    <UiPreview />
  </StrictMode>,
);
