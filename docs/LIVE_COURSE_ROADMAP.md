# Live-course roadmap (Agora alignment)

This roadmap records the work agreed after comparing the Agora implementation brief with the existing Alif codebase. The existing app already has server-issued RTC tokens, server-controlled roles, non-guessable channels, native + web Agora rooms, recording, and RLS. The phases below close the remaining gaps.

## Phase A — Real-device validation config

**Goal:** make it possible to test the native Agora room on a physical device with a development build.

- Replace the `REPLACE_WITH_EXPO_EAS_PROJECT_ID` placeholder in `mobile/app.json` with the real Expo project ID (`eas init`).
- Point `EXPO_PUBLIC_API_URL` at a reachable API (LAN IP or HTTPS tunnel). `mobile/src/api/client.ts` already prefers this env var over the `localhost` fallback.
- Document the exact build/install/join checklist in `mobile/README.md`. Use an HTTPS tunnel for device testing so no cleartext-traffic exception is needed.
- **Status:** documented; EAS project ID pending from project owner.

## Phase B — Role-scoped native permissions

**Goal:** learners stay audience-only and are not asked for camera/microphone access.

- `mobile/src/rtc/AgoraRtc.native.tsx` derives Android permissions from the server-provided role: publisher requests camera + microphone; audience requests neither.
- `enableAudio()`/`enableVideo()` stay enabled for both roles so remote playback still renders.
- Web already creates local tracks only for publishers; no change needed there.
- **Status:** implemented.

## Phase C — Participant roles and join/leave tracking

**Goal:** track hosts and learners with one row per participant per session, while preserving the existing 360-profile attendance metrics.

- `LiveAttendance` gains a `LiveParticipantRole` enum (`HOST`, `COHOST`, `LEARNER`) and its `studentId` column becomes `userId`.
- Token issuance records the instructor as `HOST` and students as `LEARNER`. Renewals refresh `lastSeenAt`; leaving stamps `leftAt` for every role.
- `COHOST` is assigned to school staff so they can moderate without receiving a publisher RTC role.
- `/live/sessions/:id/attendance/leave` keeps its path for client compatibility.
- **Status:** implemented.

## Phase D — RLS hardening for live reads

**Goal:** apply transaction-scoped Postgres RLS to live-session reads instead of relying only on application checks.

- Session reads (`getSession`, `listSessions`, token lookup, playback source) run through `withDb()` with a context derived from `AuthContext`.
- Owners run as platform actors; school members run with their school/user context; platform instructors run with user-only context.
- An RLS policy permits a user to read sessions they teach, in addition to the existing tenant and `visibleSchoolIds` policies.
- Trusted writes (status changes, attendance, recording events) remain on `withSystem()` after authorization.
- **Status:** implemented.

## Phase E — Chat/Q&A, hand-raising, moderation, analytics

**Goal:** add classroom interaction without a new native SDK, token surface, or secrets.

- New models: `LiveQuestion` (with moderation status), `LiveHandRaise`, `LiveModerationAction` (audit trail).
- REST endpoints under `/live/sessions/:id`, with role checks and safe DTOs. REST polling is used on mobile instead of Agora Signaling/RTM, so media authorization and course authorization stay on the backend.
- Moderation: instructors answer/hide/remove questions, clear hand-raises, and remove a participant (which revokes token renewal and makes the client leave on the next 403).
- Analytics: bounded session summary built from existing rows.
- **Status:** implemented.

## Phase F — Verification

- `npm run typecheck`, `npm run typecheck:agora`, `npm test`, `npm run build`, and `git diff --check` passed for `server` and `mobile`; the server suite ran 22 files / 163 tests.
- `server/tests/live-interaction.test.ts` covers roles, idempotent leave, RLS denial/shared/instructor reads, HTTP validation, Q&A moderation, hands, removal, and bounded summaries.
- Real Cloud Recording test via `docs/AGORA_TESTING.md` remains pending real `AGORA_RECORDING_*` credentials, storage config, and a public HTTPS callback URL.
- Physical-device checklist from Phase A remains pending a real EAS project ID and reachable API URL; real audio/video join cannot be proven from Node alone.
- **Status:** automated verification passed; real recording and device validation pending external credentials.

## Decisions kept deliberately

- Channel names stay `alif-<random>` rather than `course_<id>_session_<id>`: the generated value is non-guessable and reveals no course/session IDs.
- API paths stay `/api/v1/live/sessions/:id/token` and `/attendance/leave`; they are equivalent to the brief's `/join` and `/leave` and changing them would break existing clients.
- `AGORA_APP_CERTIFICATE` and recording credentials never leave `server/.env`; mobile config only ever receives short-lived server-issued tokens.
