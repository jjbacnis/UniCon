/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Prevents initial auth-title autofocus while retaining accessible client-side navigation.
 */
import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, HashRouter, Link } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { AppRoutes } from '../../app/AppRoutes';

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  document.title = '';
});

for (const [name, Router, prefix] of [
  ['BrowserRouter', BrowserRouter, ''],
  ['HashRouter', HashRouter, '/demo.html#'],
] as const) {
  test(`${name}: initial auth load skips autofocus but permits Tab to the title, including StrictMode`, async () => {
    window.history.replaceState(null, '', `${prefix}/auth`);
    render(
      <StrictMode>
        <Router>
          <AppRoutes />
        </Router>
      </StrictMode>,
    );
    await waitFor(() => expect(document.title).toContain('Be part of what happens'));
    expect(document.activeElement).not.toBe(screen.getByRole('heading', { level: 1 }));
    const user = userEvent.setup();
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Unicon home' }));
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  test(`${name}: navigating to auth still focuses its heading`, async () => {
    window.history.replaceState(null, '', `${prefix}/feed`);
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Router>
          <Link to="/auth">Welcome page</Link>
          <AppRoutes />
        </Router>
      </StrictMode>,
    );
    await user.click(screen.getByRole('link', { name: 'Welcome page' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })),
    );
  });
}
