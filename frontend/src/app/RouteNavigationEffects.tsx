/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Updates title, heading focus and scroll after route transitions and modal cleanup.
 */

import { useEffect } from 'react';
import { useLocation } from 'react-router';

export function RouteNavigationEffects() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    // Run after native mobile-dialog cleanup so return-focus cannot override the new heading.
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('main h1');
      document.title = `${heading?.textContent ?? 'Unicon'} · Unicon`;
      heading?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, search]);
  return null;
}
