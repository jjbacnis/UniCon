/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Defines the shared route tree once; student variant is presentation, not authentication.
 */

import { Link, Navigate, Route, Routes, useSearchParams } from 'react-router';
import { ApplicationLayout } from '../layouts/ApplicationLayout';
import { MessagingLayout } from '../layouts/MessagingLayout';
import { PlaceholderPage } from '../pages/PlaceholderPage';
import { UnavailablePage } from '../pages/UnavailablePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { appPath } from './navigation';
import type { ShellVariant } from './navigation';
import { AuthPage } from '../features/auth/AuthPage';
import type { AuthAdapter, VerifiedIdentity } from '../features/auth/auth.types';
import { ProfilePage } from '../features/profile/ProfilePage';
import { FeedPage } from '../features/posts/FeedPage';
import { RouteNavigationEffects } from './RouteNavigationEffects';

type RoutePreview = { path: string; title: string; studentOnly?: boolean; reserved?: boolean };

const pageRoutes: RoutePreview[] = [
  { path: 'notifications', title: 'Notifications', studentOnly: true },
  { path: 'settings', title: 'Settings and Privacy', studentOnly: true },
  { path: 'events/:eventId', title: 'Event details' },
  { path: 'profiles/:userId', title: 'Other student profile', studentOnly: true, reserved: true },
  { path: 'posts/:postId', title: 'Post details', reserved: true },
  { path: 'events/:eventId/history', title: 'Event history', studentOnly: true, reserved: true },
  { path: 'events/:eventId/edit', title: 'Edit Event', studentOnly: true, reserved: true },
  { path: 'about', title: 'About Unicon' },
  { path: 'privacy', title: 'Privacy' },
  { path: 'terms', title: 'Terms' },
  { path: 'contact', title: 'Contact' },
];

function FeedPlaceholder({ basePath }: { basePath: string }) {
  const [parameters] = useSearchParams();
  const tab = parameters.get('tab');
  const selected = tab === 'events' || tab === 'posts' ? tab : 'for-you';
  return (
    <PlaceholderPage
      title="Home"
      description="The Feed will appear here. These are navigation and layout placeholders, not fetched publications."
    >
      <nav className="unicon-feed-tabs" aria-label="Feed navigation">
        {[
          ['for-you', 'For you'],
          ['events', 'Events'],
          ['posts', 'Posts'],
        ].map(([value, label]) => (
          <Link
            key={value}
            to={appPath(basePath, `feed?tab=${value}`)}
            aria-current={selected === value ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      <ul className="unicon-route-links">
        <li>
          <Link to={appPath(basePath, 'events/sample-event')}>Preview Event route</Link>
        </li>
        <li>
          <Link to={appPath(basePath, 'posts/sample-post')}>Reserved Post route</Link>
        </li>
      </ul>
    </PlaceholderPage>
  );
}

export function AppRoutes({
  privateScope = 'guest',
  real = false,
  variant = 'guest',
  basePath = '',
  authAdapter,
  onAuthComplete = () => {},
}: {
  privateScope?: string;
  real?: boolean;
  authAdapter?: AuthAdapter;
  onAuthComplete?: (identity: VerifiedIdentity) => void;
  variant?: ShellVariant;
  basePath?: string;
}) {
  const studentPresentation = variant === 'student';
  return (
    <>
      <RouteNavigationEffects />
      <Routes>
        <Route
          path="auth"
          element={
            <AuthPage basePath={basePath} adapter={authAdapter} onComplete={onAuthComplete} />
          }
        />
        <Route element={<ApplicationLayout variant={variant} basePath={basePath} />}>
          <Route
            index
            element={
              <Navigate
                to={appPath(basePath, real && !studentPresentation ? 'auth' : 'feed')}
                replace
              />
            }
          />
          <Route
            path="feed"
            element={
              real ? <FeedPage key={privateScope} /> : <FeedPlaceholder basePath={basePath} />
            }
          />
          <Route
            path="profile"
            element={
              real && studentPresentation ? (
                <ProfilePage key={privateScope} />
              ) : studentPresentation ? (
                <PlaceholderPage title="Profile" />
              ) : (
                <UnavailablePage basePath={basePath} />
              )
            }
          />
          {pageRoutes.map(({ path, title, studentOnly, reserved }) => (
            <Route
              key={path}
              path={path}
              element={
                studentOnly && !studentPresentation ? (
                  <UnavailablePage basePath={basePath} />
                ) : (
                  <PlaceholderPage title={title} reserved={reserved ?? false} />
                )
              }
            />
          ))}
          {!studentPresentation && (
            <Route path="messages/*" element={<UnavailablePage basePath={basePath} />} />
          )}
          <Route path="*" element={<NotFoundPage basePath={basePath} />} />
        </Route>
        {studentPresentation && (
          <Route element={<ApplicationLayout variant={variant} basePath={basePath} messaging />}>
            <Route path="messages" element={<MessagingLayout basePath={basePath} />}>
              <Route
                index
                element={
                  <div className="unicon-placeholder__surface">
                    <h2>Select a conversation</h2>
                    <p>
                      Choose the sample route to check the conversation frame. No conversations are
                      loaded.
                    </p>
                  </div>
                }
              />
              <Route
                path=":conversationId"
                element={
                  <div className="unicon-placeholder__surface">
                    <h2>Conversation area</h2>
                    <p>
                      Conversation header, messages and composer will be implemented in FE-07. No
                      messages are sent or stored.
                    </p>
                  </div>
                }
              />
            </Route>
          </Route>
        )}
      </Routes>
    </>
  );
}
