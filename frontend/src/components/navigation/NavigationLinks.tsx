/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shares actual navigation markup across sidebar, bottom navigation and mobile dialog.
 */

import { NavLink } from 'react-router';
import type { NavigationItem } from '../../app/navigation';

export function NavigationLinks({
  items,
  compact = false,
  onNavigate,
}: {
  items: NavigationItem[];
  compact?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <>
      {items.map(({ label, to, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          title={label}
          onClick={onNavigate}
          className={({ isActive }) =>
            `unicon-nav-link${isActive ? ' unicon-nav-link--active' : ''}${compact ? ' unicon-nav-link--compact' : ''}`
          }
        >
          <Icon className="unicon-nav-icon" aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </>
  );
}
