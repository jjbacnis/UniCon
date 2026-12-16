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
