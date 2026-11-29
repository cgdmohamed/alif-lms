# Alif LMS Mobile V2 acceptance

Scope is the Expo mobile application and its Expo Web target. Server and admin-web changes support the same learner activity and progress contracts. The starting point was PR #25 at `b204bcb`. Its merge commit `4814a91` has the same Git tree. The acceptance criteria come from the supplied Design System V2 and Mobile V2 Gap Audit.

## Implementation and evidence

| Requirement | Implementation | Evidence and limits |
| --- | --- | --- |
| F01 · Palette and contrast | Existing indigo, lavender, white, and semantic tokens remain in `mobile/src/theme.ts`. Interactive states use labels, borders or marks alongside color. | Source checked. Full WCAG contrast audit across every state remains open. |
| F02 · Tajarib | `mobile/src/theme/fonts.ts`, five checked-in font faces, and `mobile/src/components/ui/Typography.tsx`. Typography selects the real weight and suppresses synthetic styling for that face. | Expo Web bundles the fonts. Native glyph rendering and redistribution rights require independent confirmation. |
| F03 · Radial background | `mobile/src/components/AmbientBackground.tsx` provides the upper-right radial treatment over white. | Existing implementation retained and source checked. |
| F04 · Visual surfaces | Courses and Profile use learning surfaces, earned badges have a dedicated presentation, and `LiveRoomScreen.tsx` retains the dark video stage. | Source checked. Real live video composition is unverified. |
| F05 · Responsive Bento | `ProfileScreen.tsx` stacks activity and achievements on narrow or enlarged-text layouts and places a wider history panel next to achievements and KPIs at tablet width. | Layout adapts to width and font scale. Native orientation and large-text screenshots remain open. |
| F06 · Floating navigation | `mobile/src/components/TabBar.tsx` retains role-dependent destinations and increases pill and tab sizes with font scaling. `mobile/App.tsx` reserves the corresponding content clearance. | Source and typecheck. Device safe area, VoiceOver and TalkBack remain open. |
| F07 · Contextual and collapsing headers | `mobile/App.tsx` uses contextual titles, white backing on scroll, expanded headings where applicable and compact headings with reduced motion. | Source and typecheck. Native collapse and large-text timing remain open. |
| F08 · Focused learning chrome | `LessonScreen.tsx` shows ordinal position, server-backed completion, previous/next on ordinary content and separate quiz answering feedback. Route replacement preserves the logical back target. | API tests cover completion and access. Live join with real media remains open. |
| F09–F10 · Icons | `Icon.tsx`, `icons.ts` and `ActivityPlayer.tsx` provide accessible semantic control labels and distinguish all ten activity kinds by icon shape. | Source and typecheck. |
| F11 · Geometric artwork | `GeometricShapes.tsx`, `LearningArtwork.tsx`, existing login and empty-state uses. Confirmed awards use the six approved shapes, with decorative artwork hidden from accessibility. | Source checked. Celebration runs from newly returned server awards. |
| F12 · Progress graphics | `ui/Progress.tsx` retains measured SVG arcs and tracks, `CourseDetailScreen.tsx` shows actual completion, and `ui/CompletionHistory.tsx` provides chronological daily counts. | Server profile assertions and local source review. |
| F13–F14 · Motion | `ui/motion.ts`, `App.tsx`, `TabBar.tsx`, `BottomSheet.tsx`, `ConfirmDialog.tsx` and existing progress/press-feedback components. Web observes the media query and native listens to accessibility events. Immersive live stage bypasses screen entry animation. | Typecheck and Expo Web export. Hardware performance and OS toggles remain open. |
| F15 · Persistent achievements | `server/prisma/schema.prisma`, achievement migration, `library.service.ts`, `profiles.service.ts`, and `ui/Achievements.tsx`. The API returns newly earned milestones on write and recorded milestones in the profile. | Profiles integration verifies concurrent completion, uniqueness, access and visibility. |
| F16 · Contextual sheets | `ui/BottomSheet.tsx` reused by notification actions and live participant, activity, recording and info panels. Back/close, keyboard accommodation, insets and modal semantics. Live activity draft stays scoped to its launch when the sheet closes. | Source and typecheck. LiveKit media, native gestures and focus restoration remain open. |
| F17 · Interaction-first forms | `activities/ActivityControls.tsx`, `ActivityPlayer.tsx`, `LessonScreen.tsx`, `AccessCodeInput.tsx` and `ui/SelectableOption.tsx`. See form contracts below. | Existing activity contracts and backend tests, with explicit interactive puzzle coverage below. |
| F18 · Design Lab | `DesignLab.tsx` is reachable through a development-only guard in `App.tsx`. | Source guard and production Expo Web export. |
| F19 · States, RTL and accessibility | Existing skeletons, banners, confirmations and empty states remain at route entry points. Charts and puzzles have deliberate time/coordinate directions, mixed access codes use LTR, and repeated headings/actions were reduced where applicable. | Device-level accessibility, network-loss and full role/device screenshots remain open. |
| F20 · Reuse | Existing React Native Animated, React Native SVG, Lucide, access services, course schema and Grade engine. | Repository dependency and lock files are unchanged. |
| Crossword | `ActivityGrid.tsx`, `shared/activities/src/grid.ts`, `activity-public.ts`, `lesson-public.ts`, `library.service.ts` and `live-activity.service.ts`. Editable board shares intersecting letters and accepts multi-letter paste. Public clues get start, direction and length, with grid letters masked. | Grading and public projection tests. Existing saved crossword definitions and existing entry payloads are accepted. |
| Word search | Select two endpoints, review or remove a path, submit only coordinates. `activity.schemas.ts` bounds coordinates. `activity-engine.ts` verifies alignment, bounds, blocked cells, path count, duplicate/reversed paths, expected placement and spelling. Expo uses the same player for ordinary activities, quiz questions and live launches. `ActivityPreview.tsx` uses paths in the authoring preview. | Activity tests cover matching, reversed, wrong, duplicate, excess and out-of-bounds paths. Previously stored definitions, results and live launch snapshots require no rewrite. |
| Learning journey | `library.routes.ts`, `library.service.ts`, `submission.service.ts`, `CourseDetailScreen.tsx` and `LessonScreen.tsx`. A student can register completion of readable/watchable content. Ended live lessons require observed learner attendance. Quiz and activity submissions retain their existing completion semantics. Successful new assignment hand-ins record completion. Resume follows actual curriculum order. | Profiles, authorization, lesson, assignment, activity and live suites. Real media and native device verification remain open. |
| Historical analytics | `profiles.service.ts` produces UTC daily counts of persisted completions across the current student's school. `CompletionHistory.tsx` shows 14-, 30- and 90-day calendar windows, including zero-count dates, with selectable bars and textual values. | Integration checks real daily counts from writes. Counts describe recorded completion events. |
| Private answer boundary | Public crossword projection constructs geometry without letters. Quiz and lesson responses drop `answerSpec`. Word-search placements, grading specifications and live frozen answer data stay server-side. | Existing activity, library and live suites plus the new projection regression. |

## Screen inventory

| Screen | Audited behavior |
| --- | --- |
| Login | Access-code groups in natural keyboard order, real login, lowercase and full-code paste, failure/retry and busy state. |
| Courses | Student-scoped progress and actual course list, aggregate/missing/error distinctions, pagination and staff behavior. |
| Course Detail | Course access, true progress, completed markers, resume, recordings and meeting entry actions. |
| Lesson | Focused navigation, textual/video/recording content and attachments, explicit completion, quiz and assignment flows. |
| Quizzes | No duplicate shell heading. Real latest attempt status and grade when available. |
| Assignments | Deadline, submission and returned/graded states, existing fallback navigation, file and text hand-in. |
| Live | Live/scheduled/past state and pagination. Real media end-to-end verification remains open. |
| Live Room | Existing RTC stage and controls, shared sheets, server-scoped live activity launch and draft. Real mic/camera, reconnect, whiteboard and playback remain open. |
| Schedule | Existing week navigation, date strip, today/selected states and status-based join behavior. |
| Notifications | Existing mark-read, deep link, delete and undo, with contextual sheet actions. |
| Profile | Existing identity/role and account actions, actual learning summary, earned milestones and selected-day history. |

## Form and API contracts

| Existing workflow | Value and save behavior |
| --- | --- |
| Student access code | Two four-character groups assembled into the existing code. Server validates the canonical value. |
| Single/multiple choice, true/false, poll | Existing indexes and booleans, with selectable controls. Server validates index bounds and duplicates. |
| Crossword | Existing clue ID → text entry payload, derived from shared visible board cells. The public projection adds only geometry. |
| Word search | Up to 50 distinct coordinate paths, captured as `{ start: { row, col }, end: { row, col } }`. Server rejects ID-only submissions. Older installed clients must update to submit this activity type. |
| Matching and ordering | Existing pair and ordered-ID shapes, with selectable matching and keyboard-accessible explicit ordering/removal. |
| Fill blanks and open answer | Existing ID → text and text values, using persistent visible labels. |
| Assignment | Text, file or either, according to existing lesson configuration. Preserves multipart save and server validation. A text-only replacement clears the old attachment reference and states the consequence in the confirmation. |
| Ordinary completion | `POST /api/v1/library/lessons/:id/complete` records an authorized student completion and returns any newly earned awards. Repeating it does not add a second record. |
| Course, quiz and profile reads | Additive fields `learningProgress`, `latestResult`, `achievements` and `completionHistoryAsOf`, respectively. |

The achievement criteria are the first recorded completion, the tenth distinct completion, and finishing every current item in a course. A student's school scopes all three. Award timestamps are durable and the migration backfills from persisted per-lesson evidence. Legacy aggregate percentages alone cannot establish which items or dates earned them.

## Executed checks

- Shared activities package build. Server, mobile and admin-web TypeScript checks. Admin-web production build. Expo Web production export.
- Prisma schema validation and deployment of all 42 migrations to a fresh PostgreSQL instance. The backend used the restricted application role. An upgrade from the prior schema verified that existing per-lesson rows backfill awards at their original dates.
- Full backend run passed **383 tests in 45 files**, including activity grading, profile completion races and tenant checks, quiz and assignment contracts, LiveKit-facing endpoints and recording tests.
- After fixing attachment metadata on text-only replacement, the focused profile and assignment-submission suite passed **14 tests**, including the new regression.
- Original PR head `b204bcb` passed GitHub Actions run [46291474841](https://github.com/cgdmohamed/alif-lms/actions/runs/46291474841). The latest published Codex review on the starting PR reported no findings on `4f89c34`, and GitHub returned no inline review threads. The follow-up implementation at `f6ce48b` passed [GitHub Actions run 46294147584](https://github.com/cgdmohamed/alif-lms/actions/runs/46294147584) and its [Codex review](https://github.com/cgdmohamed/alif-lms/pull/26#issuecomment-7260334504) reported zero findings.

- Authenticated Chromium smoke against the production Expo Web export and a real local API/PostgreSQL fixture. Verified lower-case full access-code entry including an `ALF` body prefix, course resume and back stack, saved completion, crossword letter paste and intersection updates, keyboard word-search endpoint selection, server grading for both puzzles, persisted awards, history range and bar controls, notification sheet and mark-read, schedule and live list entry, assignment entry, and latest quiz results.
- Browser layout checks at 320, 360, 390, 430, 768 and 1024 pixels. The active history day remained in the visible scroll area after resizing and the document did not overflow horizontally. Chromium ran with reduced motion. No uncaught page errors were observed in the smoke.

## Web captures

All captures come from the isolated browser fixture.

- [Login](../screenshots/mobile-v2-review/login.jpg)
- [Crossword with intersecting letters](../screenshots/mobile-v2-review/crossword.jpg)
- [Word search with a selected path](../screenshots/mobile-v2-review/word-search.jpg)
- [History on phone](../screenshots/mobile-v2-review/profile.jpg)
- [History and achievements on tablet width](../screenshots/mobile-v2-review/profile-tablet.jpg)
- [Notification action sheet](../screenshots/mobile-v2-review/notification-sheet.jpg)

Release acceptance still requires an iOS/Android device pass, screen-reader and OS font-scale checks, and a real LiveKit room with recording/playback. No device performance measurements were made.
