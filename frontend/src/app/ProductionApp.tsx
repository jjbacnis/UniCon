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
  const recovering = state.status === 'bootstrapping' || state.status === 'temporarilyUnavailable';
  // OTP/setup submissions and their correctable errors belong to the already mounted form.
  const activeAuthForm = location.pathname === '/auth' && state.credentialOperation !== undefined;
  const [authBoundary, setAuthBoundary] = useState('initial');
  useEffect(() => {
    if (state.status === 'guest') {
      try {
        const fence = runtime.coordinator.read();
        if (fence.phase === 'signedOut') {
          setAuthBoundary(`signedOut:${fence.lineageId}:${fence.lifecycleId}`);
          if (!['initialize', 'logout', 'selfRevoke'].includes(fence.kind))
            void navigate('/auth', { replace: true });
        }
      } catch {
        setAuthBoundary(`blocked:${state.generation}`);
      }
    }
  }, [runtime, state.status, state.generation, navigate]);
  const privateScope = `${state.generation}:${state.userId ?? 'guest'}`;
  // Keep AuthFlow mounted while verification/completion temporarily publishes bootstrapping.
  const complete = () => {
    void navigate('/profile', { replace: true });
  };
  return (
    <AuthEntry key={authBoundary} adapter={adapter} onComplete={complete}>
      {state.status === 'full' && location.pathname === '/auth' && (
        <Navigate to="/profile" replace />
      )}
      {state.status === 'onboarding' && location.pathname !== '/auth' && (
        <Navigate to="/auth" replace />
      )}
      {location.pathname === '/' && !recovering && (
        <Navigate to={state.status === 'full' ? '/feed' : '/auth'} replace />
      )}
      {recovering && !activeAuthForm && (
        <main className="unicon-mvp unicon-mvp-notice" aria-label="Session recovery">
          <p role="status">
            {state.status === 'bootstrapping'
              ? 'Restoring your session…'
              : 'Your session is temporarily unavailable. Please try again.'}
          </p>
          {state.status === 'temporarilyUnavailable' && (
            <Button onClick={() => void runtime.bootstrap().catch(() => {})}>Try again</Button>
          )}
        </main>
      )}
      {/* Retain public OTP form state while hiding guest navigation during restoration. */}
      <div hidden={recovering && !activeAuthForm}>
        {(!recovering || location.pathname === '/auth') && (
          <AppRoutes
            variant={state.status === 'full' ? 'student' : 'guest'}
            authAdapter={adapter}
            onAuthComplete={complete}
            privateScope={privateScope}
            real
          />
        )}
      </div>
    </AuthEntry>
  );
}
