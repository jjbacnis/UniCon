/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks shared route destinations, query navigation and reserved feature boundaries.
 */

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, test, vi } from 'vitest';
import { AppRoutes } from './AppRoutes';

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
});

test('feed filters preserve route navigation and set an explicit active link', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/feed']}>
      <AppRoutes />
    </MemoryRouter>,
  );
  const events = screen.getByRole('link', { name: 'Events' });
  await user.click(events);
  expect(events.getAttribute('aria-current')).toBe('page');
  expect(screen.getByRole('link', { name: 'For you' }).hasAttribute('aria-current')).toBe(false);
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Home', level: 1 })),
  );
});

test.each([
  '/profile',
  '/profiles/sample-user',
  '/events/sample/history',
  '/events/sample/edit',
  '/messages/sample',
  '/settings',
])('guest route %s cannot render private student content', (path) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { name: 'This section is not available yet' })).toBeTruthy();
});

test.each([
  ['/profiles/sample-user', 'Other student profile'],
  ['/posts/sample-post', 'Post details'],
  ['/events/sample/history', 'Event history'],
  ['/events/sample/edit', 'Edit Event'],
])('student presentation reserves %s without implementing the feature', (path, title) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes variant="student" />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { name: title, level: 1 })).toBeTruthy();
  expect(screen.getByText('Reserved route · feature not implemented')).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('unknown routes offer a real return-home link', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/unknown']}>
      <AppRoutes />
    </MemoryRouter>,
  );
  expect(screen.getByRole('heading', { name: 'Page not found' })).toBeTruthy();
  await user.click(screen.getByRole('link', { name: 'Back to Home' }));
  expect(screen.getByRole('heading', { name: 'Home', level: 1 })).toBeTruthy();
});

test('messaging list/detail routes use the shared frame', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={['/messages']}>
      <AppRoutes variant="student" />
    </MemoryRouter>,
  );
  await user.click(screen.getByRole('link', { name: 'Open sample conversation layout' }));
  expect(screen.getByRole('heading', { name: 'Conversation', level: 1 })).toBeTruthy();
  expect(screen.queryByRole('complementary', { name: 'Discovery' })).toBeNull();
  await user.click(screen.getByRole('link', { name: 'Back to conversations' }));
  expect(screen.getByRole('heading', { name: 'Messages', level: 1 })).toBeTruthy();
});
