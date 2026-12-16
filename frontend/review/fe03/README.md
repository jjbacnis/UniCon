# FE-03 layout and routing evidence

Screenshots come from the compiled `dist-demo/demo.html` served over localhost HTTP using `npm run preview:demo`. These are presentation placeholders, not feature screens or authenticated accounts. Desktop proportions and unconfirmed geometry are provisional.

| Presentation | Desktop 1440px                        | Tablet 768px                        | Mobile 375px                        |
| ------------ | ------------------------------------- | ----------------------------------- | ----------------------------------- |
| Guest        | [Guest desktop](guest-1440.png)       | [Guest tablet](guest-768.png)       | [Guest mobile](guest-375.png)       |
| Student      | [Student desktop](student-1440.png)   | [Student tablet](student-768.png)   | [Student mobile](student-375.png)   |
| Messages     | [Messages desktop](messages-1440.png) | [Messages tablet](messages-768.png) | [Messages mobile](messages-375.png) |

Mobile images capture the viewport so fixed navigation is shown at its actual visible position; desktop/tablet images capture the page. Initial route heading focus is visible. Shared FE-02 typography/colors/assets are reused; no personal data from mockups is present.

[browser-results.json](browser-results.json) records actual Chromium version and nine passing scenarios. The review script checks built assets only (no `/src/` requests), no API calls, direct links/reload, active links, history Back/Forward, title/heading focus, discovery visibility, Messages list/detail, mobile menu opening/Escape/return focus/navigation dismissal, no overflow at normal/200% text and enough bottom padding for resized mobile navigation. Production preview additionally remains Guest even when URL parameters request Student/Demo.

Reproduce from `frontend/`, with both builds complete and existing external Playwright/Chromium:

```sh
npm run preview:demo
# Another terminal:
PORT=4175 npm run preview -- --host 127.0.0.1 --strictPort
# Another terminal:
node test/shell-browser-review.js /absolute/path/to/playwright/index.mjs
```

No browser dependency was added to the application. These are local checks, not a root CI change, deployment, full accessibility audit or real-auth/academic persisted-workflow acceptance.

Skip-link correction evidence: keyboard Enter on the accessible link focuses and scrolls to main while preserving the full route URL, history length, active navigation and Guest/Student presentation across all nine built-demo scenarios. Production BrowserRouter also preserves its query string. `skipLinkPreservesRoute` and `productionSkipLink` record these regressions; screenshots remain unchanged because the correction has no visual layout changes.
