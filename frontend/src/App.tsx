/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Composes only the production guest shell until real authentication is integrated.
 */

import { BrowserRouter } from 'react-router';
import { AppRoutes } from './app/AppRoutes';

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
