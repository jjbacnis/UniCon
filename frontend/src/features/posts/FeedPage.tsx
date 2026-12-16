/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Renders a bounded own-publications Feed using lifecycle-isolated Query data and explicit mutations.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useSearchParams } from 'react-router';
import { NotebookText, RefreshCw, Search, X } from 'lucide-react';
import { Avatar } from '../../components/ui/Avatar';
import { useAuthRuntime, useAuthSnapshot } from '../../app/AppProviders';
import { IconButton } from '../../components/ui/IconButton';
import { Input } from '../../components/ui/Input';
import './Feed.css';
import { PostComposer } from './PostComposer';
import { EventCard } from './EventCard';
import { createPostsApi, type PostDraft, type PostFeed } from './posts.api';

function publicationTime(value: string) {
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 0) return new Date(value).toLocaleDateString();
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 10080) return `${Math.floor(minutes / 1440)}d ago`;
  return new Date(value).toLocaleDateString();
}

export function FeedPage({ profileView = false }: { profileView?: boolean }) {
  const runtime = useAuthRuntime();
  const state = useAuthSnapshot();
  const self = runtime.getSelf();
  const api = useMemo(() => createPostsApi(runtime), [runtime]);
  const [parameters] = useSearchParams();
  const events = !profileView && parameters.get('tab') === 'events';
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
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
    if (state.status !== 'full') return;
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
  }, [api, state.status, state.generation, state.userId, revision]);
  async function create(draft: PostDraft): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setProblem('');
    const generation = runtime.getSnapshot().generation;
    try {
      await api.create(draft);
      if (alive.current && runtime.getSnapshot().generation === generation) {
        setRevision((current) => current + 1);
        return true;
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
    return false;
  }
  const term = search.trim().toLocaleLowerCase();
  const displayed = feed?.data.filter((post) => {
    const matchesTab = events
      ? !!post.event
      : parameters.get('tab') === 'posts' && !profileView
        ? !post.event
        : true;
    const matchesSearch =
      profileView ||
      !term ||
      [
        post.content,
        post.author.firstName,
        post.event?.title,
        post.event?.location,
        ...(post.event?.tags ?? []),
      ].some((value) => value?.toLocaleLowerCase().includes(term));
    return matchesTab && matchesSearch;
  });
  return (
    <section
      className={profileView ? 'unicon-profile-wall' : 'unicon-feed'}
      aria-label={profileView ? 'Your publications' : 'Feed'}
    >
      {!profileView && (
        <>
          <h1 className="unicon-sr-only" tabIndex={-1}>
            Home
          </h1>
          <div className="unicon-feed__topbar">
            <IconButton
              label={searchOpen ? 'Close search' : 'Search publications'}
              aria-expanded={searchOpen}
              aria-controls="feed-search"
              onClick={() => {
                setSearchOpen(!searchOpen);
                if (searchOpen) setSearch('');
              }}
            >
              <Search size={24} aria-hidden="true" />
            </IconButton>
            <nav className="unicon-feed__tabs" aria-label="Feed navigation">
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
            <IconButton
              label="Reload Feed"
              disabled={pending || loading || state.status !== 'full'}
              aria-busy={loading || undefined}
              onClick={() => setRevision((current) => current + 1)}
            >
              <RefreshCw size={20} aria-hidden="true" />
            </IconButton>
          </div>
          {searchOpen && (
            <div id="feed-search" className="unicon-feed__search">
              <Input
                label="Search publications"
                autoFocus
                type="search"
                value={search}
                maxLength={300}
                placeholder="Search text, events or tags"
                hint="Search within the latest 50 of your publications."
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && (
                <IconButton label="Clear search" onClick={() => setSearch('')}>
                  <X size={20} aria-hidden="true" />
                </IconButton>
              )}
            </div>
          )}
        </>
      )}
      {state.status !== 'full' ? (
        <p className="unicon-feed__message">
          <Link to="/auth">Sign in</Link> and complete your profile to create and view your
          publications.
        </p>
      ) : (
        <>
          <PostComposer
            {...(self?.avatarUrl ? { avatarUrl: self.avatarUrl } : {})}
            profileView={profileView}
            pending={pending}
            onSubmit={create}
          />
          {profileView && (
            <div className="unicon-profile-wall__bar">
              <h2 className="unicon-profile-wall__title">
                <NotebookText size={24} aria-hidden="true" />
                Blog
              </h2>
              <IconButton
                label="Reload Feed"
                disabled={pending || loading}
                aria-busy={loading || undefined}
                onClick={() => setRevision((current) => current + 1)}
              >
                <RefreshCw size={20} aria-hidden="true" />
              </IconButton>
            </div>
          )}
          {problem && (
            <p role="alert" className="unicon-feed__message unicon-post-error">
              {problem}
            </p>
          )}
          {loading && !feed && (
            <p className="unicon-feed__message" role="status">
              Loading publications…
            </p>
          )}
          {!loading && displayed?.length === 0 && (
            <p className="unicon-feed__message">
              {term && !profileView
                ? 'No publications match your search.'
                : 'No publications yet. Create your first post or event.'}
            </p>
          )}
          {displayed?.map((post) => (
            <article
              key={post.id}
              className={`unicon-feed-post${post.event ? ' unicon-feed-post--event' : ''}`}
            >
              <header>
                <Avatar {...(self?.avatarUrl ? { src: self.avatarUrl } : {})} alt="Your avatar" />
                <div>
                  {profileView ? (
                    <h3>
                      {post.author.firstName}
                      {self?.lastName ? ` ${self.lastName}` : ''}
                    </h3>
                  ) : (
                    <h2>
                      {post.author.firstName}
                      {self?.lastName ? ` ${self.lastName}` : ''}
                    </h2>
                  )}
                  <span>{self?.institution.name}</span>
                </div>
                <time dateTime={post.createdAt} title={new Date(post.createdAt).toLocaleString()}>
                  {publicationTime(post.createdAt)}
                </time>
              </header>
              <div className="unicon-feed-post__content">
                {post.event &&
                  (profileView ? <h4>{post.event.title}</h4> : <h3>{post.event.title}</h3>)}
                <p>{post.content}</p>
                {post.event && <EventCard event={post.event} showTitle={false} />}
              </div>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
