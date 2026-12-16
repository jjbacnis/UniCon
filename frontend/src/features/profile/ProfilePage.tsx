/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Displays and edits the current self profile through fenced P6 APIs and the private Query cache.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuthRuntime, useAuthSnapshot } from '../../app/AppProviders';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { createProfileApi } from './api/profile.api';
import { profilePatchSchema, type ProfilePatch, type SelfProfile } from './api/profile.contracts';

function values(profile: SelfProfile) {
  return {
    firstName: profile.firstName ?? '',
    lastName: profile.lastName ?? '',
    birthday: profile.birthday ?? '',
    bio: profile.bio ?? '',
    program: profile.education.program ?? '',
    semester: profile.education.semester?.toString() ?? '',
    expectedGraduation: profile.education.expectedGraduation ?? '',
    homeCountry: profile.lifestyle.homeCountry ?? '',
    city: profile.lifestyle.city ?? '',
    housing: profile.lifestyle.housing ?? '',
    languages: profile.lifestyle.languages?.join(', ') ?? '',
  };
}
function ProfileEditor({ profile, onSaved }: { profile: SelfProfile; onSaved: () => void }) {
  const runtime = useAuthRuntime();
  const api = useMemo(() => createProfileApi(runtime), [runtime]);
  const [original] = useState(() => values(profile));
  const [draft, setDraft] = useState(original);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function save() {
    if (busy.current) return;
    const patch: ProfilePatch = {};
    if (draft.firstName !== original.firstName) patch.firstName = draft.firstName.trim();
    if (draft.lastName !== original.lastName) patch.lastName = draft.lastName.trim() || null;
    if (draft.birthday !== original.birthday) patch.birthday = draft.birthday || null;
    if (draft.bio !== original.bio) patch.bio = draft.bio.trim() || null;
    const education: NonNullable<ProfilePatch['education']> = {};
    if (draft.program !== original.program) education.program = draft.program.trim() || null;
    if (draft.semester !== original.semester)
      education.semester = draft.semester ? Number(draft.semester) : null;
    if (draft.expectedGraduation !== original.expectedGraduation)
      education.expectedGraduation = draft.expectedGraduation || null;
    if (Object.keys(education).length) patch.education = education;
    const lifestyle: NonNullable<ProfilePatch['lifestyle']> = {};
    for (const key of ['homeCountry', 'city', 'housing'] as const) {
      if (draft[key] !== original[key]) lifestyle[key] = draft[key].trim() || null;
    }
    if (draft.languages !== original.languages)
      lifestyle.languages = draft.languages.trim()
        ? draft.languages.split(',').map((entry) => entry.trim())
        : null;
    if (Object.keys(lifestyle).length) patch.lifestyle = lifestyle;
    if (!Object.keys(patch).length) {
      onSaved();
      return;
    }
    const parsed = profilePatchSchema.safeParse(patch);
    if (!parsed.success) {
      setError('Check the profile fields and their length limits.');
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    const generation = runtime.getSnapshot().generation;
    try {
      await api.patch(parsed.data);
      // The runtime publishes the authoritative reread under the current credential fence.
      await api.read();
      if (alive.current && runtime.getSnapshot().generation === generation) onSaved();
    } catch {
      if (alive.current && runtime.getSnapshot().generation === generation)
        setError('Could not confirm the saved profile. Reload the profile before trying again.');
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }
  const fields = [
    ['firstName', 'First name', 'text', 80],
    ['lastName', 'Last name', 'text', 80],
    ['birthday', 'Birthday', 'date', 10],
    ['program', 'Program', 'text', 120],
    ['semester', 'Semester (1–30)', 'number', 2],
    ['expectedGraduation', 'Expected graduation', 'month', 7],
    ['homeCountry', 'Home country', 'text', 100],
    ['city', 'City', 'text', 100],
    ['housing', 'Housing', 'text', 100],
    ['languages', 'Languages (comma separated, up to 10)', 'text', 510],
  ] as const;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {fields.map(([key, label, type, maxLength]) => (
        <Input
          key={key}
          label={label}
          type={type}
          maxLength={maxLength}
          required={key === 'firstName'}
          disabled={pending}
          value={draft[key]}
          {...(key === 'semester' ? { min: 1, max: 30, step: 1 } : {})}
          onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        />
      ))}
      <label>
        Bio (up to 500 characters)
        <textarea
          maxLength={500}
          disabled={pending}
          value={draft.bio}
          onChange={(event) => setDraft({ ...draft, bio: event.target.value })}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="unicon-mvp-actions">
        <Button type="submit" loading={pending}>
          Save profile
        </Button>
        <Button disabled={pending} variant="text" onClick={onSaved}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
export function ProfilePage() {
  const runtime = useAuthRuntime();
  const state = useAuthSnapshot();
  const profile = runtime.getSelf();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  async function logout() {
    if (pending) return;
    setPending(true);
    try {
      await runtime.logout();
      void navigate('/auth', { replace: true });
    } catch {
      setError(
        'Logout could not be confirmed. Use a fresh isolated context if recovery is unavailable.',
      );
    } finally {
      setPending(false);
    }
  }
  if (state.status !== 'full' || !profile)
    return (
      <section className="unicon-mvp">
        <h1>Profile</h1>
        <p role="status">Your profile is unavailable. Restore your session to continue.</p>
      </section>
    );
  const details = values(profile);
  return (
    <section className="unicon-mvp">
      <h1>Profile</h1>
      <p>
        {profile.email}
        <br />
        {profile.institution.name}
      </p>
      <p>
        Your profile is {profile.privacy.profile}. Presence is {profile.privacy.presence}. Optional
        field visibility preferences are stored independently.
      </p>
      {error && <p role="alert">{error}</p>}
      {editing ? (
        <ProfileEditor
          key={`${state.generation}:${profile.id}`}
          profile={profile}
          onSaved={() => setEditing(false)}
        />
      ) : (
        <>
          <h2>
            {profile.firstName} {profile.lastName}
          </h2>
          <dl>
            {Object.entries(details)
              .filter(([key]) => key !== 'firstName' && key !== 'lastName')
              .map(([key, value]) => (
                <div key={key}>
                  <dt>
                    {key.replace(/([A-Z])/g, ' $1').replace(/^./, (letter) => letter.toUpperCase())}
                  </dt>
                  <dd>{value || 'Not provided'}</dd>
                </div>
              ))}
          </dl>
          <div className="unicon-mvp-actions">
            <Button onClick={() => setEditing(true)}>Edit profile</Button>
            <Button
              variant="text"
              onClick={() => {
                void navigate('/feed');
              }}
            >
              Open Feed
            </Button>
          </div>
        </>
      )}
      <Button
        variant="text"
        loading={pending}
        onClick={() => {
          void logout();
        }}
      >
        Log out
      </Button>
    </section>
  );
}
