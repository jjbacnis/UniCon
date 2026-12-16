/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Authentication presentation shared by page and modal; credentials remain outside UI.
 */

import type { ReactNode } from 'react';
import { useEffect, useId, useState } from 'react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import type { ProfileDraft, VerifiedIdentity } from './auth.types';
export function SetupProfileForm({
  identity,
  avatarPreview = true,
  pending,
  onSubmit,
  guestAction,
}: {
  identity: VerifiedIdentity;
  avatarPreview?: boolean;
  pending: boolean;
  onSubmit: (profile: ProfileDraft) => void;
  guestAction?: ReactNode;
}) {
  const [firstName, setFirstName] = useState(identity.firstName ?? '');
  const [lastName, setLastName] = useState(identity.lastName ?? '');
  const [avatar, setAvatar] = useState<File>();
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState('');
  const fileId = useId();
  useEffect(() => {
    if (!avatar) return;
    const url = URL.createObjectURL(avatar);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatar]);
  return (
    <form
      className="unicon-auth-form unicon-auth-form--profile"
      onSubmit={(event) => {
        event.preventDefault();
        if (firstName.trim())
          onSubmit({
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            ...(avatar ? { avatar } : {}),
          });
      }}
    >
      <div className="unicon-auth-fields">
        <div className="unicon-auth-photo">
          <Avatar
            {...(preview || identity.avatarUrl ? { src: preview ?? identity.avatarUrl } : {})}
            size="large"
            alt="Profile photo preview"
          />
          {!avatarPreview && <p>Profile photos are not available yet.</p>}
          {avatarPreview && (
            <>
              <label className="unicon-auth-photo__label" htmlFor={fileId}>
                Add profile photo
              </label>
              <input
                id={fileId}
                aria-label="Add profile photo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={pending}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  // Provisional demo preview limits; not an upload API contract.
                  if (
                    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
                    file.size > 5 * 1024 * 1024
                  ) {
                    setError('Choose a PNG, JPEG or WebP image up to 5 MiB.');
                    event.target.value = '';
                    return;
                  }
                  setError('');
                  setAvatar(file);
                }}
              />
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </div>
        <p className="unicon-auth-identity">
          {identity.email}
          <br />
          {identity.institution}
        </p>
        <div className="unicon-auth-names">
          <Input
            label="First name"
            autoComplete="given-name"
            placeholder="Enter your first name"
            maxLength={80}
            readOnly={identity.complete}
            required
            value={firstName}
            disabled={pending}
            onChange={(event) => setFirstName(event.target.value)}
          />
          <Input
            label="Last name (optional)"
            maxLength={80}
            readOnly={identity.complete}
            autoComplete="family-name"
            placeholder="Enter your last name"
            value={lastName}
            disabled={pending}
            onChange={(event) => setLastName(event.target.value)}
          />
        </div>
      </div>
      <div className="unicon-auth-controls">
        <Button type="submit" loading={pending} disabled={!firstName.trim()}>
          Join Unicon
        </Button>
        <p className="unicon-auth-note">You can add more profile details later.</p>
        {guestAction}
      </div>
    </form>
  );
}
