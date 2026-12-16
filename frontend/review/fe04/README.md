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
