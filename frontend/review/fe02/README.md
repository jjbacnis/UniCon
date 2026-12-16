# FE-02 visual review evidence

Local Chromium screenshots of the development-only UI Preview, using synthetic content and self-hosted Inter Variable. Typography and unconfirmed component dimensions remain provisional; see [design specification](../../DESIGN_SYSTEM.md).

| Width  | Full gallery                | Native dialog                     |
| ------ | --------------------------- | --------------------------------- |
| 1440px | [Desktop](preview-1440.png) | [Desktop dialog](dialog-1440.png) |
| 768px  | [Tablet](preview-768.png)   | [Tablet dialog](dialog-768.png)   |
| 375px  | [Mobile](preview-375.png)   | [Mobile dialog](dialog-375.png)   |

The gallery screenshots include focused input, invalid/disabled fields, disabled/loading buttons, all avatar sizes and the approved palette. Dialog screenshots show the close control focused. Screenshots use reduced-motion mode for deterministic progress rendering.

[browser-results.json](browser-results.json) records actual Chromium version, widths, measured primary geometry, local-only requests, native focus checks and text enlargement results. The script verifies forward/backward Tab loops, Escape, close and confirm dismissal with return focus, body scroll restoration, no horizontal overflow, 44px compact controls and 60px/24px primary geometry at normal text size. It also checks 200% text sizing; screenshots are at default text size.

Reproduce with local Vite running, an external Playwright installation and its Chromium browser:

```sh
node test/browser-review.js /absolute/path/to/playwright/index.mjs
```

Run from `frontend/`. Playwright is review tooling, not an added app dependency or root CI job. No backend, real identity, email or external font request is involved. Evidence is local, not remote CI, screen-reader certification or production acceptance.
