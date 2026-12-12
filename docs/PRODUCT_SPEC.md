# UniCon product specification

Status: Session 01B review, December 12, 2026. This specifies Part 2 target behavior; it is not a description of implemented features. Approved rules come from the owner's brief, subject to [academic requirements](ACADEMIC_REQUIREMENTS.md). Physical storage and technical proposals belong in [Architecture](ARCHITECTURE.md). Delivery scope belongs in [Implementation plan](IMPLEMENTATION_PLAN.md).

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

## Selected authentication and onboarding

Email OTP plus JWT is the approved product direction. The owner reports OTP was covered in COMP229; separate instructor OTP approval is not a blocking dependency, and no formal approval is asserted. The PDF registration example remains an academic caveat. Existing password auth stays until the planned coordinated replacement stage. No separate registration/login journeys or mandatory password creation are planned.

1. Enter student email; backend validates format and supported domain.
2. Request a six-digit email code using an account-neutral response.
3. Verify code; reveal existing/new/onboarding state only after successful email proof.
4. Existing completed account enters Home; otherwise show one short onboarding form.
5. Require only first name. Last name and profile photo are optional. Email and institution come from verification, not user editing.
6. Complete onboarding and enter Home immediately. Reopening an incomplete own profile uses Edit Profile, not another wizard.

Resume unfinished onboarding through fresh email proof or a valid restricted onboarding session. It must not provide full network access. Names/fields are provisional: email, emailVerifiedAt, institutionId, firstName, lastName, profilePhoto, onboardingCompletedAt. Date of birth, education details, lifestyle and bio are never prerequisites for joining.

Provisional security parameters: six digits, cryptographic generation, ten-minute expiry, 60-second resend cooldown, five attempts per challenge, single use, resend invalidates previous code, no plaintext storage. Rate limit both normalized email and IP. Exact endpoints remain provisional. Selected preferred session architecture: short-lived access JWT in frontend memory, rotating refresh credential in Secure HttpOnly cookie, hashed server-side session records in MongoDB, revocation/server logout/reuse detection and session/account validation. Restore a valid session after page reload through refresh without requiring OTP again. Lifetimes, expiration/concurrency/multi-device behavior, cookie/domain topology/CORS/CSRF and rotation failures remain open configuration decisions.

AuthPage and AuthModal share forms, validation and state machine. States: email entry, verification, onboarding; include loading, disabled, validation failure and success. Welcome shows branding, slogan, student email, Continue, Continue as a guest, About/Privacy/Terms/Contact. Verification shows destination email, six-digit input, Verify, countdown, resend and Change email. Onboarding shows optional photo, required first name, optional last name and Join UniCon.

OTP interaction supports digits only, focus advance, Backspace, complete-code paste, accessible labels and resend. Modal must preserve the current guest page. Successful auth refreshes application state/feed without requiring reload. Remembering an intended action is optional; do not automatically like/join/post after auth without user confirmation.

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

Visibility: Everyone (authenticated users), Friends only, Only me. Profile-level and field-level rules are enforced server-side. No profile is guest-accessible. Proposed defaults: private profile, sensitive fields Only me, presence hidden; onboarding does not silently publish personal details. Basic identity preview for private profiles, relationship counts/list visibility, birthday granularity and default publication visibility require owner review. The mockups are not permission to expose all header data.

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

This is a proposed cut of the broader target specification. New Authentication and User foundation precede new Event business logic; the integrated academic Event flow is the P9 gate. If time is short, reduce social/messaging/notification breadth rather than restoring the superseded password-first delivery order. Existing Part 1 password auth remains operational during transition until cutover.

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

Approved: Email OTP, preferred memory-JWT/rotating-HttpOnly-refresh/server-session architecture and separate Post/Event collections. Still review: session lifetimes/expiration/devices/concurrency/cookies/topology/CORS/CSRF/rotation failure handling; Feed eligibility/canonical dedup and repeated-announcement rules; independent versus shared Event/Post interactions; linked inaccessible Event presentation; supported institutions/domains; publication Everyone/public consent; private/blocked header defaults; wall privacy intersection/removal; blocking old relationships/interactions/events/messages; Event lifecycle/history audience and check-in method; message initiation/presence; account/email/institution change and retention; share/view semantics; final MVP cut and schedule. No session deadline or complete team roster was provided; known header identity is `301468504 - Vadim Iskakov` (owner-supplied).
