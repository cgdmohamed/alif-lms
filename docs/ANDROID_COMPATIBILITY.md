# Android and tablet compatibility report

The source-only Mobile V2 baseline was pushed as `f371407` before the Android and tablet changes.

> **Update (December 2026):** `expo-dev-client` was removed after this report was written. The app now has two variants only — Development (plain debug build, Metro) and Production (release, standalone) — both installed as `com.alif.platform`. Rows below that describe the current workflow set and build terminology were updated; the PASS/FAIL evidence cells remain the historical record of what was actually tested.

## Screen review

The web checks used the local backend and a seeded student at `http://localhost:19006`. Local captures are in `screenshots/android-responsive-web/`: 393×852 phone, 600×960 and 800×1280 portrait tablet, and 1280×800 landscape tablet. **PASS** in the web column means that the route rendered and its document width matched the viewport at all four sizes. It does not qualify the Android layout.

The native smoke used the Development APK on an Android 16 AOSP emulator with Metro and the local fixture backend. The same emulator was resized to 600dp and 800dp tablet widths at font scales 1.0 and 1.4. Local native captures are in `screenshots/android-native-development/`.

| Surface | Tablet implementation | Web | Native Android |
|---|---|---|---|
| Login | Centered form in portrait; brand and form side by side at expanded widths | PASS | PASS for phone emulator login |
| Home / course catalog | Two-column course grid at suitable widths, dashboard alongside upcoming meetings in expanded layouts | PASS | PASS for phone and simulated tablet portrait rendering |
| Course detail | Curriculum and session/recording panes on wide screens; stacked at larger fonts | PASS | PASS for phone open and hardware Back; tablet detail NOT TESTED |
| Lesson / media | Focused reading column; rich HTML measured against the actual content pane | PASS for lesson rendering | NOT TESTED for media playback, file handling and forms |
| Live sessions | Centered live list; video containment and optional docked questions without replacing the room component | NOT TESTED | NOT TESTED |
| Assignments | Readable list measure, existing status and actions | PASS for list | NOT TESTED for submission and feedback |
| Quizzes | Readable list measure, existing filters and navigation | PASS for list | NOT TESTED for attempts, review and results |
| Schedule | Calendar next to selected-day agenda on expanded screens; 48dp date cells with local scrolling if needed | PASS | PASS for phone and both simulated tablet orientations |
| Notifications | Readable inbox width and reachable header actions | PASS for inbox rendering | NOT TESTED for runtime permissions, registration and taps |
| Profile | Expanded learning overview columns; stacked at larger font sizes | PASS | NOT TESTED |
| Navigation / dialogs / sheets | Safe-area-aware shell, wide tab pill, scrollable dialogs and landscape sheet allowance | PASS for navigation; NOT TESTED for dialog/sheet variants | NOT TESTED |
| Loading / empty / error | Inherits screen-specific width; uses shared status UI | PASS for empty screens and offline error/retry | NOT TESTED |

## Implementation and verification

| Acceptance criterion | Status | Evidence or remaining requirement |
|---|---|---|
| Source-only push to `main` | PASS | `f371407`; excluded `TODO.md` and prior screenshots. |
| Development debug APK and signed Production APK/AAB workflows | PASS for configuration | YAML parses with both workflows (`android-development`, `android-production`). The repo has no Codemagic iOS workflow. No publish step. |
| Environment URLs, signing, versions, artifacts | PASS for configuration | HTTPS and version-code validation for production builds; separate Codemagic groups and keystore references. Hosted runs need real group values and keys. |
| Expo CNG, npm lockfile, no generated Android/iOS sources tracked | PASS | Clean `npm ci` and Expo Prebuild passed; native outputs are ignored. |
| Expo / RN / JDK / Gradle / SDK / native dependencies | PASS for local Development compilation | Expo Doctor 20/20; Node 24/JDK 17; Gradle 9.4.1, compile SDK 37, target SDK 36, minimum SDK 24, NDK 27.1.12297006. Android JS export and Development (debug) APK passed. Windows required Ninja 1.13.2 for long paths. |
| Local Development (debug) APK | PASS for build, signature and emulator installation | `mobile/android/app/build/outputs/apk/debug/app-debug.apk`; Android APK signature v2 verified, `arm64-v8a` and `x86_64`. `adb install` succeeded on API 36. The rebuilt APK label is `الف المستقبل`. |
| Icons, adaptive icon, splash, permissions, deep link configuration | PASS for configuration | Prebuild generated resources and the `alif` URI registration; JavaScript route checks and the AAPT2 orientation-resource link passed. Native presentation and intent delivery require device checks. |
| Tablet breakpoints, portrait-first layouts, landscape and Android 16 policy | PASS for sampled tablet rotation and resizing; compact phone rotation lock NOT TESTED conclusively | Compact `<600`, medium `600–839`, expanded `≥840`. Both simulated tablet widths rotated on Android 16. The separate phone rotation check did not reach its assertion. |
| RTL, long/mixed text, increased fonts, keyboard, edge-to-edge, 48dp targets, TalkBack | PASS for sampled emulator layouts and login keyboard; remaining checks NOT TESTED | Home and schedule were captured at default and increased font settings; TalkBack, exhaustive touch-target measurements, and mixed-text stress cases remain. |
| Android hardware back, deep links, auth persistence/refresh, file handling | PASS for login, course Back, warm `alif://schedule` and saved session across emulator app restarts; remaining checks NOT TESTED | Maestro also exercises a lesson deep link when run. |
| Notification permission, registration and routing | BLOCKED for end-to-end Expo Push | Matching Firebase Android config, Expo project, FCM credentials and a capable device required. |
| LiveKit rotation, camera, microphone, audio routing, questions, activities, overlays and participant management | NOT TESTED on Android | Backend settings preflight passed; it does not establish room, device, or recording functionality. |
| Recordings, downloads, background/foreground and reconnection | NOT TESTED on Android | Browser offline error and explicit retry passed; LiveKit and media recovery still need device checks. |
| Maestro and visual regression | PASS for flow source and screenshots; Maestro execution NOT TESTED | Maestro YAML parses. The emulator smoke was run with ADB; screenshots were captured on web and the native Development build. |
| Mobile and server typechecks | PASS | `npm run typecheck` in `mobile/` and `server/`. |
| Server automated tests | FAIL for full suite; PASS for focused library suite | Full suite on a fresh migrated database returned 256 passed, 59 failed, 69 skipped. The focused library suite passed 13/13 after correcting review lookup for legacy quiz attempts. |

## Native matrix

| Target | Development (debug, Metro) | Production (release, standalone) |
|---|---|---|
| Phone emulator | PASS for install, Metro, login, course, Back and schedule | BLOCKED — signed artifact unavailable |
| Physical Android phone | BLOCKED — no attached device | BLOCKED — device and signed artifact unavailable |
| 7-inch tablet, portrait and landscape | PASS for sampled layouts at 600dp on the emulator | BLOCKED — signed artifact unavailable |
| 10-inch tablet, portrait and landscape | PASS for sampled layouts at 800dp on the emulator | BLOCKED — signed artifact unavailable |
| Default/increased font scales and TalkBack | PASS for sampled layouts at 1.0 and 1.4; TalkBack NOT TESTED | BLOCKED — signed artifact unavailable |
| Online/offline/recovery | NOT TESTED | BLOCKED — signed artifact unavailable |

Use [Android testing and build setup](ANDROID_TESTING.md) for the commands and release checklist.
