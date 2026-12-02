# Admin Web UI/UX remediation — review evidence

> **Acceptance status: INCOMPLETE.** This report includes historical work that
> used the wrong design authority. The continuation section below supersedes
> those compliance claims. Passing builds and top-level screenshots do not
> establish acceptance for every nested dialog or role.

## Audit basis

- Authority: the attached `C:\Users\Mohamed\Downloads\ALIF_DESIGN_SYSTEM_V2.md`
  (303 lines, read in full). Its explicit approved decisions take precedence
  over the historical `DESIGN.md`.
- Historical commits `caa4809`, `35f5420`, and `16a9df7` used `DESIGN.md`.
  Their screen/component restructuring is retained, but their palette,
  font-weight remapping, and glass treatment do not comply with attached V2.
- Scope: every admin page, nested dialog, shared component, token, typography rule, RTL behavior, responsive container, and legacy CSS override.
- Preservation constraint: no API, permission, validation, domain-logic, route, section, or content changes are part of this work.

## Baseline captures

Captured with headless Chrome against the running admin app at representative viewports. All screens use real seeded local data; no mock production data was added.

| Surface | Desktop 1440×900 | Tablet 1024×768 | Mobile 390×844 |
|---|---|---|---|
| Login | `before/desktop-login.png` | — | `before/mobile-login.png` |
| Overview | `before/desktop-overview.png` | `before/tablet-overview.png` | `before/mobile-overview.png` |
| Schools | `before/desktop-schools.png` | `before/tablet-schools.png` | `before/mobile-schools.png` |
| Library | `before/desktop-library.png` | `before/tablet-library.png` | `before/mobile-library.png` |
| Reports | `before/desktop-reports.png` | `before/tablet-reports.png` | `before/mobile-reports.png` |
| Live | `before/desktop-live.png` | `before/tablet-live.png` | `before/mobile-live.png` |

## Baseline accessibility

Lighthouse on the authenticated overview at 1261×736:

- Accessibility: 0.95
- Best practices: 1.00
- Failures: `color-contrast`, `label-content-name-mismatch`, plus page-level SEO findings unrelated to the app shell.

The contrast and accessible-name failures are in scope for this remediation.

## Audit method

- Static source audit of shell, tokens, layout primitives, shared components, all pages, and nested dialogs.
- Browser snapshot/DOM audit for semantic structure and accessible names.
- Headless viewport captures for desktop, tablet, and mobile.
- Computed-style and layout-metric checks for overflow, alignment, density, and focus behavior.
- Functional regression from the existing server test suite plus admin typecheck/build.

## Compliance report

Updated during implementation. See the per-phase sections below.

## Historical audit findings (wrong authority; not V2 acceptance)

### Shell, tokens, and global style (audit of `Layout.tsx`, `styles.css`, primitives)
- Token conflict: the app’s previous “V2” palette (`#4338F2`, `#05045E`, `#E2E8F0`, `#F8FAFC`) contradicted the approved `DESIGN.md` palette (`#4f46e5`, `#312e81`, `#c7d2fe`, `#eef2ff`, `#1e1b4b`, `#3730a3`, `#16A34A`, `#D97706`, `#DC2626`).
- Typography conflict: Tajarib weights `700/900` were loaded while the approved weights are `300/400/500/600`.
- Focus rings were too weak: `ring-ring/50` on matching primary surfaces and translucent rings, plus `outline-none` without a visible replacement.
- Card rims/borders were low-contrast (`ring-1 ring-foreground/10`, `#E2E8F0`).
- Legacy utility classes (`.block`, `.mt`, `.full`, `.row`, `.tiny`) and duplicate table wrappers were present.
- Mobile header and nav needed stronger containment and scroll/focus handling.

### Shared components (`components/ui.tsx`, `components/ui/*`)
- `Field` lacked error, required, disabled, and `aria-invalid` support.
- `Empty` was a one-line paragraph without next-action guidance.
- `SuccessBanner` used primary indigo instead of the success token.
- `Badge` tone was too permissive (`string`).
- `SearchableSelect` lacked `aria-autocomplete`, `Home`/`End`, and visible error handling.
- `GlobalSearch` used primary-foreground text on the old solid header and had a sub-24px clear button.
- Primitive radius/spacing/focus values were inconsistent across `button`, `input`, `textarea`, `select`, `dialog`, `tabs`, and `card`.
- `CardTitle` was a `div`, weakening heading semantics.

### Management and profile screens
- Overview nested metric tiles and card/border overload.
- Schools/Members/Staff/Instructors/Audit used `Empty` as loading and mixed error/empty states.
- Members: dry-run boolean used a select; disabled `Input` used as static text; raw CSV file input.
- Staff/Instructors: destructive deactivate actions were styled as ghost actions.
- Billing: inline reason inputs in table rows and absolutely positioned `AlertAction`.
- School360/Instructor360/Student360: bordered `InfoTile` grids and repeated cards.
- Account: loading error could leave stale profile state.
- Announcements: missing `h1`, visible filter labels, loading state, and role labels.

### Catalog, analytics, and live/focused workspaces
- Library catalog: uniform card grid; nested recording panel heading competition; unexpanded lesson rows and action groups could clip.
- CourseDetails: flat equal-weight cards; numeric LTR/tabular values preserved.
- CourseRuns: wide filters/table and nested modal cards; small chip remove targets.
- LivePage: flat calendar/upcoming/past cards; nine-column table without scroll affordance; bulk slot rows.
- LiveSessionPage: mobile `h-screen` clipping; destructive recording controls; player aspect ratio.
- Reports: single solid card appropriate for dense data; filters need grouping; scroll affordance.
- LiveStudioStage/Sidebar/Settings: clipping, repeated shells, many equal-weight CTAs, truncated settings rows.
- RichTextEditor: native `window.prompt`/`window.alert`; disabled opacity only.

### Nested dialogs and feature components
- Activity editors: repeated `aria-label`-only inputs, off-scale spacing, non-live validation notices.
- AssignmentsPanel: row-level destructive buttons, Latin-number date isolation, validation.
- SchoolOperations: raw file input, lifecycle modal, replacement-admin select.
- CourseRecordingsPanel: selected-state contrast, truncated titles.
- LiveKitHostRoom: dark empty-stage contrast, remote tile coverage.
- Activity preview: single-choice uses `aria-pressed` instead of radio semantics.

## Phase status

### Phase 0 — Foundation (implemented in this commit)
- `styles.css`: approved V2 token mapping, Inter/Tajarib weight correction, radius/spacing normalization, focus and material utility classes, reduced-motion fallback.
- `index.html`: theme color and description updated to approved palette.
- `App.tsx`: loading state now has `role="status"` and `aria-live`.
- `Layout.tsx`: app shell, glass header, responsive nav, containment, and focus-friendly action grouping rebuilt without changing routes or permissions.
- `components/ui/*`: button, input, textarea, select, tabs, card, dialog, and badge primitives updated for tokens, focus, density, and semantics.
- `components/ui.tsx`: `Field`, `ErrorBanner`, `SuccessBanner`, `Badge`, `Empty`, `NativeSelect`, `SegmentedToggle`, and `SearchableSelect` strengthened.
- `components/system.tsx`: reusable page/state/layout primitives added (`PageFrame`, `PageHeader`, `PageSection`, `StatGrid`, `StatePanel`, `EmptyState`, `ErrorState`, `BusyButton`, `SelectionCard`).
- `components/GlobalSearch.tsx`: header styles adapted to the new glass header with visible focus and larger clear control.
- `components/ConfirmDialog.tsx`: radius and focus ring normalized.

### After captures
Captured with the same headless Chrome method and viewports after the foundation and screen migrations:
`after/desktop-*.png`, `after/tablet-*.png`, `after/mobile-*.png`, plus `after/desktop-school-dialog.png`.

### Regression checks
- `npm run typecheck`: passed.
- `npm run build`: passed.
- DOM layout audit at 1440×900 and 390×844: no document-level horizontal overflow; table/list scroll containers remain the only intentional horizontal scrollers.
- RTL: document direction remains `rtl`; LTR isolation is used for Latin/numeric values.
- Dense surfaces remain solid; glass is limited to header/sidebar/dialog chrome.

### Historical remaining-gaps assessment (superseded)
- A few small text sizes (`text-[10px]`, `text-[11px]`) remain in compact badges/notifications and should be normalized in a final polish pass.
- Some activity editor rows still rely on placeholders in addition to labels; further consolidation into `RepeatableRow` is optional.
- Lighthouse re-run should be captured after final polish if a browser audit binary is available.

## Continuation — attached V2 corrections (2026-12-02)

Continued from the owner's `16a9df7`, retaining its component and page refactoring.
The previous “minor gaps” assessment is not a valid V2 completion assessment.

### Corrected foundations and shell

- Restored the exact six brand values: `#05045E`, `#4338F2`, `#807FF9`,
  `#3FA9F5`, `#FF6B6B`, `#E2E8F0`; added the specified hover/pressed values.
- Restored Tajarib-first rendering and real 300/400/500/700/900 faces. Existing
  `font-semibold` utilities resolve to real Bold, not an invented 600 face.
- Removed glass/blur from header, sidebar, dialog backdrop, and live controls.
  Dense content remains solid; admin ambient treatment is subtle.
- Header uses the existing actual logo, global search, notifications, account,
  logout, and a labeled, keyboard-operated quick-action menu.
- Desktop navigation is 256px expanded / 72px collapsed; narrow layouts use a
  focus-managed RTL navigation drawer instead of an overflowing horizontal menu.
- Added a skip link; connected the existing PageFrame archetypes to actual views.
  Catalog/profile/focused containers can now evolve without global overrides.
- Integrated fields now actually contain persistent associated labels and values
  within one outline. Textarea, date, email, and numeric semantics are preserved;
  binary/file/search controls are not mechanically converted.
- Fixed End-key navigation and active-item scrolling in searchable selection.
- Dialogs retain scrolling, gain narrow-screen sheet presentation, avoid
  accidental backdrop dismissal, and restore focus to the opener.
- Improved card-header wrapping without flattening KPI hierarchy; removed
  redundant bordered InfoTile containers. Added keyboard-scrollable table regions.

### Screen-specific changes in this continuation

| Screen | Work / evidence suffix | Remaining acceptance work |
|---|---|---|
| LoginPage | Two-pane authentication layout, existing logo, geometric artwork, integrated credentials, stable busy guard; `login` | Authentication failure/autofill and screen-reader pass |
| OverviewPage | Branded hierarchy, responsive KPI widgets, named destinations, distinct errors/retry, available-role filtering; `overview` | Expanded permission combinations and partial-failure matrix |
| SchoolsPage | Loading/error/empty distinction, retry, request ordering guard, preserved pagination/create/export; `schools`, `school-create`, `schools-error` | Actual create/export mutation regression |
| School360Page | Shared profile layout, delivery-mode segmented selection, zero-baseline financial comparison from complete existing aggregate totals; `school360`; polished Arabic activity timeline in `../admin-operations-review/after/*-school-activity.png` | Lifecycle action, staff dialog, document upload and other role/action states |
| ReportsPage | Separate scope/data states plus complete-scope KPIs, comparison bars, and status distributions for all ten kinds; summary API, visual and regression evidence in `../admin-charts-review` | Complete CSV content matrix under every role and assistive-technology audit |
| AnnouncementsPage | Searchable school/class/group selection, translated school-role segments; `announcements` | Audience-by-audience preview, scheduling, edit/cancel regression |
| BillingPage | Labeled offer builder, evidence/upload states, guarded approval/rejection/publish/void, independent read states; real isolated mutations and `../admin-operations-review` evidence | Seeded access-request fulfil/dismiss mutations and remaining role/action combinations |
| StaffPage | Corrected shared system inherited; `staff` | Role matrix, edit/deactivate dialogs and mutations |
| InstructorsPage | Corrected shared system inherited; `instructors` | Availability/blackout forms and mutation states |
| AuditLogsPage | Corrected shared system inherited; `audit` | Filter/error/empty matrix across owner and school-admin |
| LibraryPage | Borderless rows, full-width unselected list, adaptive authoring split, narrow-screen workspace focus/return, geometric cover fallback; `library`, `course-authoring` | Remaining authoring panels and every nested editor/dialog |
| LivePage | Corrected shared system inherited; `live` | Create/edit/bulk scheduling and calendar timezone scenarios |
| AccountPage | Corrected shared system inherited; `account` | Name/email/password dialogs and validation regression |
| Instructor360Page | Shared profile corrections plus complete-profile course workload/attendance comparisons; `../admin-charts-review/*-instructor-courses.png` | Availability/blackout actions, activity history, and remaining role/action states |
| Student360Page | Shared profile/timeline corrections plus complete-profile course progress comparison; `../admin-charts-review/*-student-progress.png` | Remaining tab/action states and assistive-technology audit |
| CourseDetailsPage | Shared focused archetype and cover corrections | Dedicated evidence, licensing/resume/media scenarios |
| CourseRunsPage | Grouped create/edit forms, complete selection options, explicit membership/instructor actions and guards; real isolated mutations and `../admin-operations-review` evidence | Larger pagination/filter and scheduling interaction matrices |
| MembersPage | Independent reads, complete class options, role/bulk controls, CSV import, promotions, confirmations and dirty guards; real isolated mutations and `../admin-operations-review` evidence | Class-deletion and larger multi-page bulk-selection matrices |
| AnnouncementMessagePage | Shared profile shell inherited | Dedicated detail/loading/error/deep-link evidence |
| LiveSessionPage | Existing full-viewport isolation preserved; solid controls | Actual LiveKit join/leave, recording, whiteboard, participation |

“Inherited” is not “visually accepted”: these screens still need their full
screen-specific review. All actual page files are accounted for above.

### Control replacement audit (changed controls)

| Context | Value/options | Existing save/validation | Presentation decision |
|---|---|---|---|
| Shared text fields | String; date/time/number keep native types | Existing handlers, required/pattern/min/max unchanged | Integrated label inside one outline; LTR isolation for specialized types |
| Reports school | School ID or empty; dynamic list | Selection resets page; empty retains role-specific all/required scope | Existing searchable selector, with clear action |
| Announcements school/class/group | Entity ID or empty; dynamic lists | Existing audience dependencies and submit/preview validation retained | Searchable selectors, no new requests or endpoints |
| Announcements school role | One of 3 actual enum values | Saved with announcement; not an immediate setting | Labeled segmented selection, no switch |
| School delivery mode | One of 3 actual enum values | Explicit save, unchanged enum and API payload | Same segmented control as school creation |
| Reports kind/status filters elsewhere | Small static named sets | Existing filter behavior retained | Native selection retained where justified; no blanket replacement |

### Visual evidence

- Immediate pre-continuation baseline: `continuation-before/1440-*.png` and
  `continuation-before/390-*.png`. Earlier `before/*` and `after/*` are retained.
- Updated owner screens: `continuation-after/{1440,1024,390,320}-*.png`.
- Extra evidence: `390-navigation.png`, `*-school-create.png`,
  `*-school360.png`, and `*-schools-error.png`.
- Role evidence: `*-school-admin-overview.png`, `*-teacher-overview.png`,
  `role-results.json`.
- These are viewport captures, not exhaustive full-scroll/dialog coverage.
  Seeded local database contents evolved between captures; differing numbers
  are not fabricated UI data and should not be used as pixel-regression fixtures.
- Visual inspection found and corrected nested input outlines, compressed
  segmented labels, flattened shared metric headings, and narrow KPI link spill.

### Verification and limitations

- `npm --prefix admin-web run typecheck`: passed.
- `npm --prefix admin-web run build`: passed; existing large-chunk warning remains.
- Browser runner: `admin-web/scripts/review-ui.cjs`; real local API, normal login,
  no auth bypass, no replacement production data, no data-creation submissions.
- Verified RTL, V2 primary and font family, document width, integrated-label
  association/single outline, modal Tab containment, Escape/focus return,
  drawer keyboard entry/focus return, and combobox End-key selection.
- School-admin and teacher smoke checks: expected navigation restrictions and
  Overview destinations; no failed API responses in those checks.
- Failure-state test aborts a school-list request, verifies error is not shown
  as empty data, then retries the actual API.
- Full server suite was attempted without changing server code or database:
  **11 files passed / 34 failed; 70 tests passed / 314 skipped.** The dedicated
  local test database is behind the Prisma schema (missing
  `instructorSpecializations`, `SchoolDocument`, `CourseRun`, and other objects);
  dependent setup/cleanup also fails. This is not a passing functional gate.
- One earlier screenshot pass hit the unchanged API rate limit after repeated
  per-viewport logins. The committed runner uses one normal session and resizes
  in place instead; the server limit was not disabled or bypassed.

### Outstanding gates — migration remains incomplete

1. Finish per-screen/dialog visual acceptance and the control-by-control audit,
   especially authoring, activity editors, and live studio. The isolated Members,
   Course Runs, Billing, and school-activity slice is documented below.
2. Continue genuine mutations in disposable environments for the remaining
   screens and finance/operations/instructor permission combinations.
3. Preserve the migrated isolated-test-database procedure and the now-passing
   384-test regression gate for subsequent changes.
4. Re-run accessibility/contrast auditing and screen-reader checks, test mixed
   Arabic/Latin long content, font-load failure, dark theme, and reduced motion.
5. Add/guard the development-only Design Lab and verify all primitive states.
6. Validate real LiveKit, recordings, activity submission/grading, uploads, and
   unsaved-edit protection before accepting affected focused workspaces.
7. Historical `DESIGN.md` content is preserved but explicitly superseded; do not
   use its Liquid Glass direction for subsequent V2 work.

## Browser annotation follow-up

- Removed the redundant role badge above sidebar navigation. Account role/school
  context remains in the header; navigation permissions are unchanged.
- Moved the desktop collapse/expand control to a fixed footer at the bottom of
  the sidebar, outside the scrollable navigation area.
- Fixed the shared Tabs root's direction. Radix previously defaulted to LTR even
  though the document was Arabic RTL, reversing both visible order and keyboard
  behavior. Tabs now receive the document direction (or an explicit override);
  the tab list aligns to logical start and panels remain full width.
- Dashboard widget links now use 12px inline / 8px block padding, a 40px minimum
  hit height, and automatic height for wrapped labels.
- Added browser assertions for badge removal, computed link padding, rightmost
  first tab, and RTL ArrowLeft/ArrowRight focus movement.
- Student 360 activity log now uses an RTL-aware semantic timeline with consistent
  outline icons, separated event descriptions, and isolated semantic timestamps.
  The API's actual events and their order remain unchanged.
- Verification: production build and typecheck passed. The targeted browser run
  (`UI_REVIEW_TARGETS=overview,schools`) passed at 1440/1024/390/320px, including
  padding, RTL keyboard order, footer position, error/retry, and focus assertions;
  no uncaught browser errors or failed API responses were recorded.
- The first broader follow-up run reached its final retry check but encountered
  HTTP 429 responses from the unchanged local API limit; that run is not claimed
  as a pass. The smaller targeted run passed without changing the limit.
- Live user-tab inspection confirmed eight timeline events with eight semantic
  timestamps, RTL tab order, no repeated sidebar badge, the footer at the sidebar
  bottom, and no document overflow. Evidence: `notes-fixes/`.

## Isolated operations acceptance — 2026-12-02

Detailed scope, commands, evidence map, failures, and residual gates:
`../admin-operations-review/REPORT.md`.

- Freshly migrated isolated server-test database: **45 files / 384 tests passed**.
  This supersedes the historical schema-incomplete result above; no backend code
  changes were required.
- Members, Course Runs, and Billing now have task-specific dialog/read/mutation
  states, complete selection options, dirty/busy protection, and inline failures.
- Separate local API/Vite instances and fixture tenants were used for real UI
  mutations. The user's existing application data and running ports were not used.
- Main browser suite: **24 checks passed / 0 errors**. Focused CSV import and
  class/student promotion suite: **4 checks passed / 0 errors**.
- Final responsive visual suite: **60 captures** at 1440/1024/390/320px with no
  document-level overflow or uncaught errors; 28 baseline captures retained.
- The tests found and fixed a real invoice-issuance response-shape crash: the UI
  now reads canonical invoice detail before rendering installments.
- School 360 activity now shares Student 360's semantic timeline and translates
  raw audit action/target keys into Arabic, with actor context and responsive RTL.
- The unchanged 120-requests/60-second API limiter caused two earlier incomplete
  runs. Those runs are retained but not called passing; final phases respected the
  window with explicit pacing and bounded `Retry-After` handling.
- Overall Admin migration remains **INCOMPLETE**. In particular, Billing access
  request mutations, class-deletion matrices, other screens/roles, assistive
  technology audits, focused authoring, and real LiveKit workflows remain gated.

## Complete-scope visual analytics — 2026-12-02

Detailed implementation and evidence: `../admin-charts-review/REPORT.md`.

- All ten Reports kinds now have real KPI metrics and two accessible visual series
  from the new read-only `/reports/:kind/summary` endpoint. Existing table and CSV
  contracts remain unchanged; summaries traverse every filtered page internally.
- Added comparison bars and lightweight SVG status donuts with visible text
  equivalents, independent summary states, responsive grids, and no chart library.
- Financial charts exclude draft/void amounts from effective totals while keeping
  those invoices visible in status distributions and detailed tables.
- Student and Instructor 360 now compare complete-profile progress, sessions, and
  attendance. School 360's existing complete financial/seat visuals were retained.
- Full server regression after the read-only summary addition: **45 files / 387
  tests passed**. Both production builds passed.
- Real browser chart review: **40 assertions/captures and 38 final PNGs**, no
  browser/API errors or document overflow at the reviewed widths.
- No paginated rows are presented as overall totals, and no trend is inferred from
  snapshot data. Future time-series charts require a genuine aggregate series.
- Overall migration remains **INCOMPLETE** for the other documented screens,
  assistive-technology audits, CSV role matrix, and LiveKit/authoring workflows.
