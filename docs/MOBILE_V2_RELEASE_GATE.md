# Mobile V2 release gate

## Automated checks
- Install shared activities with npm ci, build them, then npm ci in mobile.
- Run npm run typecheck and npx expo export --platform web.
- A successful web export does not certify Android or iOS.

## Manual acceptance (all pending until evidence is attached)
- Student and non-student login, route authorization, deep links and logout.
- Courses, course details, lesson, quiz, assignment, schedule, notifications and profile.
- Progress 0/50/100, missing records, refresh errors, offline; do not treat position as completion.
- All ten activity kinds in supported practice, quiz and live modes; verify matching uniqueness, ordering undo, pending versus graded results.
- Live join/leave, mic/camera, recording playback, interaction submissions and reconnect.
- RTL on Android/iOS/web, 320–430 logical width, safe areas, 1x/2x accessibility font, screen reader and reduced motion.
- Attach current screenshots and recordings to the release PR; use dev lab only for fixtures.

## Known contract limitations
Crossword clue coordinates are not exposed in public config; word search submits target IDs rather than selected grid coordinates. Grid presentation is improved, but genuine cell entry/path validation requires a separately designed and tested server/public-contract change. Persistent achievement badges and historical progress also require real data; do not synthesize them.

Release is not accepted until the automated checks and native manual checks pass. 
