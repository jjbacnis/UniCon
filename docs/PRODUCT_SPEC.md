# UniCon product specification

Status: approved target behavior with P5 backend authentication/Session routes accepted and 6B minimal profile completion/same-Session elevation owner-accepted, and 6C self-profile management implemented pending final review. Frontend authentication (P7), Notifications/Sessions UI (P13) and deployment acceptance (P14) remain future work. This specifies Part 2 target behavior; it is not a description of implemented features. Approved rules come from the owner's brief, subject to [academic requirements](ACADEMIC_REQUIREMENTS.md). Physical storage and technical proposals belong in [Architecture](ARCHITECTURE.md). Delivery scope belongs in [Implementation plan](IMPLEMENTATION_PLAN.md).

## Product and core concepts

UniCon connects students across institutions to meet, publish, communicate and organize events. Slogan: **Be part of what happens next**. Event is the primary coursework record and an independent entity with its own identity, lifecycle, participants, status and history. Posts and Events have separate storage and can share frontend presentation/policies/interaction helpers without sharing identity. A Post may optionally reference an Event; several Posts may announce the same Event. Event can exist without a Post or any Feed/Wall appearance.

Approved direction does not make every feature mandatory for the first release. Keep both apps running and deliver the academic event flow before social breadth.

## Access states

| State | Permitted access |
| --- | --- |
| Guest | Public informational pages, redacted public posts/events/search; no social identity access |
| Verification in progress | Request/verify code and guest access; no protected resources |
| Verified, onboarding incomplete | Narrow registration-completion operations and guest access only |
| Authenticated student | Completed onboarding; protected operations subject to ownership/privacy/blocking |

Institutional email control is not proof of current student enrollment. Institution support and domains must be curated; `.edu` suffix checks are insufficient. Administrative roles are not academically mandated. Minimal moderation privileges require review and cannot override owner-only editing or no Event deletion.

## Institutional authentication and account lifecycle (P5-P7 target)

Institutional email OTP replaces passwords at the reviewed P5 backend cutover. There are no separate registration/login journeys, student/teacher account types or mandatory passwords. Any holder of an allowed institutional mailbox is eligible; email control is not proof of enrollment. Institution has name, shortName, slug, multiple exact normalized email domains and registrationEnabled. No suffix or implicit subdomain matching is permitted. Centennial College is first with approved exact domains my.centennialcollege.ca and centennialcollege.ca; official institutional-use evidence is recorded in Architecture. Production activation still requires controlled delivery smoke. Email control does not establish enrollment, employment or a specific role. Campus belongs to future Education/Profile functionality.

User ID is stable identity. Approved normalization trims surrounding whitespace, lowercases the bounded whole ASCII email, rejects ambiguous Unicode/control input and never rewrites plus aliases/dots. Unique email does not guarantee unique physical person. Email and institution are immutable through user APIs in V1; email change is deferred. Institution is assigned by backend from verified email. Institution retains exclusive ownership of its domains even when registrationEnabled is false; disabling registration never releases domains to another Institution. The registrationEnabled flag controls new User creation only: existing active users, including incomplete onboarding, can still sign in/continue when it is false. Domain retirement/reassignment remains deferred; never silently transfer identities. P5 provisions the first and subsequent Institutions and promotes eligible existing users by ID through guarded operator commands only; no Institution administrative HTTP endpoint, full CRUD, admin panel, public catalog, startup seed or first-user auto-admin. Admin API is future Admin Panel scope.

| OTP rule | Required behavior |
| --- | --- |
| Code / lifetime | Six digits, including leading zeroes; ten minutes from original challenge creation |
| Attempts | Five incorrect verifications lock the challenge; five-minute lock cooldown before a new challenge, subject to all other limits |
| Resend | At least 60 seconds between reservations; at most three resends; same OTP, same expiration, unchanged attempt count |
| Repeat request-code | Reuses an active challenge; never resets expiry/attempts or invalidates its code; does not implicitly resend |
| State | ACTIVE, CONSUMED, LOCKED, EXPIRED; successful consumption is single-use |
| Abuse controls | Persistent email/IP limits, rolling failed-verification and email-send budgets, global provider budget; responses include Retry-After when applicable |

Before successful proof, responses do not reveal whether an account exists, its status or onboarding state. Unsupported domains may produce an institution-level error, never an account lookup result. Security errors remain safe and machine-readable. Delivery failure never creates a replacement OTP automatically; provider acceptance is not guaranteed inbox delivery. Limits may temporarily prevent a legitimate person signing in to a targeted email; this residual denial-of-service risk cannot be eliminated by new challenges.

Only successful verification creates a User. New users are active with onboarding incomplete; account status is separately active/suspended/deleted, never pending. Existing incomplete users resume Setup Profile after valid session restoration or new OTP when required. Reverification reuses the same User. V1 does not automatically delete incomplete accounts. They have no search/recommendations/public profile/social/Post/Event/Message access.

Setup Profile requires first name only; last name and photo are optional. Email/institution are already established. P5 provides identity/restricted sessions; accepted 6A defines contracts, 6B implements completion and same-Session full epoch transition, 6C implements backend profile management, and P7 will implement the UI. Another onboarding Session may elevate separately with its current proof pair using the saved profile without rewriting it. Returning before completion resumes Setup Profile. After completion normal editing uses Edit Profile. No education, birth date, lifestyle or bio prerequisite is introduced. Suspended/deleted accounts cannot receive effective sessions and OTP cannot reactivate them. Physical User deletion, recovery, anonymization and retention require later review; retaining related history does not imply indefinite retention of all personal data.

AuthPage and AuthModal in P7 share email/verification/onboarding state, loading/errors, accessible six-digit paste/input, countdown and resend. Guest route is preserved by the modal. Successful authentication updates application state without automatic execution of a previously attempted protected action. Branding/information links and optional intended-action recovery remain as previously specified.

## Sessions and security management (P5 backend, P7/P13 frontend)

Access JWT lasts 15 minutes, lives only in frontend memory and uses Bearer authorization. A rotating refresh credential, opaque to browser application code, lives in an HttpOnly cookie; reload restores a valid session without OTP. Full sessions have a 30-day inactivity timeout renewed by successful refresh, with no absolute lifetime. This deliberate convenience trade-off permits an indefinitely maintained stolen session until detection/revocation; immediate session/account checks, rotation, notifications and session management mitigate but do not remove that risk. Onboarding sessions have a fixed 24-hour lifetime and cannot be renewed indefinitely.

At most 20 active sessions per User, including onboarding sessions. Expired/revoked sessions do not count. A new login at the limit is rejected; it never evicts another session or bypasses the limit. Lost devices require an existing accessible session or UniCon Support; support recovery is out of P5. Lost refresh responses can leave an inaccessible session occupying a slot until expiry or permitted revocation. No automatic eviction is added.

Every subsequent login session has managementAllowedAt = createdAt + 24 hours. It can use ordinary features when onboarding is complete, list sessions, rename itself and revoke itself immediately; it cannot rename/revoke another session, revoke all others or perform future sensitive management without further checks until the cooldown expires. The first registration session has managementAllowedAt = createdAt and gains usable management permissions after onboarding completion. No isPrimary field or first-session visual badge is added. Rotation and onboarding completion preserve session identity, original sign-in time, name and managementAllowedAt.

Settings → Sessions (P13) lists current/other sessions, browser/OS, sign-in and last-active times, editable names (maximum 50 characters; null resets), and individual/revoke-others controls. It explains the 20-session limit and current management restrictions. Backend permissions are evaluated at request time. Device metadata is descriptive, never identity proof. Deleting a session means logical revocation.

A new session on an existing account produces a security email and a future Security-category in-app notification integration record. First registration is excluded. Refresh, another tab, session restoration, rename and onboarding completion never produce new-sign-in alerts. Proven refresh reuse outside a five-second conflict grace period revokes only the affected session and generates a compromise alert. Alerts contain sign-in time/browser/OS and instructions to check Sessions, never tokens or excessive personal data. P5 implements security email and a deduplicated integration boundary; P13 implements in-app infrastructure/settings/UI. Email failure after session commit cannot undo login or create duplicate sessions.

D12 selects hardened Authenticated Refresh Token Sequence: constant-size refresh state in Session, SHA-256 canonical-body commitment without MAC and independently keyed HMAC-SHA-256 credential signed only after confirmed commit. No separate historical refresh-token collection or metadata encryption. An eight-entry ring preserves each consumed credential's original five-second grace; rotation is temporarily rejected rather than evicting live entries. Signing keys rotate every 90 days, retired verifiers remain 35 days after last permitted signing and current credentials migrate on successful refresh; compromised-key incidents can require revocation and OTP. Historical reuse cannot be recognized after its verification key is removed; the owner accepts the documented key-compromise targeted revocation DoS risk. The credential remains opaque to frontend code and statefully checked, not a stateless access JWT. Grace, lost-response handling, scope-epoch isolation and all session lifetimes/limits/permissions above remain binding. D18 preserves GET me in P5, defers PATCH me to P6 and removes legacy PUT/DELETE me at P5 cutover.

## Guest Mode and public data

Guest may browse public Posts and Events, For you / Events / Posts tabs, public event details and tags, permitted aggregate counters, search public content and copy public links. Guest For you is not personalized. Guest cannot view profiles, author identity or institution, participants, comments, history, social lists, user search, friends/private content, Messages or Notifications; cannot compose, like, comment, join, check in, follow or message. Protected UI actions open AuthModal and backend still rejects unauthorized requests.

Author presentation is static: default UniCon avatar, `UniCon user`, `Members only`, with no clickable profile and no values derived from the author. Guest sidebar contains Don't just watch, Don't miss out (public events), Trending event tags (public events). No Expand your circle.

Backend explicit allowlist DTOs are approved: PublicPostDTO, PublicEventDTO, Authenticated Post DTO and Authenticated Event DTO. Never serialize a full document then hide fields or subtract known private keys.

04K implements the current Event DTO boundary: /api/public/events returns only id/title/description/optional location/date/lat/lng/status; authenticated /api/events adds owner-policy canEdit, including create/update responses. The current model has no full visibility policy: until implemented, public reads must be used only with safe synthetic test data. This is not approval to expose real personal Event content. SelfUserDTO, AdminUserDTO and admin-only EventHistoryDTO cover existing account/history responses; exact field sets are in Backend README. Target Post DTOs, Guest UI and future Event fields below remain planned.

| DTO | Provisional permitted content |
| --- | --- |
| PublicPostDTO | Post ID/type, public authored text, creation time, approved aggregate counters; optional Event presentation only after independent access check |
| PublicEventDTO | Event ID/type, title/description, public location, start/end, status, tags, participant count/limit, approved aggregate counters |

Never return author ID/name/avatar/email/institution, participant/comment/friend identities or internal authorization data. An Event/Post ID can be public for navigation. Public counts do not grant list access. Profile “Everyone” means authenticated users; publication “Everyone” and guest visibility need separate, explicit agreement.

Allowlisting does not remove personal information in user-written text, locations, images or attachments. Proposed first release: public-visibility warning and preview, text-focused public content, no public personal attachments initially, instructions not to publish personal contact/private addresses, owner edit/cancel/report route when available. Do not promise automated moderation or perfect anonymity. These restrictions need review.

## Application sections and shared interface

Welcome / Verification / Onboarding; Guest Feed; Home; Notifications; Messages; Profile; Settings and Privacy; Post Details; Event Details; Event History; Event Management; About; Privacy; Terms; Contact.

Main desktop shell: left navigation, main content, right discovery. Guest shell removes protected navigation/composer/user suggestions. Messaging shell: compact navigation, conversation list, active chat, fixed header/input and scrollable messages with branded background. URL navigation, loading/error/empty states, keyboard access, focus management and responsive layouts are required. Desktop visual detail may precede mobile polish; responsive support must ship before submission.

Public information pages can be static. Final legal copy is outside this session. Do not invent retention promises, legal duties or prior consent.

## Profiles and privacy

Personal: first/last name, birthday, bio, profile picture and avatar. Education: fixed verified institution, program, semester, expected graduation. Lifestyle (called General in mockups): home country, city, housing, languages. Optional fields remain optional.

Profile states: own/other, populated/empty, available-to-authenticated, private, blocked. Tabs: Wall, Hosted, Joined, Archive; Archive is owner-only. Stats: Friends, Followers, Following, Hosted events. Edit Profile manages sections and field visibility. Use one reusable cropper for rectangular profile photo and round avatar.

Visibility: Everyone (authenticated users), Friends only, Only me. No profile is guest-accessible. Owner-approved P6 defaults: private profile, every optional personal field Only me, presence hidden; onboarding never silently publishes personal details. P6 implements self-profile API and stored preferences only; foreign-profile reads/previews and friendship/blocking-dependent enforcement remain P10, without permissive placeholders. Education V1 is one verified institution with optional program, semester and expected graduation; no history, extra institutions or campus catalog. Exact P6 field/API contracts are in [Profile and Onboarding](PROFILE_ONBOARDING.md). Basic identity preview, relationship counts/list visibility, birthday presentation granularity and publication visibility remain later review decisions. The mockups are not permission to expose header data.

## Follow, friendship and blocking

Follow/unfollow are directional; mutual following derives friendship, without friend requests. Support follow back, followers/following/friends, mutual friends and simple suggested users. Forbid self-follow, duplicate edges and blocked interactions.

Friends may place regular posts on each other's walls and view permitted friends-only content. Blocking must be enforced across profiles, follows, publications/comments, events/participants, messaging, notifications and recommendations, in both directions where interaction would reveal/access the blocked relationship.

Unresolved blocking semantics: remove or retain follow edges; freeze/read or hide existing conversations; retain/hide old likes/comments/wall posts; handling shared events and existing participants; restoration after unblock. Proposed safe direction: remove both follows, stop new interactions, preserve records/history, do not automatically restore relationships after unblock. This is not yet approved. Blocking must not erase mandatory audit records; their authorized presentation must reconcile audit and privacy.

## Posts, Events and walls

Approved relationship: Posts and Events are independent entities. Post may carry optional eventId pointing to an existing Event; multiple Posts may link the same Event. Event alone owns its title/description/schedule/location/status and other Event facts. Linked Posts may have their own announcement text, but do not duplicate authoritative Event data. All linked previews resolve current Event data under viewer permissions, so edits are reflected on refetch rather than requiring copied fields to synchronize. Deleting a regular linked Post never deletes Event, participants or history; those reference Event directly.

A public Post does not make its referenced Event public. Apply separate Event access checks and public/authenticated Event mapping inside any permitted preview. Never expose hidden Event data or identifiers through a link/preview; neutral unavailable-link behavior requires review. Generic frontend cards can reuse content/actions/layout, without a shared MongoDB entity or identity.

Shared capabilities: likes/comments/replies, sharing/views, authorization/privacy and archiving. Shared interaction collections using targetType POST/EVENT plus targetId are a technical option. **Open product decision:** whether Event and linked Post interactions are independent or shared. No implicit merging of likes/comments/counts is approved. Archiving remains entity-aware and cannot remove Event/history. Shared capability does not mean every interaction is academic MVP.

Regular Post: create/edit/delete own content, provisional 300-character text limit. A friend can post to another friend's wall; Event creation on another person's wall is disallowed; friend-wall Post links/announcements require the usual wall permissions and separate Event access. Author edits own content; wall owner may remove a foreign regular post from their wall but cannot edit its text. Whether removal deletes the post or only its wall placement must be decided; recommend placement removal.

Effective visibility must account for content visibility, wall/profile privacy, friendship and blocking. Proposed rule: intersect access constraints, never widen visibility through placement or sharing. Exact guest visibility of an otherwise public post on a private wall needs approval. Copying a link never grants access.

Context menu is permission/type-aware: edit, copy link, archive, remove from wall or delete regular Post as applicable. Not interested, unfollow shortcuts, pinning, hiding and reports are secondary. Share may initially mean copy link; repost semantics need definition. Likes/comments/replies use protected identities; guest cannot read comment bodies. View uniqueness and counters need definition, including whether guest views are persisted.

## Events and lifecycle

04J implementation decision: the current Event model accepts only published/cancelled. The deleted Event status and physical deletion are removed. Old Event records are not being imported; no migration, legacy-status handling or compatibility layer is required. Existing database records must not be modified as part of this schema change. Target architecture/product rules take priority over unnecessary old-model compatibility. Full Event lifecycle remains P8.

Event visibility is independent of Feed eligibility: a public Event can be absent from Feed/Wall and still be accessible through Event listing/details. Future Events Hub and interactive map may read Events independently, but are not current-release requirements. Exact inclusion/placement rules will be agreed before Feed implementation.

Create/edit: title, description, text location, start date/time, duration/end, optional capacity, tags, check-in enabled and visibility. Times must be consistent and timezone handling explicit. Proposed statuses Upcoming, Ongoing, Completed, Cancelled; a stored status field is academically required. Stored-versus-derived lifecycle approach is an architectural decision.

Only completed authenticated accounts create; only owner edits. No user physical deletion, including admin. Cancellation changes state; archive never destroys Event/history. Prevent duplicate participation and capacity overflow under concurrent requests. Join/leave and optional attendance/check-in are protected. Event tags apply only to Events. Friends-only content is inaccessible to guests and unauthorized students.

Cards may show Going, Checked-in/Attended, capacity, Friends attending and Join/Check-in according to state/permission. Guests may receive allowed totals only, no identities or friend indicators. Upcoming is light blue and Ongoing light green in references; Completed/Cancelled styling needs definition, with textual labels rather than color alone.

Proposed lifecycle boundaries: Upcoming before start; Ongoing from start until end; Completed at/after end; Cancelled overrides schedule. Owner cancellation rules, editing after start/completion, capacity reduction, host membership, participant removal, schedule changes, timezone display and reactivation are unresolved. Recommended first check-in option is owner-marked attendance or authenticated self check-in within a defined window; QR/numeric presence proof is not decided. A check-in toggle is not evidence of attendance security.

## Event history

Mandatory audit trail retains Event ID, actor ID, actor display-name snapshot (username equivalent to confirm with instructor), action type, occurrence time, human-readable change description and optional structured old/new changes. Keep actor snapshot when names later change. Do not include email or hidden profile fields in snapshots.

Record creation, edits with changed fields, lifecycle/status changes, cancellation, join, leave, check-in and participant management when implemented. No silent change to mandatory interactions. Preserve history after completion/cancellation/archive. Expose through an authenticated GUI for viewers authorized to access the Event; guest denied. Exact visibility of participant actor names in history requires review. Operations/history must succeed consistently, without partially successful changes presented as failures.

## Feed and discovery

Feed is a separate read-composition module combining Posts and Events, with eligibility/filtering/sort/pagination, privacy/blocking and public/authenticated mapping. It does not create or manage either entity. Tabs: For you, Events, Posts. Event visibility does not automatically enroll it in Feed. Guest sees only permitted public data; friendship/blocking/profile/wall checks apply to authenticated results. Before social policies are implemented, friends-only features stay disabled or denied, never temporarily public.

Proposed ordering is stable creation time plus a fixed type and ID tie-breaker, with a cursor anchored at the first request. Proposed mixed-feed deduplication selects one eligible representative per Event: direct Event first, otherwise latest eligible linked announcement, selected before continuation/limit across the eligible source scope. This is a proposal, not approved eligibility or suppression policy: decide whether all linked Posts are announcements and when repeated authored announcements should remain visible. It must not use hidden Event data to suppress public content or reveal Event existence. Filtering tabs changes the candidate scope. See Architecture for two-collection query options, current-access checks and mutation limitations; no materialized feed or feed collection planned. Avoid ML/embeddings or unstable random ranking.

Authenticated sidebar: Expand your circle (mutual friends/institution), Don't miss out (accessible upcoming/ongoing Events, friends/popularity/start time), Trending event tags (accessible active Events only). Exclude self and blocked users; exclude already-followed recommendations as a proposed rule requiring review. Guest recommendations and trends use public Events only. Define ranking/count windows before implementation; sidebar recommendations never bypass policies.

## Messaging

Target: direct text conversations between two users, conversation search/list, unread counts, read receipts, online/last seen, pin/mute per user. Sending and Failed are client states; Sent follows server persistence; Read follows recipient read position. Unique direct conversation per unordered pair, participant-only access, paginated messages, reliable retry without duplicate sends. Non-friend messaging rule, block effects and presence visibility require review; proposed default friends-only initiation and hidden presence.

Real-time transport is an architectural proposal. Image attachments, editing/deletion/replies/forwarding are secondary. Group chats, voice messages/calls and video calls are out of MVP. Message notices are not duplicated in Notifications.

## Notifications and settings

Target notifications: new follower, friendship/follow-back, wall post, like, comment/reply, Event join/check-in/update/cancel/reminder. Read/unread, counter, mark one/all, pagination, related navigation; All/Social/Events filters. Recheck blocking and target visibility at read/navigation; inaccessible targets show neutral unavailable state. Grouping and automated reminders are secondary.

Settings cover profile/field visibility, notification preferences, blocked users, presence, account settings and logout. Account deletion, email/institution changes, retention and old message/history policies require explicit decisions. Existing self-delete API is not approval of a final retention policy.

## Delivery scope

| Tier | Scope |
| --- | --- |
| Mandatory academic | Both apps runnable, JWT/user/profile management, owned Event create/edit/status workflow, public Event GUI, secure dashboard/management/status indicators, complete persisted history GUI, validation, responsive framework, documentation, Git/cloud submission |
| Required foundation before new Event logic | Selected institutional OTP/session management, minimal onboarding and User foundation (P5-P6), frontend foundation/auth UI (P7) |
| Core product expansion after academic slice | Safe Guest feed, richer profile/privacy, follow/block, combined Post/Event feed, regular posts, capacity-safe join/leave |
| Secondary; implement only if time allows | Comments/replies/likes, friend wall posts, richer discovery, direct messaging, notification center, optional check-in, avatar editing, broader settings; exact promotion to MVP requires review |
| Optional future | Reposts, pin/hide/report tools, grouping/reminders, message media/edit/delete/reply/forward, richer recommendations |
| Out of main scope | Events Hub and maps (future architectural possibilities only), group chat, voice/video, microservices, complex moderation, ML recommendations, premature scaling |

This is a proposed cut of the broader target specification. New Authentication and User foundation precede new Event business logic; the integrated academic Event flow is the P9 gate. If time is short, reduce social/messaging/notification breadth rather than restoring the superseded password-first delivery order. Existing Part 1 password auth remains operational only until the reviewed P5 backend cutover; the approved temporary frontend-auth exception ends at P7.

## Inspected design inventory and implications

All following PNGs were opened in contact sheets, with no personal demo values copied here:

- `design/auth/`: `01-welcome.png`, `02-verify.png`, `03-accountSetup.png` (full pages).
- `design/guest/`: `01-feed.png`, `02-join.png`, `03-verify.png`, `04-accountSetup.png` (redacted feed and modal auth).
- `design/feed/`: `feed.png`, `createPost.png`, `createEvent.png` (shared cards, composer, tags, state colors, sidebar).
- `design/profile/`: `profile.png`, `emptyMine.png`, `emptyNotMine.png`, `private.png`, `blockedYou.png`, `Follower.png`, `friends.png`, `friendList.png`, `detailsPersonal.png`, `detailsEducation.png`, `detailsGeneral.png`, `editProfile.png`, `editEducation.png`, `editGeneral.png`, `adjustAvatar.png`.
- `design/messages/image.png`: compact shell, search, pinned/muted markers, bubbles, receipts and presence.
- `design/notifications/notifications.png`: filters, activity rows, follow actions and grouped likes.
- `design/assets/backgrounds/chatBackground.png`: opened branded background.

Asset SVG sources inspected (not independently rendered): `branding/logo.svg` (wordmark), `branding/icon.svg` (brand illustration), `avatars/avatar.svg` (default profile/guest avatar). No remote hrefs found in these SVG sources. Use these originals in the future frontend rather than approximating branding; keep `design/` unchanged and copy production assets later.

No dedicated Event Details/History/Management, Settings, full context-menu, standalone public information or mobile screens found. This does not remove those requirements. Small menu/details were reviewed at reference overview scale; exact text/measurements should be revisited at native size during implementation.

Conflicts/additional candidates: blocked/private profile headers retain personal information in designs; proposed privacy rules must override them. Profile category General maps to Lifestyle. Own wall label Blog differs from agreed Wall. Everyone label does not distinguish authenticated-only from guest publishing. Guest card interaction icons are auth prompts, not permissions. Media/location composer icons, grouped notifications, reports and widget dismissal are not automatic MVP commitments. Real-looking email/photos/profile data require replacement or permission before public reference publication; no assumption that they are synthetic.

## Decision register

Approved: Email OTP, preferred memory-JWT/rotating-HttpOnly-refresh/server-session architecture and separate Post/Event collections. Session 06 fixes OTP/session lifetimes, limit/cooldown and same-site topology above. All D01-D18 decisions are approved, including D01 operator-only scope, D12 hardened C and D18 User-route cutover. P5 foundations through unmounted 06D.2 Access JWT/current-state authorization are implemented; OTP/Session HTTP, rotation and browser authentication remain unimplemented. Future-phase review still covers: Feed eligibility/canonical dedup and repeated-announcement rules; independent versus shared Event/Post interactions; linked inaccessible Event presentation; supported institutions/domains; publication Everyone/public consent; private/blocked header defaults; wall privacy intersection/removal; blocking old relationships/interactions/events/messages; Event lifecycle/history audience and check-in method; message initiation/presence; account/email/institution change and retention; share/view semantics; final MVP cut and schedule. No session deadline or complete team roster was provided; known header identity is `301468504 - Vadim Iskakov` (owner-supplied).
