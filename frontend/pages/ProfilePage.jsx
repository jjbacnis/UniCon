
import '../styles/profile.css'

export default function ProfilePage({ user }) {
    const fullName =
        user.fullName ||
        [user.firstName, user.lastName]
            .filter(Boolean).join(' ') ||
        user.email ||
        'UniCon User'

    const initials = fullName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(name => name.charAt(0).toUpperCase())
        .join('')

    return (
        <main className="profile-page">
            <h1>My profile</h1>

            <p className="muted">
                View your UniCon account information.
            </p>

            <section className="profile-card">
                <div className="profile-header">
                    <div className="profile-avatar">
                        {initials}
                    </div>

                    <div>
                        <h2>{fullName}</h2>
                        <p className="muted">UniCon member</p>
                    </div>
                </div>

                <div className="profile-details">
                    <div className="profile-field">
                        <span>Full name</span>
                        <p>{fullName}</p>
                    </div>

                    <div className="profile-field">
                        <span>Email address</span>
                        <p>{user.email}</p>
                    </div>
                </div>
            </section>
        </main>
    )
}
