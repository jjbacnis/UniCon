/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Keeps production private destinations unavailable until real authentication is integrated.
 */

import { Link } from 'react-router';
import { appPath } from '../app/navigation';
import { PlaceholderPage } from './PlaceholderPage';

export function UnavailablePage({ basePath }: { basePath: string }) {
  return (
    <PlaceholderPage
      title="This section is not available yet"
      description="Real authentication and feature integration are not connected. No private content is loaded."
    >
      <Link to={appPath(basePath, 'feed')}>Back to Home</Link>
    </PlaceholderPage>
  );
}
