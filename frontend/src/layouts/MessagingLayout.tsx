/**
 * Application: UniCon
 * Developer: 301468504 - Vadim Iskakov
 * Demonstrates list/detail routing without message data, sending controls or identity state.
 */

import { Link, Outlet, useMatch } from 'react-router';
import { appPath } from '../app/navigation';
import './MessagingLayout.css';

export function MessagingLayout({ basePath }: { basePath: string }) {
  const conversationOpen = useMatch(appPath(basePath, 'messages/:conversationId')) !== null;
  return (
    <section className="unicon-messaging-frame">
      <header className="unicon-messaging__header">
        <p className="unicon-shell-caption">Messages · layout preview</p>
        <h1 className="unicon-shell-title" tabIndex={-1}>
          {conversationOpen ? 'Conversation' : 'Messages'}
        </h1>
      </header>
      <div
        className={`unicon-messaging${conversationOpen ? ' unicon-messaging--conversation' : ''}`}
      >
        <aside className="unicon-messaging__list" aria-label="Conversation list">
          <h2>Conversations</h2>
          <p>No message data is connected.</p>
          <Link
            className="unicon-messaging__example"
            to={appPath(basePath, 'messages/sample-conversation')}
          >
            Open sample conversation layout
          </Link>
        </aside>
        <div className="unicon-messaging__detail">
          {conversationOpen && (
            <Link className="unicon-messaging__back" to={appPath(basePath, 'messages')}>
              Back to conversations
            </Link>
          )}
          <Outlet />
        </div>
      </div>
    </section>
  );
}
