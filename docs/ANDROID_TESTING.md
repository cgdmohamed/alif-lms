# Android builds and device testing

`mobile/` uses Expo SDK 58 and React Native 0.88. Keep the npm lockfile and run Expo Prebuild to generate the native project. The generated project uses Gradle 9.4.1, SDK 37 (`platforms;android-37.0`), build-tools 37.0.0, target SDK 36, minimum SDK 24 and NDK 27.1.12297006. Use JDK 17 and Node 24. Set `ANDROID_HOME`, add `platform-tools` to `PATH`, and accept SDK licenses.

## Codemagic

Connect this repository and start these workflows manually. `codemagic.yaml` supplies the build commands and artifact paths. Only two variants exist: Development (debug, Metro) and Production (release, standalone).

| Workflow | Codemagic environment group | Signing reference | Artifact |
|---|---|---|---|
| Android Development | `alif_android_development` | Android debug signing | Debug APK; use with Metro |
| Android Production | `alif_android_production` | `alif_android_production` | Signed APK and AAB |

- Both workflows use `com.alif.platform`. Builds signed with different keys cannot replace each other; uninstall first (uninstall clears app data). An AAB is not directly sideloadable; install the APK artifact or use a Play test track.
- Development and Production get `EXPO_PUBLIC_API_URL` from their environment groups. Production requires HTTPS and the `/api/v1` suffix. Development accepts a LAN or emulator URL; Metro can supply a device-specific override.
- Production requires `ANDROID_VERSION_CODE` in its group, set above the highest version code already uploaded to Play. `mobile/package.json` supplies the display version. The workflows do not require a Google Play service account.
- Upload the production keystore once; the Production workflow signs both the APK and the AAB with it. For quick internal testing without Codemagic, build a release APK locally (see below).
- For push tests, provide `EXPO_PROJECT_ID` and `GOOGLE_SERVICES_JSON` for the matching Firebase Android package and configure the FCM v1 service account in the linked Expo Push project. Expo Push is independent of EAS Build. LiveKit, Redis/Egress and recording delivery credentials belong on the backend.
- No iOS workflow exists in this repository's Codemagic configuration. No store publishing is configured.

Android installs the app under the label `الف المستقبل`. The Development build is a plain debug build: it loads JavaScript from Metro and needs the dev server on first launch. The Production build embeds the JavaScript bundle and opens directly without Metro.

## Emulator and physical device

From `mobile/`, `npm ci`, start the backend with a migrated QA database, and configure `.env`:

| Connection | `EXPO_PUBLIC_API_URL` |
|---|---|
| Android Studio emulator | `http://10.0.2.2:4000/api/v1` |
| USB device with `adb reverse tcp:4000 tcp:4000` | `http://localhost:4000/api/v1` |
| Physical device on Wi-Fi | `http://<development-machine-LAN-IP>:4000/api/v1`; bind the API to a reachable interface |
| Web | `http://localhost:4000/api/v1`; start with `npx expo start --web --port 19006` |

Run `npm run android` (`npx expo run:android`) to prebuild, build, install and launch on the connected device with Metro attached. For later sessions the app is already installed: run `npx expo start` and open the app; Expo CLI sets up `adb reverse tcp:8081 tcp:8081` for USB devices automatically (run it manually if needed). On Wi-Fi, open the React Native dev menu (shake the device, or `adb shell input keyevent 82`) and set *Settings → Debug server host & port* to `<LAN-IP>:8081`. Press `j` in the Metro terminal for React Native DevTools. Set `GOOGLE_SERVICES_FILE=./google-services.json` locally before prebuild when testing push. Use `alif://schedule`, `alif://live`, `alif://course/<courseId>` or `alif://course/<courseId>/lesson/<lessonId>` for app links. Check cold links before login, warm links and unauthorized content.

For the release check without Metro, build a release APK locally with `EXPO_PUBLIC_API_URL` set (`npx expo run:android --variant release`, signed with the generated debug key) or install the signed APK from the Codemagic Production workflow, then stop Metro before opening the app.

On Windows, the Ninja binary bundled with CMake 3.22.1 may fail to create long React Native codegen paths. The local build passed with Windows long paths enabled and Ninja 1.13.2 in the isolated Android SDK's `cmake/3.22.1/bin` directory. The debug APK is written to `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

## Smoke test and evidence

See the [compatibility report](ANDROID_COMPATIBILITY.md) for verification results and outstanding device checks.

On a dedicated fixture account with an enrolled course on the first course page and an available lesson, run from `mobile/`:

```bash
maestro test -e STUDENT_CODE="$QA_STUDENT_CODE" -e COURSE_ID="$QA_COURSE_ID" \
  -e LESSON_ID="$QA_LESSON_ID" -e LESSON_TITLE="$QA_LESSON_TITLE" \
  --test-output-dir maestro-results/phone-default .maestro/student-smoke.yaml
```

The flow clears app state. Grant/deny notifications in separate manual runs; if a runtime permission covers the course list during automation, dismiss it on the QA device or use a permission preset. For Development-build automation, connect the app to Metro once before running (USB: `adb reverse tcp:8081 tcp:8081`); otherwise use a release build for the repeatable clean-install run. Keep fixture codes out of logs and screenshots.

Run the flow on a phone emulator, physical phone, 7-inch tablet and 10-inch tablet, in both tablet orientations. Repeat at default and increased font size; save PNGs with the device, orientation, font scale and build type in the output directory name. On each build type verify Android back, RTL/mixed-direction labels, target sizes, status/system navigation bars, keyboard and TalkBack. Turn the network off during both a page refresh and a live session, then restore it and confirm recovery without a duplicate room join. On a physical device verify Android 13+ notification permission, fresh push token registration, foreground delivery and tap routing. On a release build, verify token refresh using an expiring QA session, lesson and recording playback, document picker, file upload/download/open, and LiveKit roles, camera/mic, speaker/earpiece/Bluetooth, questions, hand raises, moderation, overlays, activity drafts and background/foreground transitions. Use [LiveKit integration testing](LIVEKIT_TESTING.md) for the backend path.
