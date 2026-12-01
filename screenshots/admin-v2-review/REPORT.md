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
