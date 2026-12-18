/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies keyboard skip navigation preserves BrowserRouter and HashRouter URLs.
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, HashRouter, Route, Routes } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { AppRoutes } from '../app/AppRoutes';

const originalUrl = window.location.href;

afterEach(() => {
  window.history.replaceState(null, '', originalUrl);
});

const scenarios = [
  {
    name: 'BrowserRouter guest',
    Router: BrowserRouter,
    url: '/feed?tab=events',
    basePath: '',
    variant: 'guest',
  },
  {
    name: 'HashRouter guest',
    Router: HashRouter,
    url: '/demo.html?review=skip#/guest/feed?tab=events',
    basePath: '/guest',
    variant: 'guest',
  },
  {
    name: 'HashRouter student',
    Router: HashRouter,
    url: '/demo.html?review=skip#/student/messages/sample-conversation',
    basePath: '/student',
    variant: 'student',
  },
] as const;

test.each(scenarios)(
  '$name keeps its route while skipping to main',
  async ({ Router, url, basePath, variant }) => {
    window.history.replaceState(null, '', url);
    vi.stubGlobal('scrollTo', vi.fn());
    const user = userEvent.setup();
    render(
      <Router>
        <Routes>
          <Route
            path={`${basePath}/*`}
            element={<AppRoutes variant={variant} basePath={basePath} />}
          />
        </Routes>
      </Router>,
    );
    const heading = screen.getByRole('heading', { level: 1 });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    const main = screen.getByRole('main');
    const scrollIntoView = vi.fn();
    Object.defineProperty(main, 'scrollIntoView', { value: scrollIntoView });
    const previousUrl = window.location.href;
    const previousHistoryLength = window.history.length;
    const skipLink = screen.getByRole('link', { name: 'Skip to content' });

    skipLink.focus();
    await user.keyboard('{Enter}');

    expect(document.activeElement).toBe(main);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' });
    expect(window.location.href).toBe(previousUrl);
    expect(window.history.length).toBe(previousHistoryLength);
    expect(screen.getByRole('heading', { level: 1 })).toBe(heading);
    expect(screen.queryAllByRole('link', { name: 'Notifications' }).length > 0).toBe(
      variant === 'student',
    );
  },
);
