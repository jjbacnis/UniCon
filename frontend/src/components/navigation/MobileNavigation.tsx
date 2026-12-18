/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Closes the mobile menu on navigation and reuses the existing native Dialog.
 */

import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Menu } from 'lucide-react';
import logo from '../../assets/branding/logo.svg';
import { navigationItems, secondaryNavigation, appPath } from '../../app/navigation';
import type { ShellVariant } from '../../app/navigation';
import { IconButton } from '../ui/IconButton';
import { Dialog } from '../ui/Dialog';
import { NavigationLinks } from './NavigationLinks';
import './Navigation.css';

export function MobileNavigation({
  variant,
  basePath,
}: {
  variant: ShellVariant;
  basePath: string;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const navigationRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const navigation = navigationRef.current;
    const shell = navigation?.closest<HTMLElement>('.unicon-shell');
    if (!navigation || !shell || typeof ResizeObserver === 'undefined') return;
    // Measured padding keeps enlarged labels/safe-area clear of the content.
    const updateHeight = () =>
      shell.style.setProperty(
        '--mobile-navigation-height',
        `${navigation.getBoundingClientRect().height}px`,
      );
    const observer = new ResizeObserver(updateHeight);
    observer.observe(navigation);
    updateHeight();
    return () => {
      observer.disconnect();
      shell.style.removeProperty('--mobile-navigation-height');
    };
  }, []);
  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname, location.search]);

  return (
    <>
      <header className="unicon-mobile-header d-md-none">
        <Link to={appPath(basePath, 'feed')} aria-label="Unicon home">
          <img src={logo} width="112" height="36" alt="" />
        </Link>
        <IconButton
          label="Open navigation menu"
          aria-expanded={menuOpen}
          aria-haspopup="dialog"
          onClick={() => setMenuOpen(true)}
        >
          <Menu className="unicon-icon" aria-hidden="true" />
        </IconButton>
      </header>
      <nav
        ref={navigationRef}
        className="unicon-mobile-bottom d-md-none"
        aria-label="Mobile navigation"
      >
        <NavigationLinks items={navigationItems(variant, basePath)} compact />
      </nav>
      <Dialog open={menuOpen} onClose={() => setMenuOpen(false)} title="Navigation">
        <nav className="unicon-mobile-menu" aria-label="Menu navigation">
          <NavigationLinks
            items={[
              ...navigationItems(variant, basePath),
              ...secondaryNavigation(variant, basePath),
            ]}
            onNavigate={() => setMenuOpen(false)}
          />
          <Link to={appPath(basePath, 'privacy')} onClick={() => setMenuOpen(false)}>
            Privacy
          </Link>
          <Link to={appPath(basePath, 'terms')} onClick={() => setMenuOpen(false)}>
            Terms
          </Link>
          <Link to={appPath(basePath, 'contact')} onClick={() => setMenuOpen(false)}>
            Contact
          </Link>
        </nav>
      </Dialog>
    </>
  );
}
