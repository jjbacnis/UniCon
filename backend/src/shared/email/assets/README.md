# Unicon email logo v1

`unicon-logo-v1.png` is the owner-selected canonical email logo v1: a transparent
512 × 512, 8-bit RGBA, non-interlaced PNG, 9006 bytes. The owner approved the existing
Cloudflare R2 publication as canonical during P7 Stage 1, replacing the historical
opaque 480px Quick Look export. The local asset was synchronized directly from:

https://assets.uniconnection.app/email/unicon-logo-v1.png

SHA-256 (published file and repository asset):

```text
82f47c552f6d7f1d1717e7fa9329b57e9ec239becfa52ad33ce79a952a2b09b0
```

The asset is part of the owner-provided Unicon branding. The published file's export
process was not independently established; do not describe it as a fresh export
from `design/assets/branding/icon.svg`. Original designs remain unchanged. No
external artwork or runtime rendering dependency was introduced.

Configure `EMAIL_LOGO_URL` with this controlled HTTPS URL. Asset hosting is not
implemented by the API. Preserve URL/content through every live delivery retry
window; use a new filename/version for future artwork. No tracking query strings
or recipient-specific URLs. Templates provide Unicon alt text and remain
understandable with images disabled.

`npm run email:preview` exports synthetic HTML/text and copies this PNG beside the
HTML with a relative image path for offline review. Production messages use the
configured HTTPS URL. The image file is synchronized; email templates, their
existing display dimensions, template version and application logic are unchanged.
