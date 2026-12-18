/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Verifies production guest boundaries and fail-closed authentication without coordination APIs.
 */

import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';
import { mockCoordination } from './features/auth/runtime/test-fixtures';

beforeEach(() => {
  mockCoordination();
  window.history.replaceState(null, '', '/feed');
  vi.stubGlobal('scrollTo', vi.fn());
});
afterEach(() => vi.restoreAllMocks());

test('renders guest navigation after confirming absent Session without API requests', async () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Notifications' })).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

test('URL parameters and synthetic stored tokens cannot enable the student shell', async () => {
  window.history.replaceState(null, '', '/profile?variant=student&demo=true');
  localStorage.setItem('token', 'synthetic-unused-value');
  try {
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'This section is not available yet' }),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Notifications' })).toBeNull();
  } finally {
    localStorage.removeItem('token');
  }
});

test('unavailable coordination shows recovery instead of offering a new sign-in', async () => {
  window.history.replaceState(null, '', '/auth');
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  render(<App />);
  expect(screen.queryByRole('complementary', { name: 'Discovery' })).toBeNull();
  expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  expect(screen.getByRole('main', { name: 'Session recovery' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Continue as a guest' })).toBeNull();
});
