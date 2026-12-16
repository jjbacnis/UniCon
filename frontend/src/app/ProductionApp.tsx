/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Connects shared auth presentation to the existing runtime without weakening browser fences.
 */

import { useEffect, useMemo, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { useAuthRuntime, useAuthSnapshot } from './AppProviders';
import { AppRoutes } from './AppRoutes';
import { AuthEntry } from '../features/auth/AuthEntry';
import { createRealAuthAdapter } from '../features/auth/realAuthAdapter';
import { Button } from '../components/ui/Button';
import './Mvp.css';

export function ProductionApp() {
  const runtime = useAuthRuntime();
  const state = useAuthSnapshot();
  const adapter = useMemo(() => createRealAuthAdapter(runtime), [runtime]);
  const location = useLocation();
  const navigate = useNavigate();
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (state.status !== 'bootstrapping') setStarted(true);
  }, [state.status]);
  const suspended = state.failure?.code === 'PAGE_SUSPENDED';
  const [authBoundary, setAuthBoundary] = useState('initial');
  useEffect(() => {
    // Local callback generations also change on suspend/resume; they are not logout boundaries.
    if (suspended) return;
    if (state.status === 'guest') {
      try {
        const fence = runtime.coordinator.read();
        if (fence.phase === 'signedOut') {
          setAuthBoundary(`signedOut:${fence.lineageId}:${fence.lifecycleId}`);
        }
      } catch {
        setAuthBoundary(`blocked:${state.generation}`);
      }
    } else if (state.failure?.kind === 'coordination') {
      setAuthBoundary(`blocked:${state.generation}`);
    }
  }, [runtime, state.status, state.generation, state.failure?.kind, suspended]);
  const [isolated, setIsolated] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const missing = state.failure?.code === 'COORDINATION_RECORD_MISSING';
  const formRejection =
    state.failure?.kind === 'http' &&
    [
      'OTP_INVALID',
      'OTP_EXPIRED',
      'OTP_CHALLENGE_LOCKED',
      'RATE_LIMIT_EXCEEDED',
      'SESSION_LIMIT_REACHED',
      'REGISTRATION_UNAVAILABLE',
      'VALIDATION_ERROR',
    ].includes(state.failure.code);
  const privateScope = `${state.generation}:${state.userId ?? 'guest'}`;
  const blocked =
    !started ||
    (state.status === 'temporarilyUnavailable' &&
      state.failure?.kind === 'coordination' &&
      !suspended);
  // Keep AuthFlow mounted while verification/completion temporarily publishes bootstrapping.
  const complete = () => {
    void navigate('/profile', { replace: true });
  };
  async function initialize() {
    if (!isolated || pending) return;
    setPending(true);
    setProblem('');
    try {
      await runtime.initializeFreshContext();
      await runtime.bootstrap();
    } catch {
      setProblem(
        'Could not initialize authentication. Do not clear existing browser data to retry.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <AuthEntry key={authBoundary} adapter={blocked ? undefined : adapter} onComplete={complete}>
      {state.status === 'temporarilyUnavailable' && !formRejection && !suspended && (
        <aside className="unicon-mvp unicon-mvp-notice" aria-label="Authentication status">
          <p role="status">
            Authentication is temporarily unavailable. Your session has not been restored.
          </p>
          {missing ? (
            <>
              <p>
                First visit: open a new isolated browser profile or a fresh private browsing session
                with no existing Unicon tabs or cookies. Missing browser data alone does not prove
                this is a fresh session.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={isolated}
                  onChange={(event) => setIsolated(event.target.checked)}
                />{' '}
                I am using a newly isolated browser context with no previous Unicon cookies or tabs.
              </label>
              <Button
                disabled={!isolated}
                loading={pending}
                onClick={() => {
                  void initialize();
                }}
              >
                Initialize this fresh context
              </Button>
            </>
          ) : blocked ? (
            <p>
              Use a new isolated browser context to sign in again. Existing or uncertain
              coordination data cannot be reset here.
            </p>
          ) : (
            <Button
              onClick={() => {
                void runtime.bootstrap().catch(() => {});
              }}
            >
              Retry session restoration
            </Button>
          )}
          <Button
            variant="text"
            onClick={() => {
              void runtime
                .logout()
                .catch(() =>
                  setProblem(
                    'Cleanup could not be confirmed. Use a newly isolated browser context.',
                  ),
                );
            }}
          >
            Try session cleanup logout
          </Button>
          {problem && <p role="alert">{problem}</p>}
          <small>Reference: {state.failure?.code ?? 'UNAVAILABLE'}</small>
        </aside>
      )}
      {(state.status === 'bootstrapping' || suspended) && (
        <p className="unicon-mvp" role="status">
          Checking session…
        </p>
      )}
      {state.status === 'full' && location.pathname === '/auth' && (
        <Navigate to="/profile" replace />
      )}
      {state.status === 'onboarding' && location.pathname !== '/auth' && (
        <Navigate to="/auth" replace />
      )}
      {location.pathname === '/' && state.status !== 'bootstrapping' && (
        <Navigate to={state.status === 'full' ? '/feed' : '/auth'} replace />
      )}
      <AppRoutes
        variant={state.status === 'full' ? 'student' : 'guest'}
        {...(!blocked ? { authAdapter: adapter } : {})}
        onAuthComplete={complete}
        privateScope={privateScope}
        real
      />
    </AuthEntry>
  );
}
