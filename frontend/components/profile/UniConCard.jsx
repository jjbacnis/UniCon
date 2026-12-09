
import QRCode from './QRCode'
export default function UniConCard({ fullName, initials, qrToken }) {
    return (
        <section className="unicon-id-card">
            <div className="id-card-heading">
                <strong>UniCon</strong>
                <span>Digital ID</span>
            </div>

            <div className="id-card-body">
                <div className="id-card-avatar">
                    {initials}
                </div>

                <div className="id-card-info">
                    <h2>{fullName}</h2>
                    <p>UniCon member</p>
                </div>
            </div>

            <div className="id-card-qr-section">
                <QRCode value={qrToken} />
                <p>Scan my UniCon ID</p>
            </div>

            <div className="id-card-footer">
                Member Card
            </div>
        </section>
    )
}
