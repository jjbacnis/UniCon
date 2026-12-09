
import { QRCodeSVG } from 'qrcode.react'

export default function QRCode({ value }) {
    if (!value) {
        return <p>QR code unavailable</p>
    }

    return (
        <div className="profile-qr-code">
            <QRCodeSVG
                value={value}
                size={120}
                level="M"
                bgColor="#ffffff"
                fgColor="#292044"
                marginSize={4}
                title="UniCon member QR code"
            />
        </div>
    )
}
