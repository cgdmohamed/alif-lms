# UI/UX Refinement Report

**Scope:** `admin-web` (Arabic RTL React admin panel) and `mobile` (Expo/React Native student app)  
**Method:** `ui-ux-pro-max` design-intelligence searches + read-only code audit of the current working tree  
**Baseline commit:** `0273953`  
**Status:** Audit report; P0–P2 findings were applied across both frontends in the `Unreleased` work following this baseline.

---

## 1. Executive summary

The product already has a coherent foundation: Arabic RTL is deliberate, design tokens exist on both frontends, shared UI primitives are used, and role-aware navigation is consistent. The main problems are not cosmetic; they are **trust, accessibility, and consistency** problems:

- Users can be shown `0` when a dashboard request actually failed.
- Several lists silently cap at 100 items or filter only the current page.
- Destructive and live-state actions often fire immediately or use inconsistent confirmation styles.
- The mobile app has almost no accessibility labels and several sub-44dp touch targets.
- Developers' configuration details are exposed to end users in both apps.
- The same status (for example `LIVE`) can have different colors and labels across screens.

The highest-value next step is a **trust and accessibility pass**, followed by a **unified semantic design-system pass**. A full visual rebrand is not recommended; keep the existing green identity and make the tokens semantic and consistent.

---

## 2. Skill-derived design direction

The installed `ui-ux-pro-max` skill was queried for product, style, typography, color, chart, UX, and stack guidance. The relevant recommendations, adapted to this product:

| Area | Guidance | Adaptation for Alif |
|---|---|---|
| Product style | Analytics/admin products favor data-dense, minimal, grid-based layouts with clear hierarchy. | Keep the current dashboard/card/table model; reduce ambiguity rather than adding visual density. |
| Style | Minimalism & Swiss Style: white space, high contrast, sans-serif, 200–250ms hover transitions, WCAG-oriented. | Use as the default language for refinement; avoid decorative animation except loading indicators. |
| Color | SaaS dashboards commonly use a trust color plus a single CTA accent, with neutral surfaces and borders. | Keep brand green `#0f5132` as primary; add one accent for CTAs and a strict semantic status palette. Do not copy a generic blue theme. |
| Typography | Prefer one cohesive family pair; monospace for codes/data, humanist sans for labels. | Use one Arabic-capable family on web and mobile, with an intentional LTR mono style for `ALF-XXXX-XXXX` codes and numbers. |
| Charts | Trend → line/area; category comparison → sorted bar with value labels; always add accessible text. | Current StatCards are appropriate for top-level counts. Add charts only where trends genuinely help (attendance, billing over time). |
| UX basics | Empty states need a next action; loading needs feedback for waits over ~300ms; errors must be announced; do not rely on color alone. | These are the acceptance criteria for the first refinement sprint. |
| React/Tailwind | Mobile-first responsive utilities, logical spacing, stable hover/focus states. | Continue RTL-first work and replace physical classes/properties where they break alignment. |
| React Native | `Pressable`, `hitSlop`, typed navigation, `SafeAreaView`. | Adopt these directly in the mobile app. |

---

## 3. Prioritized refinement backlog

Severity key: **P0** = fix next; **P1** = fix this quarter; **P2** = polish/strategic.

### P0 — Trust, safety, and core accessibility

#### P0-1. Failed dashboard counts are displayed as legitimate zeros
- **Evidence:** `admin-web/src/pages/OverviewPage.tsx:31-58`, rendered at `:81-97`.
- **Observed:** `Promise.allSettled` maps every rejected request to `0`, then tiles such as «الدورات», «الفواتير», and «لقاءات مباشرة الآن» show that value.
- **Why it matters:** A network/API failure is indistinguishable from “no data,” which can mislead operational decisions.
- **Refinement:** Track per-tile status. Show `—` plus «تعذر التحميل» and a retry affordance for failures; reserve `0` for successful empty results.

#### P0-2. Calendar and session lists silently hide everything after 100 sessions
- **Evidence:** `admin-web/src/pages/LivePage.tsx:135-137`, `:181-184`, `:366-380`, `:621-653`.
- **Observed:** Calendar data is fetched with `pageSize=100`; calendar, day, upcoming, and past views derive only from that first page, with no cap indicator.
- **Why it matters:** «لا توجد لقاءات قادمة» can be factually wrong; users assume missing sessions do not exist.
- **Refinement:** Show «عرض أول 100 لقاء» when `total > items.length`, then add month-based fetching or pagination to calendar mode.

#### P0-3. Catalog category filter only filters the current page
- **Evidence:** `admin-web/src/pages/LibraryPage.tsx:229-239`, pagination UI at `:776-783`.
- **Observed:** `visibleCourses` filters `courseResult.items`; `total` and `totalPages` are recomputed from that page-local subset.
- **Why it matters:** Matching courses on later pages are omitted and the totals look authoritative but are wrong.
- **Refinement:** Send the category filter to the server. If that is not available immediately, label it explicitly as «تصفية الصفحة الحالية» and stop presenting global totals while it is active.

#### P0-4. Destructive and live-state actions lack a consistent guard
- **Evidence:** `admin-web/src/components/AssignmentsPanel.tsx:215-227`, `:293-301`; `admin-web/src/pages/LivePage.tsx:276-288`, `:415-420`, `:525-536`; native confirms in `LibraryPage.tsx:524`, `:585`, `:622`, `BillingPage.tsx:237`, `AccountPage.tsx:132`, `:151`; `mobile/src/screens/NotificationsScreen.tsx:251-257`, `mobile/src/screens/ProfileScreen.tsx:312-314`, `mobile/src/screens/CourseDetailScreen.tsx:632-640`.
- **Observed:** Assignment deletion and live start/end fire immediately; other flows use browser `window.confirm`; mobile delete/logout/resubmit also fire immediately.
- **Why it matters:** Accidental taps can delete assignments, overwrite submissions, end live sessions, or log out students.
- **Refinement:** One shared Arabic confirmation component per platform. Include the target name, consequence, busy state, default focus on the safe action, and focus return. Replace native confirms.

#### P0-5. Mobile interactive elements are largely unlabelled
- **Evidence:** `mobile/App.tsx:238-243`; `mobile/src/screens/CoursesScreen.tsx:79-90`; `CourseDetailScreen.tsx:409-432`, `:538-549`, `:555-561`, `:620-640`; `ProfileScreen.tsx:135-137`, `:312-314`; `LoginScreen.tsx:58-69`, `:80-86`.
- **Observed:** Roughly 102 `TouchableOpacity` usages exist, but only a handful of accessibility props in the whole app. Quiz options, disabled buttons, and the login code field have no accessible name/state.
- **Why it matters:** TalkBack/VoiceOver users cannot reliably identify actions, selected answers, or disabled controls.
- **Refinement:** Introduce shared `AppButton` and `SelectableOption` components with `accessibilityRole`, `accessibilityLabel`, `accessibilityState`, and `accessibilityHint`. Quiz choices should expose `role="radio"` and `checked`.

#### P0-6. Mobile touch targets and safe areas are not reliable
- **Evidence:** `mobile/App.tsx:236`, `:238-243`; `mobile/src/theme.ts:104-110`, `:122`; `mobile/src/screens/NotificationsScreen.tsx:27-38`, `:198-200`, `:243-257`; `mobile/src/components/SessionCard.tsx:52-72`.
- **Observed:** Header uses hard-coded `paddingTop: 34`; back arrow is about 28dp high; notification actions about 27dp; filter chips about 32dp; bottom tab bar has no bottom inset.
- **Why it matters:** Notched devices and one-handed use produce mis-taps and clipped content.
- **Refinement:** Use `SafeAreaView`/`useSafeAreaInsets()`, and enforce `minHeight/minWidth: 44` or `hitSlop` on every interactive control.

#### P0-7. Nested touchables in notification rows
- **Evidence:** `mobile/src/screens/NotificationsScreen.tsx:222-259`.
- **Observed:** The whole row is a `TouchableOpacity` that marks read and navigates, with «تحديد كمقروء» and «حذف» nested inside it.
- **Why it matters:** Screen readers announce confusing nested buttons; taps near the action edges can trigger navigation unexpectedly.
- **Refinement:** Make the row a plain `View`. Keep a dedicated open action on the title/body and place actions in a sibling row.

#### P0-8. Internal configuration details are shown to end users
- **Evidence:** `admin-web/src/pages/LivePage.tsx:59-62`, `:786`, `:836-845`; `mobile/src/screens/LiveRoomScreen.tsx:94-100`.
- **Observed:** User-facing notices mention `.env`, `AGORA_APP_ID`, `AGORA_RECORDING_*`, and a modal presents raw server JSON. The mobile app tells students to update `server/.env`.
- **Why it matters:** It is not actionable for end users, reduces polish, and makes failures look like developer diagnostics.
- **Refinement:** Use plain-language outcomes («التسجيل غير متاح حالياً. تواصل مع مسؤول المنصة»). Put sanitized technical details behind a collapsed «تفاصيل تقنية» section; keep config warnings behind a dev flag.

#### P0-9. Assignment submission can be hidden by the keyboard
- **Evidence:** `mobile/src/screens/CourseDetailScreen.tsx:609-640`; login only uses `KeyboardAvoidingView` at `LoginScreen.tsx:33-37`.
- **Observed:** A 110px assignment `TextInput` and its submit button sit in a plain `ScrollView`; Android gets no keyboard avoidance; `keyboardShouldPersistTaps` is not set.
- **Why it matters:** The keyboard can cover the input or the «إرسال التسليم» button.
- **Refinement:** Wrap assignment/quiz content in `KeyboardAvoidingView`, add `keyboardShouldPersistTaps="handled"`, set `returnKeyType`, and scroll the focused field into view.

---

### P1 — Consistency, feedback, and interaction quality

#### P1-1. Status colors and labels conflict across screens
- **Evidence:** `admin-web/src/components/ui.tsx:927-947`; `LivePage.tsx:13-18`; `School360Page.tsx:666`, `:702`; `Student360Page.tsx:290`; `BillingPage.tsx:14-20`; `mobile/src/screens/CourseDetailScreen.tsx:40-45`; `mobile/src/components/SessionCard.tsx:7-12`; `mobile/src/screens/LiveRoomScreen.tsx:20-25`; `ProfileScreen.tsx:17-33`.
- **Observed:** `LIVE` is `danger`, `success`, or `info` depending on the page. Invoice and session statuses have multiple local label maps; mobile defines four separate status maps.
- **Refinement:** One shared semantic status registry per platform: `status → { label, tone, icon, description }`. Pair color with text/icon so status is never color-only.

#### P1-2. Progress bars bypass tokens and expose no numeric value to assistive tech
- **Evidence:** `admin-web/src/components/ui.tsx:989-1006`; tokens at `admin-web/src/styles.css:8-46`.
- **Observed:** Hard-coded `bg-emerald-500`/`bg-amber-500`, no `role="progressbar"` or `aria-valuenow`, and physical `text-left`.
- **Refinement:** Use semantic tokens, add ARIA value attributes and an Arabic accessible label, and keep the ASCII percentage visually LTR but logically aligned.

#### P1-3. Composite fields and global search have incomplete semantics
- **Evidence:** `admin-web/src/components/ui.tsx:851-866`; `GlobalSearch.tsx:161-177`, `:188-205`, `:224-229`, `:245-284`.
- **Observed:** `Field` wraps composite controls such as `SearchableSelect` in a `<Label>`; global search lacks `aria-activedescendant` and places buttons inside `role="option"` wrappers; loading/error text has no live region.
- **Refinement:** Use `role="group"` + `aria-labelledby` for composite controls; give options stable IDs and set `aria-activedescendant`; make each result row a single primary button; announce loading/errors politely.

#### P1-4. Feedback is announced inconsistently
- **Evidence:** `admin-web/src/components/ui/alert.tsx:27-31`; `ui.tsx:391`, `:918-925`, `:949-951`; `mobile/src/screens/CourseDetailScreen.tsx:563-607`; `mobile/src/screens/NotificationsScreen.tsx:98-140`.
- **Observed:** Every admin `Alert` uses `role="alert"`, so success interrupts like an error. Mobile has strong quiz/submission banners but silent mark-read/delete/logout and no `accessibilityLiveRegion`.
- **Refinement:** `role="alert"` for errors only; `role="status"`/`accessibilityLiveRegion="polite"` for success and loading. Scope banners to the active surface so modal flows do not repeat stale page notices.

#### P1-5. Arabic/localization leaks in dialog primitives
- **Evidence:** `admin-web/src/components/ui/dialog.tsx:68-77`, `:114-117`.
- **Observed:** Screen-reader label and optional footer button say «Close».
- **Refinement:** Use «إغلاق» consistently; audit other primitives for English-only labels.

#### P1-6. Mobile design tokens exist but are bypassed
- **Evidence:** `mobile/src/theme.ts:29-36`, `:48-67`, `:85-101`; `ProfileScreen.tsx:41-56`; `NotificationsScreen.tsx:23-40`; `TabBar.tsx:16-35`; `ScheduleScreen.tsx:139-167`.
- **Observed:** Radii alternate 9/10/12/999; spacing 6/8/10/14/16/18; badges are reimplemented with different padding/font sizes. `styles.badge` mixes text properties on a `View` style and is also applied directly to `<Text>`.
- **Refinement:** Define semantic tokens (`radius`, `space`, `fontSize`, `lineHeight`) and build `Badge`, `Banner`, and `IconButton` components. Separate view styles from text styles.

#### P1-7. Muted text contrast is just below AA
- **Evidence:** `mobile/src/theme.ts:8`, `:11`, `:27-28`; `TabBar.tsx:25`, `:34`.
- **Observed:** `#6b7280` on `#f4f6f8` is about 4.46:1, below the 4.5:1 minimum; the unread badge uses 9px text.
- **Refinement:** Darken muted text to roughly `#5b6472` and raise badge numerals to at least 12px.

#### P1-8. Emoji icons and text-only mobile navigation
- **Evidence:** `mobile/src/screens/CourseDetailScreen.tsx:389-400`, `:510`; `LoginScreen.tsx:39-51`; `mobile/src/components/TabBar.tsx:4-12`, `:61-75`.
- **Observed:** Lesson kinds use emoji; attachments use 📎; the brand mark is an Arabic letter; all seven tabs are text-only at 11px.
- **Refinement:** Adopt a vector icon set (Lucide/Ionicons) with size/color tokens. Put small icons above tab labels and replace the letter mark with a real logo asset. The skill explicitly warns against emoji UI icons.

#### P1-9. Mobile information is duplicated
- **Evidence:** `mobile/App.tsx:55`, `:247`; `CourseDetailScreen.tsx:287`; `ProfileScreen.tsx:163-290`; `ScheduleScreen.tsx:182-184`; `QuickLinks.tsx:6-11`; `CoursesScreen.tsx:65`; `TabBar.tsx:4-12`.
- **Observed:** The header always says «تفاصيل الدورة» while the screen repeats the real course title; schedule sessions appear in day/upcoming/past sections; the quick-links card duplicates four of seven bottom tabs; profile 360 is a single long scroll.
- **Refinement:** Show the course title or breadcrumb in the header and remove the duplicate. Make the day view primary and upcoming/past collapsible. Replace quick links with a compact row or remove them once tabs are established. Add section anchors to profile 360 («نظرة عامة / الدورات / التسليمات»).

#### P1-10. Loading and error feedback is inconsistent
- **Evidence:** `mobile/src/screens/NotificationsScreen.tsx:153-155`, `:195-209`; `CoursesScreen.tsx:58-61`; `CourseDetailScreen.tsx:255-260`; `mobile/App.tsx:203-208`; `mobile/src/api/client.ts:82-92`, `:119-135`.
- **Observed:** Notification refresh shows both the native spinner and a full loading card; other screens show only text; bootstrap says «جارٍ تحميل اللقاء...» on every launch; raw backend error strings are rendered directly.
- **Refinement:** Distinguish initial load (skeleton + spinner) from refresh (native spinner only). Map known error codes to short Arabic, actionable messages plus «إعادة المحاولة»; keep technical details collapsed.

#### P1-11. Mobile navigation history and focus are weak
- **Evidence:** `mobile/App.tsx:81`, `:91-94`, `:106-133`, `:219`.
- **Observed:** A single `previous` route is stored; tab deep links call `setRoute` directly and leave `previous` stale; no focus is moved after navigation.
- **Refinement:** Keep a real route stack with per-entry back targets. Move accessibility focus to the new screen header on route change.

#### P1-12. Quiz and assignment flows need explicit review before finalizing
- **Evidence:** `mobile/src/screens/CourseDetailScreen.tsx:195-209`, `:530-562`, `:609-640`.
- **Observed:** Unanswered quiz questions are sent as `-1` with no warning; picked assignment files are shown only by name inside a button; removal is a tiny bare link; success feedback is indirect.
- **Refinement:** Show «تمت الإجابة عن X من Y» and a confirmation sheet when answers are missing. Use a removable file chip with name and size, an explicit «تم إرسال التسليم» confirmation, and a disabled submit button when nothing is attached or written.

---

### P2 — Polish and strategic decisions

- **Undefined heading token:** `font-heading` is used in `admin-web/src/components/ui/card.tsx:40` and `ui/dialog.tsx:131`, but only `--font-sans` is defined in `styles.css:8-46`. Define the token or standardize on the existing one.
- **Unlabeled table header:** `admin-web/src/pages/BillingPage.tsx:447`, `:458` has an empty `<TableHead>` above a status badge. Add «الحالة».
- **Copy/UI mismatch:** `admin-web/src/pages/LibraryPage.tsx:730` promises active seat counts that the cards at `:1779-1799` do not show. Add a compact seat badge or change the subtitle.
- **Billing item rows:** `admin-web/src/pages/BillingPage.tsx:507-568` uses a fixed five-column grid inside a wide modal; stack fields on narrow screens.
- **Media fallbacks:** `mobile/src/video/VideoPlayer.web.tsx:33-37` renders an empty view for invalid URLs; `VideoPlayer.native.tsx:11-23` hands off to an external player without explaining it. Add posters, retry, and an explicit external-app label.
- **Login affordance:** `mobile/src/screens/LoginScreen.tsx:60-85` accepts 8–16 characters while the placeholder implies 13 and `README.md:19` says lowercase/spaces are accepted. Align placeholder, validation, normalization, and helper text.
- **Push permission recovery:** `mobile/src/notifications/useExpoPush.ts:60-122` requests permission silently and swallows denial. Add pre-permission context and an inbox settings link.
- **Dark mode:** `mobile/src/theme.ts:3-18` and `app.json:7` force light mode. Either commit to light-only or restructure tokens as semantic light/dark pairs now.

---

## 4. What is already working well

Keep and build on these strengths:

- **RTL foundation:** `admin-web/index.html:2` sets `lang="ar" dir="rtl"`; tabs default to RTL in `ui/tabs.tsx:5-18`; mobile forces RTL in `mobile/App.tsx:38-40`; LTR code fields are explicit.
- **Token systems:** `admin-web/src/styles.css:8-46` and `mobile/src/theme.ts:3-124` provide coherent palettes, radii, and type scales.
- **Shared primitives:** Admin uses Radix-based dialogs/tabs/popovers, shared `Button`, `Card`, `Pagination`, and `SearchableSelect`; mobile has `SessionCard`, `QuickLinks`, and `TabBar`.
- **Accessible building blocks already present:** focus rings, `aria-current`, `aria-pressed`, combobox/listbox roles in `SearchableSelect`, keyboard reordering, and tab roles in mobile.
- **Resilient notification delivery:** Admin combines WebSocket with REST polling fallback and optimistic updates (`NotificationProvider.tsx:115-244`, `:286-330`); mobile has safe route hints, deep-link deduplication, and unread sync.
- **Role-aware IA:** Navigation and quick actions are consistently constrained by role in `Layout.tsx:103-142` and `App.tsx:112-113`.
- **Debounced global search:** `GlobalSearch.tsx:85-120` cancels stale requests and avoids excessive API calls.

---

## 5. Recommended delivery plan

### Phase 1 — Trust and accessibility (highest ROI)
1. Per-tile error states and retry in `OverviewPage`.
2. Cap notices and real pagination/month navigation for `LivePage`.
3. Server-side catalog category filter, or an honest “current page only” label.
4. Shared confirmation components on both platforms.
5. Mobile accessibility labels/states, 44dp targets, and safe-area handling.
6. Remove developer diagnostics from user-facing copy.
7. Keyboard avoidance for assignment/quiz entry.

**Exit criteria:** no failed state renders as `0`; no silent truncation; no unguarded destructive action; all primary mobile controls have accessible names and adequate targets.

### Phase 2 — Unified design system
1. One semantic status registry per platform.
2. Tokenize `ProgressBar`, `Badge`, `Banner`, `IconButton`, and dialog actions.
3. `role="status"` vs `role="alert"` policy; live regions on mobile.
4. One Arabic-capable font family with an intentional mono style for codes.
5. Replace emoji icons with a single vector icon set.
6. Fix muted-text contrast and badge text size.

**Exit criteria:** same status looks and reads the same everywhere; all interactive states use tokens; AA contrast verified on core screens.

### Phase 3 — Information architecture and delight
1. Clean duplicated headers, schedule sections, and quick links.
2. Add section anchors to mobile profile 360.
3. Real route stack and focus management on mobile.
4. Skeleton screens for initial loads; one toast/banner per action.
5. Add trend/bar charts only where they answer a real question (attendance, billing over time), with value labels and accessible tables.

**Exit criteria:** each screen has one clear primary purpose; users can return predictably; charts improve decisions rather than decorate.

---

## 6. Pre-delivery checklist for future UI changes

- [ ] No emoji as UI icons; icons come from one vector set.
- [ ] All interactive elements have hover/focus feedback and visible focus rings.
- [ ] Clickable cards/rows have pointer or explicit action affordance.
- [ ] Hover transitions are 150–300ms and do not shift layout.
- [ ] Text contrast is at least 4.5:1; muted text is not gray-400.
- [ ] Borders are visible in light mode.
- [ ] Responsive at 320, 768, 1024, and 1440px with no horizontal scroll.
- [ ] RTL checked with mixed LTR codes/numbers.
- [ ] Images have alt text; form inputs have labels; errors are announced.
- [ ] Color is never the only status indicator.
- [ ] Loading, empty, error, and success states are all designed.
- [ ] Destructive actions require confirmation.
- [ ] `prefers-reduced-motion` respected on web.

---

## 7. Skill installation note

The `ui-ux-pro-max` skill was installed from the referenced repository into:

```text
.claude/skills/ui-ux-pro-max/
```

It includes `SKILL.md`, `scripts/core.py`, `scripts/search.py`, and the CSV design databases under `data/`. Python 3.12.10 is available, so the skill can be queried with:

```powershell
python -X utf8 .claude/skills/ui-ux-pro-max/scripts/search.py "professional clean dashboard" --domain style
```

`-X utf8` avoids Windows console encoding errors when results contain arrows or check marks.
