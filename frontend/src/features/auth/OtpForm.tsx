/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { OtpInput } from './OtpInput';
import type { Challenge, AuthProblem } from './auth.types';
function remaining(deadline: number, now: number) {
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
}
export function OtpForm({
  challenge,
  now,
  problem,
  pending,
  onVerify,
  onResend,
  onChangeEmail,
}: {
  challenge: Challenge;
  now: number;
  problem: AuthProblem | undefined;
  pending: string | undefined;
  onVerify: (code: string) => void;
  onResend: () => void;
  onChangeEmail: () => void;
}) {
  const [code, setCode] = useState('');
  const expired = now >= challenge.expiresAt || problem?.kind === 'expired';
  const locked = problem?.kind === 'locked';
  const limited = problem?.kind === 'rateLimit';
  const waiting = (problem?.retryAt ?? 0) > now;
  const resendAt = Math.max(challenge.resendAvailableAt, problem?.retryAt ?? 0);
  return (
    <form
      className="unicon-auth-form"
      onSubmit={(event) => {
        event.preventDefault();
        onVerify(code);
      }}
    >
      <div className="unicon-auth-fields">
        <OtpInput
          value={code}
          onChange={setCode}
          disabled={!!pending || expired || locked || (limited && waiting)}
          invalid={problem?.kind === 'invalid'}
        />
        {expired && <p role="status">This code has expired. Change email to request a new code.</p>}
        {locked && (
          <p role="status">
            Verification is temporarily locked.
            {waiting
              ? ` Try a new request in ${remaining(resendAt, now)}.`
              : ' You can request a new code now.'}
          </p>
        )}
        {limited && waiting && (
          <p role="status">Rate limit. Try again in {remaining(resendAt, now)}.</p>
        )}
      </div>
      <div className="unicon-auth-controls">
        <Button
          type="submit"
          loading={pending === 'verify'}
          disabled={
            !!pending || !/^[0-9]{6}$/.test(code) || expired || locked || (limited && waiting)
          }
        >
          Verify
        </Button>
        <div className="unicon-auth-actions">
          <Button
            variant="text"
            loading={pending === 'resend'}
            disabled={!!pending || expired || locked || now < resendAt}
            onClick={onResend}
          >
            {now < resendAt ? `Resend in ${remaining(resendAt, now)}` : 'Resend code'}
          </Button>
          <Button variant="text" onClick={onChangeEmail}>
            Change email
          </Button>
        </div>
      </div>
    </form>
  );
}
