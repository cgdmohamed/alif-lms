# Accurate Reports and Profile Visualizations — 2026-12-02

## Scope

Implemented the approved chart phase for all ten Reports kinds and the existing
Student/Instructor 360 profile summaries. No charting dependency, mock production
metric, or paginated-page total was introduced.

## Data and API behavior

- Added `GET /api/v1/reports/:kind/summary` as a separate read-only endpoint.
  Existing paginated report and CSV responses are unchanged.
- The summary uses the same report builders, column whitelist, role/tenant scope,
  and date filters. It walks every report page internally before aggregating.
- Every kind returns KPI metrics and two appropriate series: comparison bars,
  progress bands, workload/attendance comparisons, or status distributions.
- Comparison series are limited to eight labeled entities for readability; their
  descriptions state that the underlying scope is complete.
- Financial totals follow statement effectiveness. Draft and void invoices remain
  visible in tables/status distributions but are excluded from effective invoice,
  discount, paid, and outstanding totals.
- Student 360 progress and Instructor 360 session/attendance comparisons use
  complete existing profile payloads, not their paginated assignment tables.

## Presentation and accessibility

- Reused `MetricBars` for labeled comparison charts and added a lightweight SVG
  `DistributionDonut`; no new library was installed.
- Every chart has an Arabic description and visible label/value equivalent.
  Meaning is not conveyed by color alone.
- Latin digits, currency, percentages, RTL labels, and long-content wrapping are
  preserved.
- Reports has independent table/summary loading and retryable error states.
  Empty filter scopes remove stale charts. Table page-size changes do not refetch
  the full-scope summary.
- Five-metric reports use a five-column desktop grid instead of leaving an orphan
  card; narrow layouts stack normally.

## Verification

| Gate | Result |
|---|---|
| Full server regression | **45 files / 387 tests passed** |
| Reporting regression file | **12 tests passed** |
| Server production build | Passed |
| Admin typecheck and production build | Passed; existing large-chunk warning only |
| Real browser chart review | **40 assertions/captures, 0 browser/API errors** |
| Final screenshots | **38 PNGs**, with no document-level overflow |

The reporting tests cover all ten summary kinds, values beyond a requested table
page, role/tenant/date enforcement, secret non-disclosure, and draft/void
financial exclusion. The browser runner covers every report kind, chart presence,
responsive widths, empty filters, profile comparisons, and the assertion that a
table page-size change does not refetch the summary.

Machine results: `results.json` (`errors: []`). The full server log is retained in
the approved temporary log directory as `admin-charts-server-tests.log`.

## Evidence map

- Reports: `report-{students,schools,classes,courses,instructors,sessions,activities,groups,financial,licensing}.png`
  at the widths specified by each filename prefix.
- Detailed responsive cases: students, sessions, activities, financial, both
  profiles at 1440/1024/390/320px.
- Empty scope: `{1440,390}-report-empty.png`.
- Student comparison: `{1440,1024,390,320}-student-progress.png`.
- Instructor comparison card: `{1440,1024,390,320}-instructor-courses.png`.

The fixtures are isolated local records with real progress bands, activity
results, sessions, attendance, invoices, and licenses. They are not production
fixtures or fabricated UI totals. The user's app databases were not modified.

## Remaining boundaries

- These are current/filter-scope comparisons and distributions, not invented
  time-series trends. A future trend chart needs a real aggregate time-series API.
- Reports' complete role/CSV matrix, screen-reader audit, remaining profile
  actions, and the other outstanding Admin workflows remain separate gates.
- The full Admin migration is still marked incomplete in the main report.
