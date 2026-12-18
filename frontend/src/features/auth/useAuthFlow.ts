/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { useEffect, useRef, useState } from 'react';
import { AuthFlowError } from './auth.types';
import type {
  AuthAdapter,
  AuthStep,
  AuthProblem,
  Challenge,
  VerifiedIdentity,
  ProfileDraft,
} from './auth.types';

export function useAuthFlow(
  adapter: AuthAdapter | undefined,
  onComplete: (identity: VerifiedIdentity) => void,
) {
  const [step, setStep] = useState<AuthStep>(() => {
    const saved = adapter?.currentIdentity?.();
    return saved && (!saved.complete || saved.sessionScope === 'onboarding') ? 'setup' : 'email';
  });
  const [email, setEmail] = useState('');
  const [challenge, setChallenge] = useState<Challenge>();
  const [identity, setIdentity] = useState<VerifiedIdentity | undefined>(() =>
    adapter?.currentIdentity?.(),
  );
  const [problem, setProblem] = useState<AuthProblem | undefined>(() =>
    adapter?.currentProblem?.(),
  );
  const [pending, setPending] = useState<string>();
  const [now, setNow] = useState(() => adapter?.now() ?? Date.now());
  const generation = useRef(0);
  const busy = useRef(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(adapter?.now() ?? Date.now()), 250);
    return () => {
      window.clearInterval(timer);
      generation.current += 1;
      busy.current = false;
    };
  }, [adapter]);

  useEffect(() => {
    const saved = adapter?.currentIdentity?.();
    if (step === 'email' && saved && (!saved.complete || saved.sessionScope === 'onboarding')) {
      setIdentity(saved);
      setStep('setup');
    }
  });

  async function run(name: string, work: () => Promise<void>) {
    if (!adapter || busy.current) return;
    busy.current = true;
    const current = generation.current;
    setPending(name);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      if (current === generation.current)
        setProblem(
          error instanceof AuthFlowError
            ? error.problem
            : {
                kind: 'unavailable',
                message: 'Authentication is temporarily unavailable. Please try again.',
              },
        );
    } finally {
      if (current === generation.current) {
        busy.current = false;
        setPending(undefined);
        setNow(adapter.now());
      }
    }
  }
  function changeEmail() {
    generation.current += 1;
    busy.current = false;
    setPending(undefined);
    setProblem(undefined);
    setChallenge(undefined);
    setIdentity(undefined);
    setStep('email');
  }
  function request() {
    const current = generation.current;
    return run('request', async () => {
      if (!adapter) return;
      const result = await adapter.request(email.trim().toLowerCase());
      if (current !== generation.current) return;
      setChallenge(result);
      setEmail(email.trim().toLowerCase());
      setStep('verification');
    });
  }
  function resend() {
    const current = generation.current;
    return run('resend', async () => {
      if (!adapter || !challenge) return;
      const result = await adapter.resend(challenge.challengeId);
      if (current === generation.current) setChallenge(result);
    });
  }
  function verify(code: string) {
    const current = generation.current;
    return run('verify', async () => {
      if (!adapter || !challenge) return;
      const result = await adapter.verify(challenge.challengeId, code);
      if (current !== generation.current) return;
      setIdentity(result);
      if (result.complete && result.sessionScope !== 'onboarding') onComplete(result);
      else setStep('setup');
    });
  }
  function complete(profile: ProfileDraft) {
    const current = generation.current;
    return run('complete', async () => {
      if (!adapter) return;
      const result = await adapter.complete(profile);
      if (current === generation.current && result.complete && result.sessionScope !== 'onboarding')
        onComplete(result);
    });
  }
  return {
    step,
    email,
    setEmail,
    challenge,
    identity,
    problem,
    pending,
    now,
    request,
    resend,
    verify,
    complete,
    changeEmail,
  };
}
