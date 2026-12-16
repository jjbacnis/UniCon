# Unicon design system — FE-02

## Status and sources

Technically accepted at `4ee865f`; visual parameters can be refined during screen assembly. Owner-provided values override screenshot estimates. Figma Welcome source: file `DzXnzo9NGRISTJtlRXb8T0`, node `691:1259`. MCP was unavailable; the owner explicitly authorized local references and provisional geometry. No font size or layout measurement below is claimed to come from Figma inspection.

Local visual sources: `design/auth/01-welcome.png` for underline input and primary action; `02-verify.png` and `03-accountSetup.png` for form consistency/avatar; `design/guest/02-join.png` through `04-accountSetup.png` for rounded dialogs; feed/profile references for compact controls and avatar reuse. All existing PNG references were visually reviewed. Personal text/photos were not copied into runtime content. Production SVG copies retain their originals under `design/assets/`; do not redraw or recolor brand artwork.

External assets/tooling: Inter by Rasmus Andersson (SIL OFL), self-hosted through [Fontsource](https://fontsource.org/fonts/inter); Bootstrap Authors, MIT, [grid/utilities](https://getbootstrap.com/docs/5.3/getting-started/contents/); Lucide contributors, ISC, [React icons](https://lucide.dev/guide/react). These are packages/assets rather than copied application templates. No instructor approval or external-code percentage interpretation is inferred.

## Approved values

| Token / rule              | Value                                                                |
| ------------------------- | -------------------------------------------------------------------- |
| `--color-primary`         | `#15418A`                                                            |
| `--color-button-inactive` | `rgba(21, 65, 138, 0.45)`                                            |
| `--color-border`          | `#C4CFE2`                                                            |
| `--color-background`      | `#FFFFFF`                                                            |
| `--color-text`            | `#1E1E1E`                                                            |
| `--color-text-secondary`  | `rgba(30, 30, 30, 0.5)`                                              |
| `--color-error`           | `#AE3535`                                                            |
| Primary Button            | 60px minimum height, 24px radius; grows if enlarged text requires it |
| `--font-family`           | `'Inter Variable', Inter, sans-serif`                                |
| Weights                   | 400 / 500 / 600 / 700                                                |
| Spacing                   | 4 / 8 / 12 / 16 / 24 / 32 / 48 / 64px                                |
| Focus                     | 2px primary outline, 2px offset                                      |
| Breakpoints               | mobile-first; sm 576, md 768, lg 992, xl 1200, xxl 1400px            |

Breakpoint numbers are Bootstrap defaults, not Figma measurements; CSS media queries use literal values because CSS custom properties cannot drive media-query conditions. Bootstrap spacing classes follow its own scale: use project tokens/custom gaps for exact Unicon spacing, framework classes for layout and responsive utility behavior. Framework color/typography classes are not part of the visual API.

## Provisional values

All remaining base geometry is marked in `src/styles/tokens.css` so corrections stay local:

| Purpose                        | Current provisional value                                                  |
| ------------------------------ | -------------------------------------------------------------------------- |
| Body / label / button          | 16px at default browser size; body line-height 1.5                         |
| Supporting text                | 14px                                                                       |
| Heading / section / subheading | 32 / 24 / 18px; heading line-height 1.2                                    |
| Input                          | 56px minimum height; 12px outlined radius; underline variant has no radius |
| Border                         | 1px; underline input 2px                                                   |
| Dialog                         | maximum 480px width; 24px radius; 24px padding, 16px on narrow screens     |
| Compact controls               | 44px target; never inherit the primary 60px height                         |
| Avatar                         | 32 / 48 / 80px, circular crop                                              |
| Icons                          | 16 / 20 / 24px, 2px stroke; currently 20px controls                        |

Body rem values respect the browser's font-size preference. Dialog width is bounded by viewport minus 32px; maximum height is viewport minus 32px with internal scroll. Overlay reuses approved 50%-opacity text color; its application is provisional, not a new palette color. Hover underlines action text; pressed actions use a primary outline. No extra shade, shadow palette, dark mode or inferred status colors were introduced.

## Components and CSS

`src/styles/global.css` imports local Fontsource, Bootstrap grid/utilities and tokens, followed by minimal shared defaults. No Bootstrap Reboot/components/JavaScript, React Bootstrap or CSS-in-JS. Components have adjacent `.css`; `.unicon-*` names scope their visual rules. `src/main.tsx` uses global styles; FE-03 adds shared routing/layouts around production Guest placeholders.

- `Button`: primary/text, native props, default `type=button`, disabled/loading. Loading disables activation, keeps the accessible name and reserves label geometry; Spinner is decorative and pending is exposed through `aria-busy`.
- `Input`: native input with visible label; auto-generated unique ID unless supplied; merges external/hint/error descriptions. Error message and `aria-invalid` accompany error color. Underline default follows Welcome; outlined is for dialog/profile needs. Placeholder uses main text for contrast and is never a label substitute.
- `Avatar`: explicitly required alt text (empty allowed for decorative use), local anonymous fallback, image-error fallback and new-source recovery. No real mockup photos.
- `Dialog`: controlled `open`/`onClose`, required visible title and children. Native `showModal()`/top layer/inert background; focus starts on close, wraps at first/last control, restores opener and prior document overflow on close/unmount. Escape requests controlled dismissal. Backdrop click deliberately does not dismiss. One modal at a time; nested modal coordination is outside FE-02. No arbitrary internal form submission/authorization behavior.
- `IconButton`: explicit label, compact native button; used by Dialog close.
- `Spinner`: decorative currentColor progress ring with reduced-motion override; used by Button.
- `FormMessage`: associated hint/error text; used by Input, avoiding duplicate live-region announcements.

Direct Lucide imports include only used icons. No universal icon registry, typography wrapper, form engine, theme provider, standalone feature directory or authentication state was added.

## Contrast and accessibility limits

Ratios use WCAG sRGB relative luminance with alpha composited over approved white:

| Pair                    | Ratio   | Use / limitation                                                                                        |
| ----------------------- | ------- | ------------------------------------------------------------------------------------------------------- |
| Primary / white         | 9.74:1  | Enabled actions, links, focus                                                                           |
| Text / white            | 16.67:1 | Body, labels, hints and placeholders                                                                    |
| Error / white           | 6.25:1  | Error text plus wording/invalid semantics                                                               |
| Secondary text / white  | 3.25:1  | Fails 4.5:1 for normal small text; not used for enabled small copy                                      |
| White / inactive button | 2.37:1  | Genuinely disabled/loading controls only; inactive-component exception                                  |
| Border / white          | 1.57:1  | Below 3:1 non-text target; retained approved default border, unresolved limitation for input boundaries |

Palette values are unchanged. Focus/invalid boundaries use approved primary/error colors with sufficient contrast. Low default input boundary contrast is explicitly not claimed compliant; owner review can later authorize use of a stronger existing palette color or another design treatment. This iteration does not claim full WCAG conformance or screen-reader certification.

## Preview and verification

`ui-preview.html` and `src/dev/` form a separate development entry. Open `/ui-preview.html` on local Vite. Standard build targets only production `index.html`; no gallery entry/component or mock adapters are reachable from `src/main.tsx`. The dev-entry runtime guard is additional protection, not an access-control mechanism for a public development server.

`src/components/ui/ui.test.tsx` checks behavior through user events and accessible queries; native dialog methods are stubbed only for jsdom lifecycle checks. `test/browser-review.js` uses external Playwright/Chromium against localhost to exercise real native modal behavior, sizing, local fonts, 200% text and reduced motion. See [screenshots/results](review/fe02/README.md). This evidence is separate from academic persisted both-app and production API acceptance. FE-03 routing/shell is implemented in a separate checkpoint; all full product screens remain unimplemented.

## FE-04 auth reference additions (provisional)

Auth reuses Inter 400/500/600/700, the approved palette, 60px primary button/24px radius, underline inputs, Avatar and native Dialog. No Bootstrap component styles or new dependency is introduced. `src/features/auth/Auth.css` owns `.unicon-auth-*` styles and provisional auth tokens: page max-width 1440px, form 660px, heading 2.5rem (2rem tablet/1.75rem mobile), page OTP height 80px/radius 18px (56px/12px mobile), modal width 600px and OTP height 60px, avatar preview 128px, brand mark 100px. These are local-reference adaptations, not exact Figma measurements. Existing Bootstrap breakpoints apply. Page/modal layouts share forms, not separate component libraries.

Visible labels remain dark and do not depend on placeholders. Error text uses approved Error, focus uses approved Primary. The previously recorded 1.57:1 Border and small secondary-text limitations remain; approved colors have not been changed and no full WCAG conformance is claimed. OTP errors are announced through a flow alert, countdowns avoid second-by-second live announcements, and each cell has a label under a group legend. The optional photo control is a native file input with a visible focus indicator around its preview/label. Built-review screenshots are linked in `review/fe04/README.md`.

Demo review chrome uses a floating bottom-right drawer with a 44px overlay control and a separately scrolling panel capped at 50dvh/420px. Opening it does not resize the product viewport. Demo and production share all product styles, responsive rules and document scrolling. Demo CSS styles review controls only; it must not override product geometry, typography or visibility. Content that exceeds the viewport remains reachable through normal page scrolling.

Logo rendering correction: the frontend copy of the owner-provided Figma SVG now paints lettering fill and stroke in one path instead of separate masked layers. This removes anti-aliasing seams while retaining the path geometry, brand colors and cap artwork. The original in `design/` is unchanged. See [enlarged before/after comparison](review/fe04/logo-rendering.png).

Auth typography review: owner-approved desktop title is now 48px (`--auth-heading-size: 3rem` at the default root size), superseding the earlier 56px review value and provisional 40px baseline. Tablet/mobile and modal sizes remain provisional; desktop line-height remains 1.2 pending review.

Auth spacing review: owner-approved desktop top/horizontal page inset is 60px (`--auth-page-inset`). Footer links have their own 25px bottom padding (`--auth-footer-bottom-inset`); the page adds no second bottom inset. Demo does not override these insets on short desktop viewports. Narrow-screen horizontal/top spacing remains provisionally 24px, with the same 25px footer bottom inset.

Desktop Welcome heading keeps “Be part of what happens” on one line and “next” on the second, at the approved 48px size. Its grid column can grow to the text's intrinsic width while the illustration yields space; the form retains its width cap. Narrow layouts retain natural wrapping.

Welcome typography owner review: title is Bold 700 / 48px desktop; field label Semibold 600 / 16px; placeholder and entered email Medium 500 / 21px; primary action Semibold 600 / 21px; Continue as a guest Medium 500 / 18px. Welcome-specific tokens are in Auth.css; other feature typography is not globally enlarged. Primary action line-height stays at provisional 1.2 so approved 60px minimum height/24px radius are retained at normal text size.

Welcome placeholder color is owner-approved `rgba(30, 30, 30, 0.5)` (`--color-text-secondary`): #1E1E1E at 50% alpha. The placeholder's own opacity stays 1 to avoid double attenuation; entered email text stays opaque.

Auth footer navigation (About / Privacy / Terms / Contact) is owner-reviewed 14px / Bold 700, retaining its independent 25px bottom inset.

Owner visual review removes text underlines from all links and button hover states. Active navigation retains its explicit aria-current, Primary color where applicable and Bold weight. Keyboard focus indicators remain unchanged; underline-style input borders are unaffected.

Continue as a guest uses owner-approved #15418A at 75% alpha (`--auth-guest-color: rgba(21, 65, 138, 0.75)`). Only the text color is translucent; the focus indicator retains the approved opaque Primary color.

Auth focus review: initial load/reload leaves native browser focus in place instead of programmatically outlining the title. Real SPA navigation and email/OTP/profile step changes still focus the heading. Native modal entry/return focus and visible keyboard indicators remain enabled.

Owner keyboard review makes auth titles explicit Tab stops (`tabIndex=0`). Initial refresh still does not focus the title; the existing focus-visible indicator appears when the owner navigates to it with Tab.

Owner-approved underline input focus uses the existing 2px bottom border in opaque Primary (#15418A) for both pointer and keyboard focus, without the external rectangle. Outlined inputs retain the shared focus outline. Invalid underline fields retain aria-invalid/error text; on blur their border returns to Error.

Auth desktop height adaptation: shared Auth.css now varies main vertical padding from 8–64px, heading bottom spacing from 16–48px and verification subtitle spacing from 12–32px with viewport height. Desktop title (48px), logo (240px), primary action (60px minimum/24px radius), 60px page inset and 25px footer inset are retained. The illustration keeps its aspect ratio within a height budget. Desktop Setup places photo and name fields alongside each other, then read-only identity, primary action and supporting text across the form width; modal/mobile Setup remains one column. This supersedes the earlier desktop single-column Setup geometry. The page retains min-height and normal document overflow; zoom, errors, longer content and short/mobile viewports may scroll rather than clip.

Latest auth typography review reduces the earlier 56px desktop title to 48px and scales the larger Welcome text accordingly. Existing tablet/mobile title rules remain 32px/28px; modal title remains 32px. Standard OTP/Setup body text stays readable at the existing sizes. Button/input geometry, weights, colors, forced Welcome “next” line break and shared desktop-height layout are retained. Earlier review screenshots describe their original typography.

Compact Welcome review supersedes the larger Welcome-only geometry: 600px maximum heading area with a 560px form, 48px minimum email field, 52px minimum primary action with 20px radius, 12px form gap, 4px label/input gap, 8px guest-action top margin and 12–24px page heading gap. Footer uses 14px text with 24px gaps (16px mobile). Desktop title remains 48px with “next” on its own line. These overrides are local to Welcome, including its modal form; shared Button/Input defaults and OTP/Setup control geometry remain unchanged. Continue as a guest retains a 44px minimum hit area. The larger text values in the preceding review are historical.

Shared email/OTP presentation: both steps use `.unicon-auth-flow--sign-in` for a 560px form, 52px/20px primary action, 21px action text and 12px gaps. OTP cells are centered portrait controls: 56×60px desktop and 48×52px mobile, with 12px radius; columns can shrink on narrower viewports. Secondary OTP actions share a wrapping row. Welcome retains left-aligned title text; OTP title/subtitle are centered over the 560px form. AuthPage measures the actual Welcome section and retains that reference height for OTP only while its visible content fits above the footer; this preserves the approved Welcome title and illustration positions, with OTP content extending downward. It never reserves a larger empty stage or moves Welcome upward. ResizeObserver rechecks content/viewport geometry; insufficient height, enlarged text and errors fall back to normal flow. Unsupported ResizeObserver also uses normal flow. Setup and modal retain natural layout; the step notification is presentation-only and does not duplicate authentication state or issue credentials.

OTP visual cleanup removes the visible code-expiration countdown and guest continuation from verification. Expiration enforcement, expired-state feedback and resend cooldown remain active. The measured desktop title anchor is retained; only OTP text alignment is centered. Welcome and Setup guest continuation remain available.

OTP subtitle is owner-approved 21px (1.3125rem) with inherited 1.5 line-height (31.5px); prompt remains Regular 400 and email Bold 700. This applies to the shared page/modal verification presentation.

OTP Resend/Change email actions reuse the 18px guest-continuation typography size through `--auth-secondary-action-size`; their existing button weights and 44px minimum hit areas remain.

OTP cell sizing review replaces full-form-width distribution with six bounded, centered columns: up to 56px wide/60px high with 28px gaps, or up to 48px wide/52px high with 8px gaps below 576px. `minmax(0, …)` permits narrow-screen shrinkage without horizontal overflow. Code typography, keyboard/paste behavior, form/button widths and title anchor are retained.

OTP spacing/type review increases cell gaps to 28px desktop / 16px mobile and digit weight to Semibold 600. Cell dimensions and narrow-screen shrinkage remain. The 28px gap is an owner-reviewed OTP-specific value outside the base spacing scale.

OTP secondary button review sets Resend and Change email to Medium 500. Verify retains the shared Continue primary-button Semibold 600 weight. Existing 21px primary / 18px secondary text sizes and control geometry remain; code digits stay Semibold 600.

OTP width clarification widens the cells themselves to 56px desktop / up to 48px mobile, preserving 60px/52px heights. Desktop gap stays 28px; mobile gap becomes 8px so the larger cells fit rather than shrink back to the prior widths. Narrow-screen columns can still shrink.

OTP focus review uses the existing 2px cell border in Primary on pointer/keyboard focus, without an external outline. Invalid cells keep aria-invalid/error feedback; after blur the Error border returns, matching underline-input behavior. Owner manual desktop sizing (52px width, 60px height, 14px gap) is preserved.

## Current auth frame composition

The shared form composition supersedes the earlier measured-Welcome-title anchor and edge-pinned layout. AuthPage now observes only the illustration height. Desktop Welcome/OTP use that height as their frame, with three shared grid rows: header, fields and controls. The outer rows grow equally, placing the fields at the illustration center; header and controls align toward the fields with owner-adjusted 32px gaps, leaving spare space outside the composition. The forms retain real form elements and share parent rows through CSS subgrid. OTP secondary actions are always a column (8px gap). Guest continuation belongs to Email/Setup controls, and remains absent from OTP. Existing cell geometry (52×60px desktop, 14px gap; mobile up to 48×52px, 8px gap), typography, focus and OTP behavior are retained.

Desktop onboarding spans the branding and illustration rows and starts at the 60px page inset, aligned with the logo. Its avatar, verified identity, name fields and controls form one vertical column, superseding the earlier side-by-side avatar/name layout. Mobile/tablet/modal remain in natural flow. Minimum-content sizing allows enlarged text, errors and small viewports to grow/scroll rather than clip. No backend/demo-adapter or credential changes.

Onboarding shares the Welcome/OTP control styles: 560px maximum form width, 52px minimum primary-button height, 20px button radius and 21px Semibold action text. Name inputs match Welcome with a 48px minimum height, 21px Medium text, 8px/12px padding and the same underline/focus/placeholder styling. These shared auth styles also apply inside AuthModal; base Button/Input tokens outside authentication remain unchanged.

## Self-profile presentation

The functional self-profile follows `design/profile/profile.png` and `editProfile.png`: a bordered 3:4 portrait beside name, verified institution, bio and summary facts; expandable private details; a text-publication composer and Blog list. Existing shell navigation/discovery remain shared. Unsupported social counters, presence indicators, Event tabs and interaction counts are omitted. The existing anonymous avatar is used when no profile photo exists; this change introduces no upload/storage API or mockup identities.

Edit profile uses the shared native Dialog with Personal, Education and General sections, underline fields and Cancel/Save changes actions. Drafts survive section changes; all changed leaves use the existing validated PATCH and authoritative reread. Institution remains read-only and privacy preferences are preserved. The portrait/details stack on phones, editor fields collapse to one column, and the modal scrolls within the viewport. The Blog composition reuses the fenced Feed APIs and private Query data; authentication and backend access rules remain unchanged.

## Shared publication/Event composer

Feed and Profile use one `PostComposer`, following `design/feed/createPost.png`
and `createEvent.png`. A circular Send action sits beside the text; the MapPin
button below toggles a bordered Event-details form without losing drafts. Fields
use shared underline inputs, native date/time controls, a three-part duration,
text location, optional capacity, tag chips and a Check in checkbox. Local time
zone is stated beside the date/time. Mobile expands Event fields across the composer
width and stacks date/time without horizontal overflow. Images and unsupported
sharing controls are omitted. New Event previews show authorized title, schedule,
duration, location, optional limit and tags, without invented participants/counts.

## Feed reference presentation

The functional Feed follows `design/feed/feed.png`: full-width central-column tabs
with an active underline, a compact shared composer, thin row separators, avatars,
author/institution headings and relative publication timestamps (the exact timestamp
remains in the time element/title). Event rows use a provisional reference-derived
light blue `#DFEFFF` surface; their title precedes announcement text and authorized
Event details. Social actions, attendance/counts and menus without backend support
are omitted. Profile retains its existing header and editor; its Blog uses the same full-width publication cards and composer as Feed.

Search in the top bar filters text, Event titles, locations and tags within the
latest 50 loaded own publications, combined with the existing Events/Posts tabs.
It does not issue server searches or widen access. Closing search clears its local
term. The refresh icon reuses the explicit read operation. Input height grows for
nonempty text and remains stable across focus changes so the Event toggle stays
clickable. Narrow layouts retain reachable 44px toolbar controls, wrapping content
and the existing mobile navigation. The shared shell/discovery data is unchanged.

Profile Blog reuses the Feed card markup and styles, including avatar geometry,
author/institution headings, relative timestamps, announcement spacing and Event
surfaces. Its Blog heading has a compact refresh action; former profile-only card
styles are removed. The explanatory “Only you…” labels are hidden in Profile and
Feed; server-side privacy and authorization remain unchanged.

Profile Log out is a primary button with a logout icon, fixed 24px from the bottom
right of the viewport. On mobile it sits 16px above the measured bottom navigation
and 16px from the right edge. Profile content reserves space below its last item;
the shared native editor stays above the action in the dialog top layer. The existing
logout command, pending state and error handling are unchanged.
