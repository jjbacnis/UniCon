/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Provides primary and compact text actions with native disabled and pending semantics.
 */

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Spinner } from './Spinner';
import './Button.css';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  children: ReactNode;
  variant?: 'primary' | 'text';
  loading?: boolean;
};

export function Button({
  children,
  variant = 'primary',
  loading = false,
  disabled = false,
  type = 'button',
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={`unicon-button unicon-button--${variant} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      <span className="unicon-button__label">{children}</span>
      {loading && (
        <span className="unicon-button__progress">
          <Spinner />
        </span>
      )}
    </button>
  );
}
