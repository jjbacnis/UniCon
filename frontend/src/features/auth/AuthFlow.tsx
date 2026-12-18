/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';
import icon from '../../assets/branding/icon.svg';
import { FormMessage } from '../../components/ui/FormMessage';
import { EmailForm } from './EmailForm';
import { OtpForm } from './OtpForm';
import { SetupProfileForm } from './SetupProfileForm';
import { useAuthFlow } from './useAuthFlow';
import type { AuthAdapter, AuthStep, VerifiedIdentity } from './auth.types';
export function AuthFlow({
  adapter,
  modal = false,
  onComplete,
  onStepChange,
  guestPath,
}: {
  adapter: AuthAdapter | undefined;
  modal?: boolean;
  onComplete: (identity: VerifiedIdentity) => void;
  onStepChange?: (step: AuthStep) => void;
  guestPath?: string;
}) {
  const flow = useAuthFlow(adapter, onComplete);
  useLayoutEffect(() => {
    onStepChange?.(flow.step);
  }, [flow.step, onStepChange]);
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(flow.step);
  useEffect(() => {
    // Initial page load keeps native focus; only an actual flow transition moves it.
    if (previousStep.current !== flow.step) heading.current?.focus({ preventScroll: true });
    previousStep.current = flow.step;
  }, [flow.step]);
  const title =
    flow.step === 'email' ? (
      modal ? (
        'Join Unicon'
      ) : (
        <>
          Be part of what happens <span>next</span>
        </>
      )
    ) : flow.step === 'verification' ? (
      'Check your email'
    ) : (
      'Let’s get to know you'
    );
  const guestAction = guestPath ? (
    <Link className="unicon-auth-guest" to={guestPath}>
      Continue as a guest
    </Link>
  ) : undefined;
  return (
    <div
      data-step={flow.step}
      className={`unicon-auth-flow${modal ? ' unicon-auth-flow--modal' : ''}${flow.step !== 'setup' ? ' unicon-auth-flow--sign-in' : ''}`}
    >
      {modal && flow.step !== 'setup' && <img className="unicon-auth-mark" src={icon} alt="" />}
      <header className="unicon-auth-flow__header">
        <h1 ref={heading} tabIndex={0}>
          {title}
        </h1>
        {modal && flow.step === 'email' && (
          <p className="unicon-auth-subtitle">
            Be part of what happens <span>next</span>
          </p>
        )}
        {!adapter && (
          <p role="status">Authentication is not available yet. Please continue as a guest.</p>
        )}
        {flow.problem && (
          <div role="alert">
            <FormMessage id="auth-error" error>
              {flow.problem.message}
            </FormMessage>
          </div>
        )}
        {flow.step === 'verification' && (
          <p className="unicon-auth-subtitle">
            Enter the 6-digit code sent to
            <br />
            <strong>{flow.email}</strong>
          </p>
        )}
      </header>
      {flow.step === 'email' && (
        <EmailForm
          email={flow.email}
          onEmail={flow.setEmail}
          onSubmit={() => {
            void flow.request();
          }}
          guestAction={guestAction}
          available={!!adapter && (flow.problem?.retryAt ?? 0) <= flow.now}
          pending={!!flow.pending}
        />
      )}
      {flow.step === 'verification' && flow.challenge && (
        <>
          <OtpForm
            challenge={flow.challenge}
            now={flow.now}
            problem={flow.problem}
            pending={flow.pending}
            onVerify={(code) => {
              void flow.verify(code);
            }}
            onResend={() => {
              void flow.resend();
            }}
            onChangeEmail={flow.changeEmail}
          />
        </>
      )}
      {flow.step === 'setup' && flow.identity && (
        <SetupProfileForm
          guestAction={guestAction}
          identity={flow.identity}
          avatarPreview={adapter?.supportsAvatarPreview !== false}
          pending={!!flow.pending}
          onSubmit={(profile) => {
            void flow.complete(profile);
          }}
        />
      )}
    </div>
  );
}
