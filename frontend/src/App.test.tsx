/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies production remains guest-only without network or browser-storage authentication.
 */

import { render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import App from './App';

beforeEach(() => {
  window.history.replaceState(null, '', '/feed');
  vi.stubGlobal('scrollTo', vi.fn());
});

test('renders guest navigation without API requests', () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);
  expect(screen.getByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Notifications' })).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('URL parameters and synthetic stored tokens cannot enable the student shell', () => {
  window.history.replaceState(null, '', '/profile?variant=student&demo=true');
  localStorage.setItem('token', 'synthetic-unused-value');
  try {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'This section is not available yet' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Notifications' })).toBeNull();
  } finally {
    localStorage.removeItem('token');
  }
});

test('production auth has standalone layout, explicit unavailability and a working guest link', async () => {
  window.history.replaceState(null, '', '/auth');
  const user = (await import('@testing-library/user-event')).default.setup();
  render(<App />);
  expect(screen.queryByRole('complementary', { name: 'Discovery' })).toBeNull();
  expect(document.querySelector('.unicon-shell')).toBeNull();
  expect(screen.getByRole('status').textContent).toContain('not available');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continue' }).disabled).toBe(true);
  await user.click(screen.getByRole('link', { name: 'Continue as a guest' }));
  expect(window.location.pathname).toBe('/feed');
  expect(screen.getByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
});
