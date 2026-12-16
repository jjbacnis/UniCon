/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes the production runtime and guest shell; real authentication screen wiring stays Stage 3.
 */

import { BrowserRouter } from 'react-router';
import { AuthEntry } from './features/auth/AuthEntry';
import { AppRoutes } from './app/AppRoutes';
import { AppProviders } from './app/AppProviders';

export default function App() {
  return (
    <AppProviders>
      <BrowserRouter>
        <AuthEntry adapter={undefined} onComplete={() => {}}>
          <AppRoutes />
        </AuthEntry>
      </BrowserRouter>
    </AppProviders>
  );
}
