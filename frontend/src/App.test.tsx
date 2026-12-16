/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Checks accessible foundation content without backend access.
 */

import { render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import App from './App';

test('renders the foundation without making API requests', () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);

  render(<App />);

  const heading = screen.getByRole('heading', { name: 'Unicon', level: 1 });
  expect(screen.getByRole('main').contains(heading)).toBe(true);
  expect(fetchMock).not.toHaveBeenCalled();
});
