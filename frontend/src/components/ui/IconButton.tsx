/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Provides a compact icon-only action with a required accessible name.
 */

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import './IconButton.css';

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> & {
  label: string;
  children: ReactNode;
};

export function IconButton({
  label,
  children,
  className = '',
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button {...props} type={type} aria-label={label} className={`unicon-icon-button ${className}`}>
      {children}
    </button>
  );
}
