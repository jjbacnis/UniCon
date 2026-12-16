/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes the production runtime and real authentication, profile and private Feed screens.
 */

import { BrowserRouter } from 'react-router';
import { ProductionApp } from './app/ProductionApp';
import { AppProviders } from './app/AppProviders';

export default function App() {
  return (
    <AppProviders>
      <BrowserRouter>
        <ProductionApp />
      </BrowserRouter>
    </AppProviders>
  );
}
