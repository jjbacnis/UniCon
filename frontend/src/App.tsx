/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes only the production guest shell until real authentication is integrated.
 */

import { BrowserRouter } from 'react-router';
import { AuthEntry } from './features/auth/AuthEntry';
import { AppRoutes } from './app/AppRoutes';

export default function App() {
  return (
    <BrowserRouter>
      <AuthEntry adapter={undefined} onComplete={() => {}}>
        <AppRoutes />
      </AuthEntry>
    </BrowserRouter>
  );
}
