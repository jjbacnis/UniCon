/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Renders a bounded own-publications Feed using lifecycle-isolated Query data and explicit mutations.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router';
import { NotebookText } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { useAuthRuntime, useAuthSnapshot } from '../../app/AppProviders';
import { Button } from '../../components/ui/Button';
import { createPostsApi, type PostFeed } from './posts.api';

export function FeedPage({ profileView = false }: { profileView?: boolean }) {
  const runtime = useAuthRuntime();
  const state = useAuthSnapshot();
  const self = runtime.getSelf();
  const api = useMemo(() => createPostsApi(runtime), [runtime]);
  const [parameters] = useSearchParams();
  const events = !profileView && parameters.get('tab') === 'events';
  const [content, setContent] = useState('');
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [revision, setRevision] = useState(0);
  const busy = useRef(false);
  const alive = useRef(true);
  const subscribe = useCallback(
    (notify: () => void) => runtime.queries.getQueryCache().subscribe(notify),
    [runtime],
  );
  const getData = useCallback(
    () =>
      runtime.queries.getQueriesData<PostFeed>({
        predicate: (query) =>
          query.queryKey[0] === 'private' &&
          query.queryKey[2] === state.userId &&
          query.queryKey[3] === 'posts',
      })[0]?.[1],
    [runtime, state.userId],
  );
  // No queryFn can repopulate a cleared cache after logout: only runtime.cacheRead publishes data.
  const feed = useSyncExternalStore(subscribe, getData);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (state.status !== 'full' || events) return;
    let active = true;
    const abort = new AbortController();
    setLoading(true);
    setProblem('');
    void api
      .read(abort.signal)
      .catch(() => {
        if (active) setProblem('Could not load publications. Please retry.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [api, state.status, state.generation, state.userId, revision, events]);
  async function create() {
    if (busy.current || !content.trim()) return;
    busy.current = true;
    setPending(true);
    setProblem('');
    const generation = runtime.getSnapshot().generation;
    try {
      await api.create(content.trim());
      if (alive.current && runtime.getSnapshot().generation === generation) {
        setContent('');
        setRevision((current) => current + 1);
      }
    } catch {
      if (alive.current && runtime.getSnapshot().generation === generation)
        setProblem(
          'Publication was not confirmed. Reload the Feed before submitting again to avoid duplicates.',
        );
    } finally {
      busy.current = false;
      if (alive.current) setPending(false);
    }
  }
  return (
    <section
      className={profileView ? 'unicon-profile-wall' : 'unicon-mvp'}
      aria-label={profileView ? 'Your publications' : 'Feed'}
    >
      {!profileView && <h1>Home</h1>}
      {!profileView && (
        <nav className="unicon-feed-tabs" aria-label="Feed navigation">
          {[
            ['for-you', 'For you'],
            ['events', 'Events'],
            ['posts', 'Posts'],
          ].map(([tab, label]) => (
            <Link
              key={tab}
              to={`/feed?tab=${tab}`}
              aria-current={(parameters.get('tab') ?? 'for-you') === tab ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      {state.status !== 'full' ? (
        <p>
          <Link to="/auth">Sign in</Link> and complete your profile to create and view your
          publications.
        </p>
      ) : events ? (
        <p>Events are not available yet. Open Posts to view your publications.</p>
      ) : (
        <>
          {!profileView && <p>My publications · only you can read these posts.</p>}
          <form
            className={profileView ? 'unicon-profile-wall__composer' : undefined}
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            {profileView && (
              <Avatar {...(self?.avatarUrl ? { src: self.avatarUrl } : {})} alt="Your avatar" />
            )}
            <label>
              {profileView ? 'Share something' : 'New publication'}
              <textarea
                required
                maxLength={300}
                disabled={pending}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="What would you like to share?"
                rows={profileView ? 2 : undefined}
              />
            </label>
            <small>{content.length}/300</small>
            <Button type="submit" loading={pending} disabled={!content.trim()}>
              Create post
            </Button>
          </form>
          {profileView && (
            <h2 className="unicon-profile-wall__title">
              <NotebookText size={24} aria-hidden="true" />
              Blog
            </h2>
          )}
          {problem && <p role="alert">{problem}</p>}
          <Button
            variant="text"
            disabled={pending || loading}
            onClick={() => setRevision((current) => current + 1)}
          >
            Reload Feed
          </Button>
          {loading && !feed && <p role="status">Loading publications…</p>}
          {!loading && feed?.data.length === 0 && (
            <p>No publications yet. Create your first post.</p>
          )}
          {feed?.data.map((post) => (
            <article key={post.id}>
              <header>
                {profileView && (
                  <Avatar {...(self?.avatarUrl ? { src: self.avatarUrl } : {})} alt="Your avatar" />
                )}
                <div>
                  {profileView ? (
                    <h3>{post.author.firstName}</h3>
                  ) : (
                    <h2>{post.author.firstName}</h2>
                  )}
                  {profileView && <span>{self?.institution.name}</span>}
                </div>
                <time dateTime={post.createdAt}>{new Date(post.createdAt).toLocaleString()}</time>
              </header>
              <p>{post.content}</p>
            </article>
          ))}
          {!profileView && <Link to="/profile">My profile and logout</Link>}
        </>
      )}
    </section>
  );
}
