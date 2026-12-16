# FE-04 browser review

Evidence is generated from built `dist-demo` and `dist` over local HTTP with external Playwright/Chromium. No Playwright dependency, backend, database or real email is used. Screenshots contain synthetic demo identities only; original design personal data is not copied.

Run both frontend builds and their preview servers (demo 4174, production 4175), then:

```sh
node test/auth-browser-review.js /absolute/path/to/playwright/index.mjs
```

## Screenshots

Geometry and type sizes remain provisional. Desktop follows the auth references; tablet/mobile adaptation is proposed. The floating bottom-right Demo drawer identifies the separate composition and keeps controls off the product canvas. Modal captures use the viewport because the native backdrop covers the viewport, not the full underlying document.

| Presentation | Width | Welcome                           | Verification                                | Setup Profile                 |
| ------------ | ----- | --------------------------------- | ------------------------------------------- | ----------------------------- |
| Page         | 1440  | [Welcome](page-welcome-1440.png)  | [Verification](page-verification-1440.png)  | [Setup](page-setup-1440.png)  |
| Page         | 768   | [Welcome](page-welcome-768.png)   | [Verification](page-verification-768.png)   | [Setup](page-setup-768.png)   |
| Page         | 375   | [Welcome](page-welcome-375.png)   | [Verification](page-verification-375.png)   | [Setup](page-setup-375.png)   |
| Modal        | 1440  | [Welcome](modal-welcome-1440.png) | [Verification](modal-verification-1440.png) | [Setup](modal-setup-1440.png) |
| Modal        | 768   | [Welcome](modal-welcome-768.png)  | [Verification](modal-verification-768.png)  | [Setup](modal-setup-768.png)  |
| Modal        | 375   | [Welcome](modal-welcome-375.png)  | [Verification](modal-verification-375.png)  | [Setup](modal-setup-375.png)  |

## Verification scope

[browser-results.json](browser-results.json) records six page/modal scenarios and additional Event-path/router-state, cancellation, lifecycle and production checks. Assertions cover six-digit paste with leading zero, keyboard edits, incomplete/required-name button states, focus containment/Escape restoration, prefix replacement without a new history entry, query preservation, retained underlying DOM, avatar surviving form unmount and navigation, 200% text overflow, cooldown/resend/lock/expiry, no API/source/Google Fonts requests or browser credentials, explicit production unavailability and working guest navigation. Production bundle checks supplement the real module-graph guard and its negative build tests.

These checks are Chromium evidence, not screen-reader certification, email delivery, backend Session persistence, production authentication acceptance or complete academic acceptance. Contrast limitations documented in DESIGN_SYSTEM.md remain unchanged.

The existing shell runner was updated for Join opening a modal. All nine Guest/Student/Messages scenarios still pass: [shell-results.json](shell-results.json). FE-03 screenshots/results are preserved. Reproduce without overwriting that historical evidence:

```sh
node test/shell-browser-review.js /absolute/path/to/playwright/index.mjs /tmp/unicon-fe04-shell/
```

## Logo visual correction

[Enlarged original/corrected SVG comparison](logo-rendering.png) documents removal of mask anti-aliasing seams in the frontend logo. Verified in Chromium at enlarged and actual demo header sizes. The design original and owner-provided `image.png` / `image copy.png` reference screenshots are unchanged. Earlier full-screen evidence predates this scoped asset correction.

## Shared presentation correction

Demo-only compact auth styles and the nested product scroll container were removed at the owner's request. Product dimensions, responsive visibility and document scrolling now use the same shared styles as production. The floating Demo controls remain isolated. Existing screenshots/JSON above predate this correction and are historical evidence; they are not current geometry verification.

Correction verification: lint, format check, strict typechecking, 45 component/boundary tests and both builds pass. Chromium comparison of Welcome and Guest Feed at 1440×1000, 1366×768, 768×1000 and 375×812 confirms matching element geometry/computed product styles and stable geometry when the Demo drawer opens. Welcome comparison removes only the production-only unavailable-auth message from the measured DOM to compare equivalent content. Nine Guest/Student/Messages browser scenarios pass with document scrolling, skip-link route preservation and 200% text checks. Fresh diagnostic output is in `/private/tmp/unicon-style-parity-results.json` and `/private/tmp/unicon-shared-shell/`; historical screenshots above remain unchanged.

## Shared desktop viewport fitting

Height-responsive shared auth spacing and bounded illustration sizing fit standard desktop content without clipping. Desktop Setup places the photo alongside the name fields, with read-only identity and actions below; mobile/modal Setup stays single-column. Approved 56px desktop title, 240px logo, 60px minimum primary button, 60px page inset and 25px footer inset are retained.

Chromium checks in [viewport results](desktop-fit-results.json) cover all three demo steps at 1366×768, 1440×900, 1440×1000, 768×1000 and 375×812. All desktop steps fit without document scrolling. Production and dev Welcome also fit at 1366×768 and 1440×900. At 200% text, desktop Setup scrolls with no horizontal overflow and its footer remains reachable. Mobile OTP/Setup may scroll normally; no overflow is hidden. Screenshots at 1366×768: [Welcome](desktop-welcome-1366.png), [Verification](desktop-verification-1366.png), [Setup](desktop-setup-1366.png).

Frontend lint/format/typecheck, 45 tests and both builds pass. The existing auth browser runner also passes all page/modal scenarios at 375/768/1440px, including keyboard/focus, route/history retention, avatar lifetime, 200% text, timers and production isolation; diagnostic output is in `/private/tmp/unicon-auth-height-review/`. No backend, auth adapter, credentials, dependencies or production/demo separation changes are included.

## Shared sign-in title anchor

Welcome and OTP reuse compact sign-in geometry and controls. Standalone OTP starts at the measured Welcome title origin instead of centering its taller content independently. The Welcome/illustration positions are preserved; OTP content grows downward while it fits above the footer, otherwise normal scrolling layout takes over. Setup and modal retain their natural layouts. The auth browser runner now checks title origin, illustration position, shared width/action height and footer clearance; its optional third argument selects a separate output directory.

Verification: 45 tests, lint/format/typecheck and both builds pass. Full built-browser page/modal scenarios pass at 375/768/1440px. Additional Chromium diagnostics cover 1366×768, 1440×900 and 1440×1000 title/icon retention, a mobile layout, incorrect-code display and 200% text. At 1366×768, both titles start at y=269.375px, with the original Welcome geometry unchanged. Diagnostic output/screenshots are in `/private/tmp/unicon-auth-anchor-results.json`, `/private/tmp/unicon-otp-anchor.png` and `/private/tmp/unicon-auth-anchor-review/`; earlier committed screenshots remain historical.

OTP cleanup review centers the title over the form, removes the visible expiration countdown and omits guest continuation on verification. Browser assertions confirm both omissions, retained title height and footer clearance; expiry/lock/resend scenarios still pass. Lint/format/typecheck, 45 tests and both builds pass. Fresh browser diagnostics are in `/private/tmp/unicon-otp-cleanup-review/`; prior screenshots are historical.

## Current compact form frame

The new shared form sections supersede the earlier fixed Welcome-title anchor. Desktop Welcome/OTP frame minimum height matches the illustration; fields remain at its center, with header and controls grouped 32px above/below. Extra space stays outside the grouped content. OTP secondary actions are stacked. Onboarding spans the branding/illustration rows, allowing more vertical room up to logo level. Enlarged content grows the frame and page rather than overlapping the footer.

Targeted Chromium checks cover all three steps at 1366×768, 1440×900, 375×812 and 320×768, plus desktop OTP at 200% text: no horizontal overflow or block/footer overlap; all standard desktop steps fit without scrolling; the measured desktop gaps are 24px and input centers match icon centers. The auth browser runner checks shared field-center stability, column actions and enlarged-text block clearance. Fresh screenshots/results use `/private/tmp/unicon-compact-frame-final/`; diagnostic 1366px screenshots are `/private/tmp/unicon-frame-welcome.png`, `/private/tmp/unicon-frame-otp.png` and `/private/tmp/unicon-frame-setup.png`. Historical committed screenshots above describe their original layouts.

Final built-browser page/modal review passes at 375/768/1440px, including keyboard/focus, avatar lifetime, route/history retention, OTP lifecycle, production isolation and enlarged-text non-overlap. Lint/format/typecheck, 45 tests and both builds pass. Desktop frame height is a minimum rather than a clipping constraint; growing content moves the footer down. No commit/push performed.

Owner subsequently adjusted the desktop composition gap from 24px to 32px (`--space-8`); the earlier measured 24px browser evidence predates this spacing adjustment.
