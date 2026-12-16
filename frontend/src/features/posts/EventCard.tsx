/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Presents only the independently authorized Event preview returned with an own Post.
 */
import { CalendarDays, Clock, MapPin, Users } from 'lucide-react';
import type { EventPreview } from './posts.api';
export function EventCard({
  event,
  showTitle = true,
}: {
  event: EventPreview;
  showTitle?: boolean;
}) {
  return (
    <section className="unicon-event-card" aria-label="Event">
      {showTitle && <h3>{event.title}</h3>}
      <dl>
        <div>
          <dt>
            <CalendarDays size={18} aria-hidden="true" />
            <span className="unicon-sr-only">Date</span>
          </dt>
          <dd>
            <time dateTime={event.date}>{new Date(event.date).toLocaleString()}</time>
            {event.status === 'cancelled' && ' · Cancelled'}
          </dd>
        </div>
        <div>
          <dt>
            <Clock size={18} aria-hidden="true" />
            <span className="unicon-sr-only">Duration</span>
          </dt>
          <dd>{event.durationMinutes} minutes</dd>
        </div>
        <div>
          <dt>
            <MapPin size={18} aria-hidden="true" />
            <span className="unicon-sr-only">Location</span>
          </dt>
          <dd>{event.location}</dd>
        </div>
        {event.participantLimit !== undefined && (
          <div>
            <dt>
              <Users size={18} aria-hidden="true" />
              <span className="unicon-sr-only">Participant limit</span>
            </dt>
            <dd>Up to {event.participantLimit} participants</dd>
          </div>
        )}
      </dl>
      {event.tags.length > 0 && (
        <div className="unicon-event-tags">
          {event.tags.map((tag) => (
            <span key={tag}>#{tag}</span>
          ))}
        </div>
      )}
    </section>
  );
}
