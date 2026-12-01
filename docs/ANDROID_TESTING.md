# Android builds and device testing

`mobile/` uses Expo SDK 58 and React Native 0.88. Keep the npm lockfile and run Expo Prebuild to generate the native project. The generated project uses Gradle 9.4.1, SDK 37 (`platforms;android-37.0`), build-tools 37.0.0, target SDK 36, minimum SDK 24 and NDK 27.1.12297006. Use JDK 17 and Node 24. Set `ANDROID_HOME`, add `platform-tools` to `PATH`, and accept SDK licenses.

## Codemagic

Connect this repository and start these workflows manually. `codemagic.yaml` supplies the build commands and artifact paths.

| Workflow | Codemagic environment group | Signing reference | Artifact |
|---|---|---|---|
| Android Development | `alif_android_development` | Android debug signing | Dev Client APK; use with Metro |
| Android QA | None; public settings in `codemagic.yaml` | Expo's generated Android debug key | Standalone APK for internal testing |
| Android Preview | None; public settings in `codemagic.yaml` | `alif_android_preview` | Signed standalone APK |
| Android Production | `alif_android_production` | `alif_android_production` | Signed AAB |

- QA and Preview use `https://api.aliffuture.com/api/v1` and version code `1` from `codemagic.yaml`. The Coolify API deployment must be reachable from the Android device for login and other backend features.
- QA needs neither a variable group nor a keystore upload. It builds Android's release variant, so it opens without Expo's launcher or Metro. It installs as `com.alif.platform.qa`; use it only for internal testing. The QA APK is not a Google Play release.
- In Codemagic, start a new build on a branch containing the `android-qa` workflow, select **Android QA (standalone APK, no signing upload)**, and download `app-release.apk` from the build artifacts.
- Development and Production still use their environment groups for `EXPO_PUBLIC_API_URL`. Production requires HTTPS and the `/api/v1` suffix. Development accepts a LAN or emulator URL; Metro can supply a device-specific override.
- Increase Preview's version code in `codemagic.yaml` when needed for upgrades. Set `ANDROID_VERSION_CODE` in the Production group above the highest version code already uploaded to Play. `mobile/package.json` supplies the display version. The workflows do not require a Google Play service account.
- Upload the appropriate keystores for Preview and Production. Production uses the registered Play upload key. Development, Preview and Production use `com.alif.platform`: builds signed with different keys cannot replace each other. Use separate devices/profiles or uninstall first (uninstall clears app data). An AAB is not directly sideloadable; use `bundletool` with authorized test signing or a separately approved Play test track.
- For push tests, provide `EXPO_PROJECT_ID` and `GOOGLE_SERVICES_JSON` for the matching Firebase Android package and configure the FCM v1 service account in the linked Expo Push project. Expo Push is independent of EAS Build. LiveKit, Redis/Egress and recording delivery credentials belong on the backend.
- No iOS workflow exists in this repository's Codemagic configuration. No store publishing is configured.

Android installs the app under the label `الف المستقبل`. Development needs a Metro connection on first launch and reconnects to the last server on subsequent launches. Preview opens the app directly and runs without Metro.

## Emulator and physical device

From `mobile/`, `npm ci`, start the backend with a migrated QA database, and configure `.env`:

| Connection | `EXPO_PUBLIC_API_URL` |
|---|---|
| Android Studio emulator | `http://10.0.2.2:4000/api/v1` |
| USB device with `adb reverse tcp:4000 tcp:4000` | `http://localhost:4000/api/v1` |
| Physical device on Wi-Fi | `http://<development-machine-LAN-IP>:4000/api/v1`; bind the API to a reachable interface |
| Web | `http://localhost:4000/api/v1`; start with `npx expo start --web --port 19006` |

Run `npm run android` to generate, build and install locally, or `adb install -r <development.apk>` then `npx expo start --dev-client`. For USB Metro, use `adb reverse tcp:8081 tcp:8081` and start Metro with `--localhost`. For the release check, install Preview from Codemagic and stop Metro before opening the app. Set `GOOGLE_SERVICES_FILE=./google-services.json` locally before prebuild when testing push. Use `alif://schedule`, `alif://live`, `alif://course/<courseId>` or `alif://course/<courseId>/lesson/<lessonId>` for app links. Check cold links before login, warm links and unauthorized content.

On Windows, the Ninja binary bundled with CMake 3.22.1 may fail to create long React Native codegen paths. The local build passed with Windows long paths enabled and Ninja 1.13.2 in the isolated Android SDK's `cmake/3.22.1/bin` directory. The debug APK is written to `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## Smoke test and evidence

See the [compatibility report](ANDROID_COMPATIBILITY.md) for verification results and outstanding device checks.

On a dedicated fixture account with an enrolled course on the first course page and an available lesson, run from `mobile/`:

```bash
maestro test -e STUDENT_CODE="$QA_STUDENT_CODE" -e COURSE_ID="$QA_COURSE_ID" \
  -e LESSON_ID="$QA_LESSON_ID" -e LESSON_TITLE="$QA_LESSON_TITLE" \
  --test-output-dir maestro-results/phone-default .maestro/student-smoke.yaml
```

The flow clears app state. Grant/deny notifications in separate manual runs; if a runtime permission covers the course list during automation, dismiss it on the QA device or use a permission preset. For Dev Client automation, connect to Metro once before running and remove `clearState` in a local copy so the launcher retains the server connection. Prefer Preview for the repeatable clean-install run. Keep fixture codes out of logs and screenshots.

Run the flow on a phone emulator, physical phone, 7-inch tablet and 10-inch tablet, in both tablet orientations. Repeat at default and increased font size; save PNGs with the device, orientation, font scale and build type in the output directory name. On each build type verify Android back, RTL/mixed-direction labels, target sizes, status/system navigation bars, keyboard and TalkBack. Turn the network off during both a page refresh and a live session, then restore it and confirm recovery without a duplicate room join. On a physical device verify Android 13+ notification permission, fresh push token registration, foreground delivery and tap routing. In Preview, verify token refresh using an expiring QA session, lesson and recording playback, document picker, file upload/download/open, and LiveKit roles, camera/mic, speaker/earpiece/Bluetooth, questions, hand raises, moderation, overlays, activity drafts and background/foreground transitions. Use [LiveKit integration testing](LIVEKIT_TESTING.md) for the backend path.
