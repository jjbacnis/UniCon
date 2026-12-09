
import '../styles/profile.css'
import UniConCard from '../components/profile/UniConCard'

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
                <UniConCard
                    fullName={fullName}
                    initials={initials}
                    qrToken={user.qrToken}
                />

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
