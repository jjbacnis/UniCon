/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
export function EmailForm({
  email,
  onEmail,
  onSubmit,
  pending,
  available,
}: {
  email: string;
  onEmail: (value: string) => void;
  onSubmit: () => void;
  pending: boolean;
  available: boolean;
}) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="unicon-auth-form"
    >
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
      <Button type="submit" loading={pending} disabled={!available || !email.trim()}>
        Continue
      </Button>
    </form>
  );
}
