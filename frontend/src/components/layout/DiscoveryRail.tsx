/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Marks future discovery regions without synthetic accounts, counters or feature adapters.
 */

import { useAuthEntry } from '../../features/auth/AuthEntry';
import { Link } from 'react-router';
import { appPath } from '../../app/navigation';
import type { ShellVariant } from '../../app/navigation';
import './DiscoveryRail.css';

export function DiscoveryRail({ variant, basePath }: { variant: ShellVariant; basePath: string }) {
  const openAuth = useAuthEntry();
  return (
    <aside className="unicon-discovery" aria-label="Discovery">
      {variant === 'guest' ? (
        <section className="unicon-discovery__panel unicon-stack">
          <h2>Be part of what happens next</h2>
          <p>Join Unicon to connect with students.</p>
          <Link
            className="unicon-discovery__link"
            to={appPath(basePath, 'auth')}
            onClick={(event) => {
              if (
                openAuth &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey
              ) {
                event.preventDefault();
                openAuth();
              }
            }}
          >
            Join Unicon
          </Link>
        </section>
      ) : (
        <section className="unicon-discovery__panel unicon-stack">
          <h2>Expand your circle</h2>
          <p>People suggestions will appear here.</p>
          <span className="unicon-shell-caption">Layout placeholder · no account data</span>
        </section>
      )}
      <section className="unicon-discovery__panel unicon-stack">
        <h2>Don’t miss out</h2>
        <p>Public Event discovery will appear here.</p>
        <Link to={appPath(basePath, 'feed?tab=events')}>Explore Events</Link>
      </section>
      <section className="unicon-discovery__panel unicon-stack">
        <h2>Trending event tags</h2>
        <p>Tags will appear here once discovery is connected.</p>
      </section>
    </aside>
  );
}
