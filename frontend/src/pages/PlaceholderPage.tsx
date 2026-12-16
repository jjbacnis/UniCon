/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Provides explicit, minimal route destinations without pretending to implement features.
 */

import type { ReactNode } from 'react';

export function PlaceholderPage({
  title,
  description,
  children,
  reserved = false,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
  reserved?: boolean;
}) {
  return (
    <section className="unicon-placeholder">
      <p className="unicon-shell-caption">
        {reserved
          ? 'Reserved route · feature not implemented'
          : 'Application shell · route preview'}
      </p>
      <h1 className="unicon-shell-title" tabIndex={-1}>
        {title}
      </h1>
      {children}
      <div className="unicon-placeholder__surface">
        <h2>{reserved ? 'Reserved for a future screen' : 'A place for what comes next'}</h2>
        <p>
          {description ??
            'This placeholder checks navigation and layout. Feature content is not implemented.'}
        </p>
      </div>
    </section>
  );
}
