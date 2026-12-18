/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Keeps unauthenticated private destinations unavailable without revealing student content.
 */

import { Link } from 'react-router';
import { appPath } from '../app/navigation';
import { PlaceholderPage } from './PlaceholderPage';

export function UnavailablePage({ basePath }: { basePath: string }) {
  return (
    <PlaceholderPage
      title="This section is not available yet"
      description="Sign in and complete your profile to access private content. Some features are still under development."
    >
      <Link to={appPath(basePath, 'feed')}>Back to Home</Link>
    </PlaceholderPage>
  );
}
