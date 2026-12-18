/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Connects persistent hint/error text to form controls without duplicate live announcements.
 */

import type { ReactNode } from 'react';
import './FormMessage.css';

type FormMessageProps = { id: string; children: ReactNode; error?: boolean };

export function FormMessage({ id, children, error = false }: FormMessageProps) {
  return (
    <p id={id} className={`unicon-form-message${error ? ' unicon-form-message--error' : ''}`}>
      {error && <span className="unicon-sr-only">Error: </span>}
      {children}
    </p>
  );
}
