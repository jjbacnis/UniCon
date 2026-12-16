/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import type { ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
export function EmailForm({
  email,
  onEmail,
  onSubmit,
  pending,
  available,
  guestAction,
}: {
  email: string;
  onEmail: (value: string) => void;
  onSubmit: () => void;
  pending: boolean;
  available: boolean;
  guestAction?: ReactNode;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="unicon-auth-form"
    >
      <div className="unicon-auth-fields">
        <Input
          label="Student email"
          type="email"
          autoComplete="email"
          placeholder="you@university.edu"
          required
          pattern="[ -~]+"
          maxLength={320}
          value={email}
          onChange={(event) => {
            event.target.setCustomValidity(
              event.target.value.trim().length > 254 ? 'Email must be at most 254 characters.' : '',
            );
            onEmail(event.target.value);
          }}
          disabled={pending || !available}
        />
      </div>
      <div className="unicon-auth-controls">
        <Button type="submit" loading={pending} disabled={!available || !email.trim()}>
          Continue
        </Button>
        {guestAction}
      </div>
    </form>
  );
}
