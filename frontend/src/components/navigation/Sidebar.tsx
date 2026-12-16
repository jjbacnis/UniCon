/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Renders full or compact reference navigation without identity or permission state.
 */

import { Link } from 'react-router';
import logo from '../../assets/branding/logo.svg';
import brandIcon from '../../assets/branding/icon.svg';
import { navigationItems, secondaryNavigation, appPath } from '../../app/navigation';
import type { ShellVariant } from '../../app/navigation';
import { NavigationLinks } from './NavigationLinks';
import './Navigation.css';

export function Sidebar({
  variant,
  basePath,
  compact = false,
}: {
  variant: ShellVariant;
  basePath: string;
  compact?: boolean;
}) {
  return (
    <div className={`unicon-sidebar${compact ? ' unicon-sidebar--compact' : ''}`}>
      <Link
        to={appPath(basePath, 'feed')}
        className="unicon-sidebar__brand"
        aria-label="Unicon home"
      >
        <img className="unicon-sidebar__logo" src={logo} width="144" height="46" alt="" />
        <img className="unicon-sidebar__icon" src={brandIcon} width="44" height="43" alt="" />
      </Link>
      <nav className="unicon-sidebar__primary" aria-label="Main navigation">
        <NavigationLinks items={navigationItems(variant, basePath)} />
      </nav>
      <nav className="unicon-sidebar__secondary" aria-label="Additional navigation">
        <NavigationLinks items={secondaryNavigation(variant, basePath)} />
      </nav>
    </div>
  );
}
