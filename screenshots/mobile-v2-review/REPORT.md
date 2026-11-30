# Mobile V2 UI refinement — implementation report

## Scope
- Frontend-only refinement of the Alif student app at `http://localhost:19006`.
- No new API endpoints, DB/schema changes, contract changes, backend logic changes, or dependencies.
- Existing queries, mutations, hooks, types, routes, permissions, and app state were reused.

## Reused and consolidated components
- Replaced the animated large-title shell with one compact `ScreenHeader`, wired from `App.tsx`.
- `NotificationHeader` is now a thin wrapper over `ScreenHeader`; notification modules live under `src/components/notification/`.
- Consolidated learning surfaces around shared `WelcomeCard`, course/assignment local modules, `SectionHeading`, and duration/metadata helpers.
- Consolidated schedule/live surfaces around shared models and cards in `src/components/schedule/`; old import paths remain as one-line compatibility re-exports.
- Centralized status vocabulary in `src/theme/status.ts` and the student-role check in `src/auth/roles.ts`.
- Shared `layout` tokens in `src/theme.ts`; floating tab bar and App bottom clearance derive from real tab-bar geometry plus safe-area insets.
- Shared UI exports and tokenized `TabBar` replace repeated local chrome and badge/list variants.

## Removed duplication
- Removed the animated title shell and its duplicated header/layout behavior.
- Collapsed repeated course/card/list/empty/error/status patterns into shared modules instead of per-screen copies.
- Removed duplicated notification card/header/action code; a single card handles type styling, unread state, relative time, and contextual actions.
- Removed live-notification token preflight: `App.tsx` now routes live targets to the live tab only, so RTC token issuance is never triggered from a notification tap (it stamps attendance).

## Responsive and RTL behavior
- Verified at 320, 360, 375, 393, and 430 CSS px in the mobile browser emulator.
- No horizontal overflow (`scrollWidth === clientWidth`) on any main screen at any tested width.
- Compact calendar day cells stay visually small at 320/360 but use `hitSlop` for ~48dp accessible targets; other small links were raised to `minTouch`.
- Safe-area insets, `KeyboardAvoidingView`, and real tab-bar geometry keep content clear of notches, cutouts, and the floating bar.
- RTL rows, Arabic truncation, long mixed text, and increased font sizes were exercised; no clipping or overflow observed.
- Join affordances are gated by status plus a local 15-minute near-future window; recording links require a real linked lesson/URL.

## Verification
- `npm run typecheck` passes in `D:\Alif\mobile`.
- Browser checks on `http://localhost:19006`: notification filters/unread/read/delete/undo/mark-all/deep-link fallback, profile code reveal/hide, quiz/assignment filters, calendar Today behavior, join gating, RTL rows, and tab navigation.
- Fresh console capture after re-login: no entries. Network capture on a live notification action: only the normal `GET /live/sessions?page=1&pageSize=10`; no `/token` request.
- Before/after screenshots: `before/` has 43 PNGs, `after/` has 44 PNGs. Main screens are captured at all five widths; details at 320 and 393; `live-expanded-393.png` is after-only.

## Limitations
- No active/joinable live session existed in demo data, so `LiveRoom` was not screenshot-captured; join gating was verified on the live tab instead.
- Video playback in the lesson screenshot fails with a dev-only media error from the demo asset; unrelated to layout.
- Server `npm test` still fails on the pre-existing stale `localhost:5432/alif_platform_test` database; unrelated to this frontend work.
- No lint/test script exists in the mobile package; `typecheck` plus browser verification were the available checks.
