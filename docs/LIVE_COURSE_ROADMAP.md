# Live-course roadmap (self-hosted LiveKit alignment)

This roadmap records the work completed while replacing the earlier RTC integration with self-hosted LiveKit. The app now issues short-lived server-signed LiveKit tokens, controls publish/subscribe grants, uses a generated `roomName`, records via a separate Egress worker, and keeps live reads under Postgres RLS. The phases below track validation and the remaining external setup.

## Phase A — Real-device validation config

**Goal:** test the native LiveKit room on a physical device with a development build.

- Replace the `REPLACE_WITH_EXPO_EAS_PROJECT_ID` placeholder in `mobile/app.json` with the real Expo project ID (`eas init`).
- Point `EXPO_PUBLIC_API_URL` at a reachable API (LAN IP or HTTPS tunnel); `mobile/src/api/client.ts` prefers this env var over the `localhost` fallback.
- Document the exact build/install/join checklist in `mobile/README.md`. Use an HTTPS tunnel so no cleartext-traffic exception is needed.
- Mobile needs an **EAS development build**, not Expo Go: native LiveKit modules are unavailable in Expo Go. Web clients work without a native module.
- **Status:** documented; EAS project ID pending from the project owner.

## Phase B — Role-scoped native permissions

**Goal:** learners stay subscribe-only and are not asked for camera/microphone access.

- The native client derives Android permissions from the server-issued role/grants: publishers request camera + microphone; subscribers request neither.
- Remote audio/video playback is enabled for both roles so subscribing still renders tracks.
- Web creates local tracks only for publishers; no change needed there.
- **Status:** implemented.

## Phase C — Participant roles and join/leave tracking

**Goal:** track hosts and learners with one row per participant per session, while preserving the existing 360-profile attendance metrics.

- `LiveAttendance` uses `LiveParticipantRole` (`HOST`, `COHOST`, `LEARNER`) and device-scoped identity `alif:<sessionId>:<userId>:<deviceId>`.
- Token issuance records the assigned instructor as `HOST`, school staff as `COHOST`, and students as `LEARNER`; renewals refresh `lastSeenAt`, and REST/leave webhooks stamp `leftAt` for every role.
- The host/instructor (including the platform owner when they are the assigned instructor) publishes; school staff and students subscribe only.
- `/live/sessions/:id/attendance/leave` keeps its path for client compatibility; `/live/sessions/:id/leave` remains an alias.
- **Status:** implemented.

## Phase D — RLS hardening for live reads

**Goal:** apply transaction-scoped Postgres RLS to live-session reads instead of relying only on application checks.

- Session reads (`getSession`, `listSessions`, token lookup, playback source) run through `withDb()` with a context derived from `AuthContext`.
- Owners run as platform actors; school members run with their school/user context; platform instructors run with a user-only context.
- An RLS policy permits a user to read sessions they teach, in addition to the tenant and `visibleSchoolIds` policies.
- Trusted writes (status changes, attendance, recording events, moderation) stay on `withSystem()` after authorization.
- **Status:** implemented.

## Phase E — Q&A, hands, moderation, analytics

**Goal:** add classroom interaction without a new SDK surface or secrets.

- New models: `LiveQuestion`, `LiveHandRaise`, `LiveModerationAction` (audit trail).
- REST endpoints under `/live/sessions/:id`; mobile uses DB-backed REST polling instead of LiveKit data channels (`canPublishData: false` is an explicit token grant).
- Moderation: instructors answer/hide/remove questions, clear hand-raises, and remove a participant. Removal sets `removedAt`, blocks token renewal and every REST interaction, and disconnects **all** matching devices from the room by identity prefix/attributes.
- Analytics: bounded session summary built from existing rows.
- **Status:** implemented.

## Phase F — Verification

- `npm run typecheck`, `npm run typecheck:e2e`, `npm test`, `npm run build` pass for the server; live tests use network mocks and are part of `npm test`.
- Live interaction tests cover roles, idempotent leave, RLS denial/shared/instructor reads, HTTP validation, Q&A moderation, hands, removal, and bounded summaries.
- Opt-in **real** E2E is separate: `npm run test:livekit:preflight` then `ALIF_LIVEKIT_E2E=1 npm run test:livekit` from `server/`. It uses no network mocks, is never run by `npm test`, and needs a public `LIVEKIT_URL` (`wss` in production), server-only API key/secret/webhook secret, a public HTTPS webhook at `/api/v1/live/recordings/webhook`, shared Redis, a separately deployed Egress worker, S3 bucket/region with an IAM role preferred (env keys local/dev only), and playback CDN templates. Details in `docs/LIVEKIT_TESTING.md`.
- Physical-device and real recording delivery remain pending external deployment and a real EAS build; neither can be proven from Node alone.
- **Status:** automated verification passed; real E2E/device validation pending external infrastructure.

## Decisions kept deliberately

- `roomName` stays `alif-<random>`: generated server-side, non-guessable, and never returned in ordinary session/list responses. Playback URLs are resolved on the server from `{roomName}` / `{recordingKey}` CDN templates.
- Token responses expose only `serverUrl`, `token`, `expiresAt`, `role`, `participantRole`, `canPublish`, `canSubscribe`, `credentialsConfigured`; TTL defaults to 600 seconds and clients refresh/reconnect before `expiresAt`.
- API paths stay `/api/v1/live/sessions/:id/token` and `/live/sessions/:id/attendance/leave`; changing them would break existing clients. No UI accepts manual tokens or IDs.
- Webhooks are signed on the raw body and verified with `sha256`/`Authorization`; recordings land in S3 via Egress and become `LIVE_RECORDING` lessons idempotently.
- The whiteboard is a **broadcast video source**, not a collaborative system: Excalidraw is embedded in the host studio, rendered into a 1080p canvas and published through the same room as `Track.Source.ScreenShare`. No Yjs, collaboration server, WebView, or separate recording is involved.
