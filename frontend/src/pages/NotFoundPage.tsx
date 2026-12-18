/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Handles unmatched URLs with a clear return to the current composition home.
 */

import { Link } from 'react-router';
import { appPath } from '../app/navigation';
import { PlaceholderPage } from './PlaceholderPage';

export function NotFoundPage({ basePath }: { basePath: string }) {
  return (
    <PlaceholderPage
      title="Page not found"
      description="This route is not part of the current application shell."
    >
      <Link to={appPath(basePath, 'feed')}>Back to Home</Link>
    </PlaceholderPage>
  );
}
