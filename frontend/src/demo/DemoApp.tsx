/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Isolated memory-only demo authentication; no credentials or network requests.
 */

import { useEffect, useRef, useState } from 'react';
import { HashRouter, Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { AppRoutes } from '../app/AppRoutes';
import { AuthEntry } from '../features/auth/AuthEntry';
import { Avatar } from '../components/ui/Avatar';
import type { VerifiedIdentity } from '../features/auth/auth.types';
import { createDemoAuthAdapter } from './auth/demoAuthAdapter';
import { DemoAuthControls } from './auth/DemoAuthControls';
import './Demo.css';
function DemoComposition() {
  const location = useLocation();
  const screenRef = useRef<HTMLDivElement>(null);
  const routeState: unknown = location.state;
  const preservePage = !!(
    routeState &&
    typeof routeState === 'object' &&
    'preserveAuthPage' in routeState &&
    routeState.preserveAuthPage === true
  );
  useEffect(() => {
    if (!preservePage) screenRef.current?.scrollTo({ top: 0, behavior: 'instant' });
  }, [location.pathname, location.search, preservePage]);
  const navigate = useNavigate();
  const student = location.pathname.startsWith('/student');
  const basePath = student ? '/student' : '/guest';
  const [auth] = useState(createDemoAuthAdapter);
  const [identity, setIdentity] = useState<VerifiedIdentity>();
  const [resetKey, setResetKey] = useState(0);
  useEffect(() => {
    return () => {
      auth.dispose();
    };
  }, [auth]);
  function complete(result: VerifiedIdentity, modal: boolean) {
    const previousState: unknown = location.state;
    setIdentity(result);
    void navigate(
      modal
        ? {
            pathname: location.pathname.replace(/^\/guest(?=\/|$)/, '/student'),
            search: location.search,
            hash: location.hash,
          }
        : '/student/feed',
      {
        replace: true,
        state: modal
          ? {
              ...(previousState && typeof previousState === 'object' ? previousState : {}),
              preserveAuthPage: true,
            }
          : null,
      },
    );
  }
  return (
    <div className="unicon-demo">
      <div ref={screenRef} className="unicon-demo__screen">
        <AuthEntry key={resetKey} adapter={auth.adapter} onComplete={complete}>
          <Routes>
            <Route
              path={`${basePath}/*`}
              element={
                <AppRoutes
                  variant={student ? 'student' : 'guest'}
                  basePath={basePath}
                  authAdapter={auth.adapter}
                  onAuthComplete={(result) => complete(result, false)}
                />
              }
            />
            <Route path="*" element={<Navigate to="/guest/feed" replace />} />
          </Routes>
        </AuthEntry>
      </div>
      <details className="unicon-demo__toolbar">
        <summary title="Demo presentation controls">Demo</summary>
        <div className="unicon-demo__toolbar-content">
          <header className="unicon-demo__banner">
            <div>
              <strong>Unicon Demo</strong>
              <p>Presentation only · no real authentication or API connection</p>
            </div>
            {identity?.complete && (
              <div className="unicon-demo-identity">
                <Avatar
                  {...(identity.avatarUrl ? { src: identity.avatarUrl } : {})}
                  alt="Demo session avatar"
                />
                <span>{identity.firstName ?? 'Demo student'}</span>
              </div>
            )}
            <nav aria-label="Demo presentation">
              <Link to="/guest/feed" aria-current={!student ? 'page' : undefined}>
                Guest layout
              </Link>
              <Link to="/student/feed" aria-current={student ? 'page' : undefined}>
                Student layout
              </Link>
              <Link to={`${basePath}/auth`}>Welcome page</Link>
            </nav>
          </header>
          <DemoAuthControls
            auth={auth}
            onReset={() => {
              setIdentity(undefined);
              setResetKey((key) => key + 1);
              void navigate('/guest/auth', { replace: true });
            }}
          />
        </div>
      </details>
    </div>
  );
}
export function DemoApp() {
  return (
    <HashRouter>
      <DemoComposition />
    </HashRouter>
  );
}
