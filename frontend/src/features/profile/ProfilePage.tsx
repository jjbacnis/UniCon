/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Displays and edits the current self profile through fenced P6 APIs and the private Query cache.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { Pencil, LockKeyhole } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Dialog } from '../../components/ui/Dialog';
import { FeedPage } from '../posts/FeedPage';
import './Profile.css';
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
  const [tab, setTab] = useState<'Personal' | 'Education' | 'General'>('Personal');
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
  const groups = {
    Personal: ['firstName', 'lastName', 'birthday'],
    Education: ['program', 'semester', 'expectedGraduation'],
    General: ['homeCountry', 'city', 'housing', 'languages'],
  };
  return (
    <div className="unicon-profile-editor">
      <Dialog
        open
        title="Edit profile"
        onClose={() => {
          if (!pending) onSaved();
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <nav className="unicon-profile-editor__tabs" aria-label="Profile sections">
            {(['Personal', 'Education', 'General'] as const).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={tab === name}
                onClick={() => setTab(name)}
              >
                {name}
              </button>
            ))}
          </nav>
          <div className="unicon-profile-editor__fields">
            {tab === 'Personal' && (
              <div className="unicon-profile-editor__photo">
                <Avatar
                  {...(profile.avatarUrl ? { src: profile.avatarUrl } : {})}
                  alt="Your profile photo"
                  size="large"
                />
              </div>
            )}
            {tab === 'Education' && (
              <p className="unicon-profile-editor__institution">
                {profile.institution.name}
                <small>Verified institution</small>
              </p>
            )}
            <div className="unicon-profile-editor__grid">
              {fields
                .filter(([key]) => groups[tab].includes(key))
                .map(([key, label, type, maxLength]) => (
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
            </div>
            {tab === 'Personal' && (
              <div className="unicon-profile-editor__bio">
                <label htmlFor="profile-bio">Bio</label>
                <textarea
                  id="profile-bio"
                  maxLength={500}
                  disabled={pending}
                  value={draft.bio}
                  placeholder="A little about you"
                  onChange={(event) => setDraft({ ...draft, bio: event.target.value })}
                />
                <small>{draft.bio.length}/500</small>
              </div>
            )}
          </div>
          {error && (
            <p className="unicon-profile-error" role="alert">
              {error}
            </p>
          )}
          <div className="unicon-profile-editor__actions">
            <Button disabled={pending} variant="text" onClick={onSaved}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Save changes
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
export function ProfilePage() {
  const runtime = useAuthRuntime();
  const state = useAuthSnapshot();
  const profile = runtime.getSelf();
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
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
  const formatDate = (date: string) =>
    new Intl.DateTimeFormat('en', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(date));
  const summary = [
    ['Birthday', profile.birthday ? formatDate(profile.birthday) : null],
    ['Program', profile.education.program],
    ['Semester', profile.education.semester?.toString()],
    ['Housing', profile.lifestyle.housing],
  ];
  return (
    <div className="unicon-profile">
      <section className="unicon-profile__header" aria-label="Your profile">
        <div className="unicon-profile__portrait">
          <Avatar
            {...(profile.avatarUrl ? { src: profile.avatarUrl } : {})}
            alt="Your profile photo"
            size="large"
          />
        </div>
        <div className="unicon-profile__identity">
          <h1>
            {profile.firstName} {profile.lastName}
          </h1>
          <p className="unicon-profile__institution">{profile.institution.name}</p>
          {profile.bio && <p className="unicon-profile__bio">{profile.bio}</p>}
          <dl className="unicon-profile__facts">
            {summary.map(([label, value]) => (
              <div key={label}>
                <dt>{label}:</dt>
                <dd>{value || 'Not provided'}</dd>
              </div>
            ))}
          </dl>
          <button
            className="unicon-profile__details-toggle"
            type="button"
            aria-expanded={expanded}
            aria-controls="profile-details"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'See fewer details' : 'See more details'}
          </button>
        </div>
        {expanded && (
          <dl id="profile-details" className="unicon-profile__facts unicon-profile__extra">
            {[
              ['Email', profile.email],
              ['Expected graduation', profile.education.expectedGraduation],
              ['Home country', profile.lifestyle.homeCountry],
              ['City', profile.lifestyle.city],
              ['Languages', profile.lifestyle.languages?.join(', ')],
            ].map(([label, value]) => (
              <div key={label}>
                <dt>{label}:</dt>
                <dd>{value || 'Not provided'}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="unicon-profile__toolbar">
          <span className="unicon-profile__privacy">
            <LockKeyhole size={16} aria-hidden="true" />
            Only you can view this profile
          </span>
          <Button onClick={() => setEditing(true)}>
            <Pencil size={18} aria-hidden="true" />
            Edit profile
          </Button>
        </div>
      </section>
      {error && (
        <p className="unicon-profile-error" role="alert">
          {error}
        </p>
      )}
      <FeedPage profileView />
      <div className="unicon-profile__footer">
        <Button
          variant="text"
          loading={pending}
          onClick={() => {
            void logout();
          }}
        >
          Log out
        </Button>
      </div>
      {editing && (
        <ProfileEditor
          key={`${state.generation}:${profile.id}`}
          profile={profile}
          onSaved={() => setEditing(false)}
        />
      )}
    </div>
  );
}
