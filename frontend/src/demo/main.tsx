/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Mounts only the explicitly separate demo build; never imported by production.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DemoApp } from './DemoApp';
import '../styles/global.css';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Demo root element is missing.');
createRoot(rootElement).render(
  <StrictMode>
    <DemoApp />
  </StrictMode>,
);
