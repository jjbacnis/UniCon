/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shares social and messaging frames; variant selects presentation only, never authorization.
 */

import { useRef } from 'react';
import { Outlet } from 'react-router';
import type { ShellVariant } from '../app/navigation';
import { Sidebar } from '../components/navigation/Sidebar';
import { MobileNavigation } from '../components/navigation/MobileNavigation';
import { DiscoveryRail } from '../components/layout/DiscoveryRail';
import './ApplicationLayout.css';

type ApplicationLayoutProps = { variant: ShellVariant; basePath: string; messaging?: boolean };

export function ApplicationLayout({
  variant,
  basePath,
  messaging = false,
}: ApplicationLayoutProps) {
  const mainRef = useRef<HTMLElement>(null);

  return (
    <div className={`unicon-shell${messaging ? ' unicon-shell--messaging' : ''}`}>
      <a
        className="unicon-skip-link"
        href="#main-content"
        onClick={(event) => {
          // A fragment navigation would overwrite the route in HashRouter.
          event.preventDefault();
          mainRef.current?.focus({ preventScroll: true });
          mainRef.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
        }}
      >
        Skip to content
      </a>
      <MobileNavigation variant={variant} basePath={basePath} />
      <div className="unicon-shell__container container-fluid">
        <div className="row g-0">
          <div
            className={`d-none d-md-block ${messaging ? 'col-md-2 col-xl-1' : 'col-md-2 col-xl-3'}`}
          >
            <Sidebar variant={variant} basePath={basePath} compact={messaging} />
          </div>
          <main
            ref={mainRef}
            id="main-content"
            tabIndex={-1}
            className={`unicon-shell__main ${messaging ? 'col-12 col-md-10 col-xl-11' : 'col-12 col-md-10 col-xl-6'}`}
          >
            <Outlet />
          </main>
          {!messaging && (
            <div className="d-none d-xl-block col-xl-3 unicon-shell__rail">
              <DiscoveryRail variant={variant} basePath={basePath} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
