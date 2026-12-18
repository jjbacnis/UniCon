/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Shares text/Event composition across Feed and Profile without credential or mutation retries.
 */
import { useId, useState } from 'react';
import { MapPin, Send } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { postDraftSchema, type PostDraft } from './posts.api';
import './Posts.css';

const emptyEvent = {
  title: '',
  date: '',
  time: '',
  days: '0',
  hours: '1',
  minutes: '0',
  location: '',
  participantLimit: '',
  tags: '',
  checkInEnabled: false,
};
export function PostComposer({
  avatarUrl,
  profileView,
  pending,
  onSubmit,
}: {
  avatarUrl?: string;
  profileView: boolean;
  pending: boolean;
  onSubmit: (draft: PostDraft) => Promise<boolean>;
}) {
  const eventId = useId();
  const [content, setContent] = useState('');
  const [eventMode, setEventMode] = useState(false);
  const [event, setEvent] = useState(emptyEvent);
  const [error, setError] = useState('');
  const tags = [
    ...new Set(
      event.tags
        .split(/[,\s#]+/u)
        .filter(Boolean)
        .map((tag) => tag.toLowerCase()),
    ),
  ];
  async function submit() {
    setError('');
    const localDate = new Date(`${event.date}T${event.time}`);
    if (eventMode && (!Number.isFinite(localDate.getTime()) || localDate.getTime() <= Date.now())) {
      setError('Choose a future event date and start time.');
      return;
    }
    const parsed = postDraftSchema.safeParse({
      content,
      ...(eventMode
        ? {
            event: {
              title: event.title,
              date: localDate.toISOString(),
              durationMinutes:
                Number(event.days) * 1440 + Number(event.hours) * 60 + Number(event.minutes),
              location: event.location,
              ...(event.participantLimit
                ? { participantLimit: Number(event.participantLimit) }
                : {}),
              tags,
              checkInEnabled: event.checkInEnabled,
            },
          }
        : {}),
    });
    if (!parsed.success) {
      setError('Check the event fields, duration and tags (up to 10, 30 characters each).');
      return;
    }
    if (await onSubmit(parsed.data)) {
      setContent('');
      setEvent(emptyEvent);
      setEventMode(false);
    }
  }
  const field = (
    key: 'title' | 'date' | 'time' | 'location' | 'participantLimit',
    label: string,
    type = 'text',
    maxLength?: number,
  ) => (
    <Input
      label={label}
      type={type}
      value={event[key]}
      disabled={pending}
      required={key !== 'participantLimit'}
      {...(maxLength ? { maxLength } : {})}
      {...(key === 'participantLimit' ? { min: 1, max: 10000, step: 1 } : {})}
      onChange={(e) => setEvent({ ...event, [key]: e.target.value })}
    />
  );
  return (
    <form
      className="unicon-post-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Avatar {...(avatarUrl ? { src: avatarUrl } : {})} alt="Your avatar" />
      <div className="unicon-post-composer__body">
        <label className="unicon-post-composer__content">
          <span className="unicon-sr-only">
            {profileView ? 'Share something' : 'New publication'}
          </span>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required
            maxLength={300}
            rows={3}
            disabled={pending}
            placeholder="Got plans? Share something"
          />
        </label>
        {eventMode && (
          <fieldset id={eventId} className="unicon-event-fields" disabled={pending}>
            <legend>Event details</legend>
            {field('title', 'Event name', 'text', 150)}
            <div className="unicon-event-fields__row">
              {field('date', 'Event date', 'date')}
              {field('time', 'Start time', 'time')}
            </div>
            <p className="unicon-event-fields__hint">
              Times use your local time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).
            </p>
            <div className="unicon-event-fields__duration">
              {(['days', 'hours', 'minutes'] as const).map((key, index) => (
                <Input
                  key={key}
                  label={['Days', 'Hours', 'Minutes'][index] ?? key}
                  type="number"
                  required
                  min={0}
                  max={key === 'days' ? 30 : key === 'hours' ? 23 : 59}
                  step={1}
                  value={event[key]}
                  onChange={(e) => setEvent({ ...event, [key]: e.target.value })}
                />
              ))}
            </div>
            {field('location', 'Location', 'text', 250)}
            {field('participantLimit', 'Participant limit (optional)', 'number')}
            <Input
              label="Tags"
              value={event.tags}
              maxLength={320}
              hint="Separate tags with commas or spaces."
              onChange={(e) => setEvent({ ...event, tags: e.target.value })}
            />
            {tags.length > 0 && (
              <div className="unicon-event-tags">
                {tags.map((tag) => (
                  <span key={tag}>#{tag}</span>
                ))}
              </div>
            )}
            <label className="unicon-event-fields__check">
              Check in
              <input
                type="checkbox"
                checked={event.checkInEnabled}
                onChange={(e) => setEvent({ ...event, checkInEnabled: e.target.checked })}
              />
            </label>
          </fieldset>
        )}
        <div className="unicon-post-composer__tools">
          <button
            type="button"
            className="unicon-post-composer__event"
            aria-label="Add event"
            aria-pressed={eventMode}
            aria-expanded={eventMode}
            aria-controls={eventId}
            disabled={pending}
            onClick={() => {
              setEventMode(!eventMode);
              setError('');
            }}
          >
            <MapPin size={24} aria-hidden="true" />
          </button>
          {eventMode && <span>Only me</span>}
          <small>{content.length}/300</small>
        </div>
        {error && (
          <p role="alert" className="unicon-post-error">
            {error}
          </p>
        )}
      </div>
      <Button
        type="submit"
        className="unicon-post-composer__send"
        aria-label={eventMode ? 'Create event' : 'Create post'}
        loading={pending}
        disabled={!content.trim()}
      >
        <Send size={24} aria-hidden="true" />
      </Button>
    </form>
  );
}
