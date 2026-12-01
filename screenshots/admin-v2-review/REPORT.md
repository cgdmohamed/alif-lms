# Admin Web UI/UX remediation — review evidence

## Audit basis

- Supplied specification `ALIF_DESIGN_SYSTEM_V2.md` is not present in the repository.
- The approved specification used for this work is `DESIGN.md` at repository root, whose palette is also described as “Approved Alif Design System V2” in `admin-web/src/styles.css`.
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

## Consolidated audit findings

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

### Remaining minor gaps
- A few small text sizes (`text-[10px]`, `text-[11px]`) remain in compact badges/notifications and should be normalized in a final polish pass.
- Some activity editor rows still rely on placeholders in addition to labels; further consolidation into `RepeatableRow` is optional.
- Lighthouse re-run should be captured after final polish if a browser audit binary is available.
