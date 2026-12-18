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
import './Mvp.css';

export function ProductionApp() {
  const runtime = useAuthRuntime();
  const state = useAuthSnapshot();
  const adapter = useMemo(() => createRealAuthAdapter(runtime), [runtime]);
  const location = useLocation();
  const navigate = useNavigate();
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
    }
  }, [runtime, state.status, state.generation, state.failure?.kind, suspended]);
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
      {location.pathname === '/' && state.status !== 'bootstrapping' && (
        <Navigate to={state.status === 'full' ? '/feed' : '/auth'} replace />
      )}
      <AppRoutes
        variant={state.status === 'full' ? 'student' : 'guest'}
        authAdapter={adapter}
        onAuthComplete={complete}
        privateScope={privateScope}
        real
      />
    </AuthEntry>
  );
}
