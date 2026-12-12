
export default function Navbar({ user, page, setPage, onLogout }) {
    return (
        <header className="top">
            <b className="brand">UniCon</b>

            <nav className="main-nav" aria-label="Main navigation">
                <button
                    className={page === 'map' ? 'active' : ''}
                    aria-current={page === 'map' ? 'page' : undefined}
                    onClick={() => setPage('map')}
                >
                    Map
                </button>

                <button
                    className={page === 'events' ? 'active' : ''}
                    aria-current={page === 'events' ? 'page' : undefined}
                    onClick={() => setPage('events')}
                >
                    Explore events
                </button>
                
                <button
                    className={page === 'profile' ? 'active' : ''}
                    aria-current={page === 'profile' ? 'page' : undefined}
                    onClick={() => setPage('profile')}
                >
                    Profile
                </button>
            </nav>

            <div className="top-user">
                <span>
                    {user.fullName ||
                        [user.firstName, user.lastName]
                            .filter(Boolean).join(' ') ||
                        user.email}
                </span>

                <button className="link" onClick={onLogout}>
                    Log out
                </button>
            </div>
        </header>
    );
}
