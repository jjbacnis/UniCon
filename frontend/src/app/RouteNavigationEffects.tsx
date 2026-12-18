/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Updates title, heading focus and scroll after route transitions and modal cleanup.
 */

import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';

export function RouteNavigationEffects() {
  const location = useLocation();
  const { pathname, search, key } = location;
  const initialEntry = useRef({ key, navigated: false });
  const state: unknown = location.state;
  const preserve = !!(
    state &&
    typeof state === 'object' &&
    'preserveAuthPage' in state &&
    state.preserveAuthPage === true
  );
  useEffect(() => {
    if (key !== initialEntry.current.key) initialEntry.current.navigated = true;
    // Run after native mobile-dialog cleanup so return-focus cannot override the new heading.
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('main h1');
      document.title = `${heading?.textContent ?? 'Unicon'} · Unicon`;
      // Refreshing AuthPage should not highlight its title. Keep focus for SPA navigation.
      const initialAuthPage =
        !initialEntry.current.navigated && heading?.closest('.unicon-auth-page');
      if (!initialAuthPage) heading?.focus({ preventScroll: true });
      if (!preserve) window.scrollTo({ top: 0, behavior: 'instant' });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, search, preserve, key]);
  return null;
}
