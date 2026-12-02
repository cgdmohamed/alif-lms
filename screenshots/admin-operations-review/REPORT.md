# Members, Course Runs, Billing, and School Activity — isolated review

Date: 2026-12-02

## Acceptance boundary

The reviewed Members, Course Runs, Billing, and school-activity changes pass their
listed build, visual, and real-mutation checks. This is **not** a claim that the
whole Admin Web migration is complete. Remaining per-screen and role/action gates
are listed below and in `../admin-v2-review/REPORT.md`.

All browser mutations ran against a separate PostgreSQL fixture database and
separate local API/Vite processes on ports 4020/5180. The user's running app,
existing schools, invoices, and databases were not reused or modified. No mock
production metrics or replacement API data were introduced.

## Implemented remediation

### Shared workflow primitives

- `Modal` supports opt-in dirty/busy close protection, guarded Escape/cancel/
  close-icon behavior, discard confirmation, focus return, and beforeunload.
- `ModalCancel` routes explicit cancellation through the same guard.
- `ConfirmDialog` can display a mutation failure inline; failed confirmations
  remain open instead of implying success.
- Card-style native radio groups preserve keyboard and form semantics.
- `useFormChanges` scopes dirty baselines to an editing session.
- `fetchAllPages` supplies complete option sets instead of visible table pages.

### Members

- Independent class/member loading and error states; stale responses cannot win.
- All class pages feed member, bulk, and promotion selectors.
- Role and bulk choices use appropriate segmented/radio controls.
- CSV dropzone retains its selected file and shows read/import errors in context.
- Code regeneration, status, role, class deletion, and bulk paths have contextual
  confirmations and visible failures.
- Validation, dirty-cancel continuation, and explicit discard were exercised.

### Course Runs

- Separate list/option loading and errors; stale responses cannot win.
- Grouped metadata, status, membership, and instructor sections with clear chips.
- Explicit save/add actions and guarded member/instructor removals.
- Frozen-membership semantics and existing API payloads remain unchanged.

### Billing

- Independent invoice/license/request/statement loading and error states.
- Offer items have persistent labels and responsive numeric fields.
- Discount and first-invoice-state choices use explicit task controls.
- Evidence selection, upload, pending approval, approval, and rejection states are
  visible in the invoice dialog.
- Payment approval, rejection, invoice publication, and voiding have contextual
  confirmations; rejection/void reasons use guarded labeled dialogs.
- Issuing an invoice now reads its canonical detail before opening the modal. The
  POST response omits `installments`; opening it directly caused a real browser
  crash during testing. Financial calculations and API contracts were not changed.

### School and Student 360 activity

- Extracted the polished Student 360 timeline into `ActivityTimeline` and reused
  it for School 360.
- School audit events now have Arabic action/target labels, category icons,
  semantic timestamps, actor context, and an RTL rail. Raw `USER_LOGGED_IN` and
  `USER` keys no longer appear as the primary school-activity presentation.

## Verification results

| Gate | Result |
|---|---|
| Server regression, freshly migrated isolated DB | **45 files / 384 tests passed** |
| Admin typecheck | Passed |
| Admin production build | Passed; existing large-chunk warning only |
| Main real-browser suite | **24 checks passed, 0 errors** |
| Focused import/promotion suite | **4 checks passed, 0 errors** |
| Final responsive visual pass | **60 captures; no document overflow or uncaught errors** |
| Baseline visual pass | 28 captures retained in `before/` |

The 28 browser checks include real UI submissions plus API verification of
persisted state. Covered behavior:

- member validation/discard, class and member creation, safe cancel continuation;
- class/member CSV exports, including the absence of student login codes;
- bulk dry-run versus execution, code regeneration, deactivate/reactivate, and
  cancelled role/code confirmations;
- course-run creation, metadata save, member/instructor addition and removal;
- offer pricing and percentage discount, invoice issuance, evidence upload,
  pending-payment exclusion, approval, reasoned rejection, and paid totals;
- invoice PDF, statement CSV, draft publication, and reasoned voiding;
- teacher cross-tenant denial and billing-write denial, finance explicit-school
  scope, finance UI gating, and teacher billing-navigation restrictions;
- real CSV file import, class history/period promotion, and student promotion to
  an option outside the currently filtered class table.

Machine-readable results:

- `mutations/results.json` — final 24-check run, `errors: []`.
- `mutations/import-promotion-results.json` — final 4-check run, `errors: []`.
- `after/results.json` — 60 responsive captures and dimensions, `errors: []`.

## Visual evidence map

- Before: `before/{1440,390}-*.png`.
- After: `after/{1440,1024,390,320}-*.png` for Members and every class/member/
  import/bulk/promotion dialog, Course Runs and detail, Billing and invoice detail,
  and the School 360 activity timeline.
- Actual filled/mutation states: `mutations/{1440,390}-offer-ready.png`,
  `run-create-selected.png`, `member-role-confirm.png`, `payment-approval.png`,
  `payment-rejection.png`, `invoice-void.png`, `class-promotion-filled.png`,
  `student-promotion-filled.png`, and `finance-school-required.png`.
- School activity specifically: `after/{1440,1024,390,320}-school-activity.png`.

Screenshots are evidence of real local fixture state, not pixel-stable mock data.
Records use unique per-run identifiers and evolve between runs.

## Rate limiting and failed runs

The API limit remained enabled at 120 requests per 60 seconds. Two early broad
runs reached HTTP 429 and were not counted as passing. Their artifacts are kept as
`mutations/throttled-*.json/png`; one also demonstrates that a failed removal
stays open with an inline error. The final test runner separates heavy phases by
65 seconds and uses bounded `Retry-After` handling for its API verification calls.

A separate retained `mutations/invoice-shape-*.json/png` artifact records the real
invoice-detail crash described above. The final suite exercises the fixed flow.

## Remaining gates outside this accepted slice

- Billing access-request fulfillment/dismissal still needs a seeded pending
  request and real UI mutation coverage.
- Class-deletion success/failure and larger multi-page bulk-selection matrices
  remain unexercised, although their confirmations and responsive UI are present.
- Other Admin screens, role combinations, screen-reader/contrast audits, real
  LiveKit/recording flows, and focused authoring workflows retain their existing
  acceptance gates in the main report.
