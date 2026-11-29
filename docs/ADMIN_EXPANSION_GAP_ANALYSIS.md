# Alif LMS — Administrative Expansion v1.0
## Corrected Read-Only Gap Analysis, Traceability Matrix, and Backlog

**Status:** Approved in principle with mandatory corrections (2026-11-28). This document is the single source of truth for scope, classification, acceptance criteria, and PR sequencing.

**Repository state at analysis:** `main` @ `24aa4d0`, clean except the pre-existing uncommitted `TODO.md` DRM note, which is preserved and out of scope.

**Engineering constraints (unchanged):** KISS, DRY, YAGNI; extend existing services/models/APIs/components; predefined roles with a static permission matrix; tenant isolation and historical records; additive non-destructive migrations; preserve activity, assessment, billing, notification, and LiveKit infrastructure; single fixed Alif brand; Arabic RTL; no unnecessary internal IDs or technical configuration in interfaces; no new services, databases, or frameworks without a demonstrated requirement; reporting dashboards are the final phase.

---

## 1. Corrections applied to the initial analysis

| # | Mandatory correction | Effect on plan |
|---|---|---|
| 1 | Approved predefined roles are `PLATFORM_OWNER`, `PLATFORM_OPERATIONS`, `PLATFORM_CONTENT_MANAGER`, `PLATFORM_FINANCE`, `PLATFORM_INSTRUCTOR`; staff may hold **multiple** roles; permissions are a **static code-level matrix** | No permission tables, no dynamic RBAC engine. Role storage remains on `User` (many-to-many role link added additively in PR-1). PR-0 fixes stale global-role authorization before role expansion. |
| 2 | A school `ClassGroup` is **not** a training group. Minimal execution model is `CourseRun` + `CourseRunMember`; selection may be a whole class, individual students, or students from multiple classes; membership is frozen independently of later class changes; attendance, attempts, progress, and historical results must attribute to the run | `CourseRunGroup` removed. `CourseRunMember` stores a frozen `studentId` snapshot (plus optional provenance `sourceClassGroupId` stored as metadata, not a live relation). `LiveSession`, `AttemptRun`, `LessonCompletion`, `Progress`, and `LiveAttendance` gain nullable `courseRunId` attribution. Existing course content and licence gates are reused unchanged. |
| 3 | `SubscriptionOffer` is a commercial offer, not a contract. Add a minimal `Contract` model (school + approved offer, contract number, service scope, delivery mode, dates, status, signed date, attachment, renewal history) | New `Contract` table in PR-8, plus renewal self-link. Existing `Invoice`, `Installment`, `License`, VAT, PDF, and seat services remain the only billing engine. |
| 4 | Immediate **and scheduled** announcements are approved: targeting, audience preview, history, delivery, read tracking, tenant isolation; reuse notification infrastructure; simplest reliable persistence without unnecessary content duplication | `Announcement` is the single authoring/scheduling record. `Notification` rows remain the per-recipient delivery/read receipts with a stable `announcementId` in payload; the delivered title/body snapshot is intentionally kept per recipient because inbox read state and historical fidelity require one row per user. No separate delivery-log table. |
| 5 | Scope completeness: individually account for instructor specializations/availability/course assignments; school contact info/documents/internal notes/administrator replacement; student and class promotion; payment evidence/approval; discounts/installment due dates; announcement scheduling/read tracking; administrative and financial exports | All are now explicit matrix rows (R07–R09, R12–R15, R38–R39, R31–R33, R41/R44, R57–R58) with acceptance criteria and PR assignments. |
| 6 | PR-0 is a security prerequisite covering ten named items; do not blindly RLS globally shared catalog tables | PR-0 expanded to R59–R67 plus migration-order test. Ownership rules decided per model in §4; catalog tables get authenticated-read/platform-write policies; the webhook ledger gets platform-only access. |
| 7 | Preserve history, additive migrations, reuse, no speculative abstractions, single brand, RTL, dashboards last, reporting-ready operations, preserve `TODO.md` | Carried into every PR exit gate; no Phase 5 work before PR-11 is approved. |

---

## 2. Complete requirement traceability matrix

Status legend: **COMPLETE** = full lifecycle + guards + audit/tests. **PARTIAL** = real surface exists, lifecycle/ops pieces absent. **MISSING** = no dedicated implementation. **NEEDS FIX** = implemented but with a concrete correctness/security defect.

### M1 — Platform staff management and role-based access

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R01 | Five predefined roles; multiple roles per staff member; static permission matrix | COMPLETE | Enum + `20261128160000_pr1_staff_roles` add `PLATFORM_OPERATIONS`/`PLATFORM_CONTENT_MANAGER`/`PLATFORM_FINANCE`, nullable `User.staffDeactivatedAt`, and `UserRole` `(userId, role)` unique link (backfilled from non-`NONE` scalar roles); `server/src/utils/roles.ts` + `server/src/utils/permissions.ts` define the code-level deny-by-default matrix (owner/operations only get `STAFF_*`); no permission tables or dynamic engine | Enum extended additively; staff can hold 1–5 roles; one code-level matrix maps role→action; no permission tables; deny by default | PR-1 |
| R02 | Staff list/create/update/deactivate | COMPLETE | `server/src/modules/staff/` + `/api/v1/staff` (list with pagination/`q`/`role`/`status`, create, patch, deactivate); owner-only guards on owner-role changes; DTOs omit `passwordHash`/tokens; audits on every change | Owner/operations can list/filter/paginate and manage staff; no password hash or token in responses; audit every change | PR-1 |
| R03 | Stale global-role authorization fixed | COMPLETE | **PR-0 fixed:** `requireAuth` re-reads the scalar global role and school role from the DB on every request; **PR-1:** it also re-reads `UserRole` links and `/auth/me` + `/auth/profile` expose `globalRoles` and computed `permissions`, while access tokens carry `globalRoles` | Every authenticated request re-reads global role from DB; demotion takes effect on the next request without re-login | **PR-0** (extended in PR-1) |
| R04 | Role changes audited | COMPLETE | `STAFF_ROLES_CHANGED` written on role replacement and deactivation with `from`/`to` roles and no secrets, alongside `STAFF_CREATED`/`STAFF_UPDATED`/`STAFF_DEACTIVATED` | `STAFF_ROLES_CHANGED` audit with actor, target, old/new roles and no secrets | PR-1 |

### M2 — Instructor management and instructor 360

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R05 | Instructor management | COMPLETE | `/instructors` list/create/context/deactivate with static `STAFF_*` guards; shared staff create/deactivate path; `tests/pr4-instructors.test.ts` | Authorized staff can create/update/deactivate instructors; role and school scope validated; list is searchable/paginated | PR-4 |
| R06 | Instructor 360 profile | COMPLETE | `GET /instructors/:userId/360` aggregates identity, courses, sessions, attendance, results and activity; self/related-school scope tested; no raw keys | Single profile aggregates identity, assigned runs/courses, sessions, attendance, results, activity; scope: owner/operations or self or related school staff; no raw keys | PR-4 |
| R07 | Instructor specializations | COMPLETE | `User.instructorSpecializations`, directory filter, 360 display, and `instructor.specializations` on live sessions | Specializations stored as simple enum/label list on instructor context; filterable in directory and shown in 360; no taxonomy engine | PR-4 |
| R08 | Instructor availability | COMPLETE (PR-4 slice) | Weekly UTC windows + blackout dates, creation-time 409 check, and context audit; PR-6 extends the same check to the whole reserved interval and to updates | Weekly availability windows and blackout dates captured; scheduling validates against them; past availability remains in audit/history | PR-4/PR-6 |
| R09 | Instructor course assignments | COMPLETE | `GET /instructors/:userId/assignments` merges `LiveSession.instructorId` with `CourseRun.leadInstructorId`/`CourseRunInstructor`; run access counts toward related-school scope in the instructor guard; `tests/pr5-course-runs.test.ts` | Runs have a lead instructor and optional additional instructors; assignment history preserved with `kind`/`runRole`; conflicts use existing advisory locks | PR-4/PR-5 |

### M3 — School administration and lifecycle

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R10 | School create/edit | COMPLETE | `schools.routes.ts:31-76`, audit, tests | Unchanged; keep existing guards and `SCHOOL_UPDATED` audit | — |
| R11 | School lifecycle (suspend/reactivate/close) | COMPLETE | `PATCH /schools/:schoolId/status` + `requireActiveSchoolForWrite` + `SCHOOL_STATUS_CHANGED`; `CLOSED` appended and terminal; `tests/pr2-schools.test.ts` | Owner/operations can suspend/reactivate; blocked operations while suspended; transitions audited with reason; history readable | PR-2 |
| R12 | School contact information | COMPLETE | `School.contactName/contactPhone/contactEmail`; create/patch schemas and school 360 + Arabic edit form; `tests/pr2-schools.test.ts` | Contact name, phone, email fields; Arabic labels; validated; visible in school 360 | PR-2 |
| R13 | School documents | COMPLETE | `SchoolDocument` + RLS/paging + existing media upload; metadata-only DTO and authenticated `/file` download; `SCHOOL_DOCUMENT_ADDED/REMOVED`; `tests/pr2-schools.test.ts` | Attachments stored through existing media upload; metadata-only response; owner/school-admin scope; no raw storage keys | PR-2 |
| R14 | School internal notes | COMPLETE | `SchoolInternalNote` + append-only routes with manager/admin guards; author/timestamp in `SchoolInternalNote`/`school` 360; trusted author-name lookup restricted to note author ids; separate `SCHOOL_MANAGE` notes UI capability; `SCHOOL_NOTE_ADDED`; `tests/pr2-schools.test.ts` | Append-only internal note entries with author + timestamp; staff-only; never exposed to school students/teachers; platform-authored notes still render for school admins | PR-2 |
| R15 | School administrator replacement | COMPLETE | `School.primaryAdminMembershipId` backfill + `GET /schools/:schoolId/admin/candidates` for authorized lookup + `POST /schools/:schoolId/admin/replace`; one transaction deactivates old admin, revokes sessions, audits `SCHOOL_ADMIN_REPLACED`; `tests/pr2-schools.test.ts` | Replace primary school admin in one audited transaction; old admin deactivated or demoted; sessions revoked; school history preserved; operations can load candidates without school membership | PR-2 |

### M4 — Course execution, training groups, scheduling

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R16 | Course runs | COMPLETE | `CourseRun` + `CourseRunStatus` (`DRAFT`/`ACTIVE`/`COMPLETED`/`CANCELLED`), eight endpoints under `/schools/:schoolId/course-runs`, tenant RLS and audit; `tests/pr5-course-runs.test.ts` | Links school + course + period + status + lead instructor; RLS tenant-owned; reuses course content/licence gates | PR-5 |
| R17 | Training groups with frozen membership | COMPLETE | `CourseRunMember` with `studentId` snapshot + provenance-only `sourceClassGroupId` (no FK); class/direct/multi-class selection in one operation; `skipDuplicates` and class-wins dedupe; `tests/pr5-course-runs.test.ts` | Frozen student snapshot; selection supports whole class, individual students, and multiple classes in one operation; later class changes do not mutate run membership | PR-5 |
| R18 | Instructor assignment to runs | COMPLETE | Lead on `CourseRun.leadInstructorId`, extras on `CourseRunInstructor`; qualified-role validation; merged assignment history; `assertCourseRunForSession` gates run attribution | Lead + additional instructors per run; assignment history; only qualified roles selectable | PR-5 |
| R19 | Single-session scheduling | COMPLETE | `LiveSession.durationMinutes` (default 60, CHECK 5–480), interval-based conflict/availability checks, shared instructor qualification, `PATCH`/cancel with audit and notifications, dev flag limited to local visibility/source relaxation; `tests/pr6-scheduling.test.ts` | Explicit duration used for conflicts; no bypass in normal operation; PATCH/cancel with audit and notifications | PR-0/PR-6 |
| R20 | Bulk scheduling | COMPLETE | `POST /live/sessions/bulk` with per-row savepoints, `committed:false` and zero sessions on any failure, and one `LIVE_SESSION_BULK_CREATED` audit with `batchId`/`sessionIds` on success; `tests/pr6-scheduling.test.ts` | All-or-nothing batch with per-row errors, conflict detection for every row, one audit batch id | PR-6 |
| R21 | Attendance attributed to course execution | COMPLETE | `courseRunId` on attendance/interval rows (PR-5) plus run-level `GET`/`PATCH` attendance endpoints with `LIVE_ATTENDANCE_CORRECTED` audit; `tests/pr7-execution-results.test.ts` | Nullable `courseRunId` on attendance/interval rows; run-level attendance view and correction with audit | PR-7 |
| R22 | Pre/post assessments | COMPLETE | `Lesson.assessmentPhase` (`PRE`/`POST`) from `20261128220000_pr7_execution_results`, `/execution-results/pre-post` pairs latest graded runs from frozen snapshots; `tests/pr7-execution-results.test.ts` | `Lesson.assessmentPhase` PRE/POST; paired comparison uses snapshots; no private answer spec exposed | PR-7 |
| R23 | Historical execution results | COMPLETE | `/execution-results` flat DTO with run/group/school/course/period/phase/date filters and static role scope; quiz submit accepts validated `courseRunId`; snapshots never rewritten; `tests/pr7-execution-results.test.ts` | Filter by run, group, school, course, period; export-ready DTO; snapshots never rewritten | PR-7 |

### M5 — Contracts, subscriptions, renewals, licensing

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R24 | Minimal Contract model | COMPLETE | `Contract` model in `20261128230000_pr8_contracts`, school-owned `FORCE RLS`, one contract per issued offer, contract number sequence, attachment via existing `SchoolDocument` | `Contract` linked to school + approved offer with contract number, service scope, delivery mode, start/end dates, status, signed date, attachment reference, renewal history; additive migration + RLS | PR-8 |
| R25 | Subscription lifecycle | COMPLETE | `contract.service.ts` enforces `DRAFT`→`APPROVED`→`ACTIVE`→`EXPIRED`/`TERMINATED` with `CONTRACT_CREATED`/`CONTRACT_STATUS_CHANGED` audits; activation requires a paid invoice and active licences | Contract states draft→approved→active→expired/terminated with audited transitions; no second billing engine | PR-8 |
| R26 | Renewals and licence extensions | COMPLETE | `POST /billing/contracts/:id/renew` clones the issued offer through `createOfferTx`/`issueInvoiceTx`, links a new draft contract and new licences, and audits `CONTRACT_RENEWED`; predecessor rows are unchanged | Renewal creates linked new contract/licence rows; old rows immutable; dates and seats validated; audit + notification | PR-8 |
| R27 | Seat management | COMPLETE | `GET /billing/seats` returns licensed/used/available counts from active licences and effective assignments; existing `assertSeatAvailable` guards all seat-consuming writes; expiry persists as `EXPIRED` | Licensed/used/available view; over-seat writes blocked; expiry persisted as `EXPIRED`; no seat table | PR-0/PR-8 |

### M6 — Financial administration

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R28 | Invoices | COMPLETE | `POST /billing/invoices` accepts `status: DRAFT\|AWAITING_TRANSFER`; `POST /billing/invoices/:id/publish` and `/void` (reason, blocked once `paidAmountHalalas > 0`); PDF shows discount/void metadata and stays tenant-scoped; `INVOICE_DRAFT_CREATED`/`INVOICE_PUBLISHED`/`INVOICE_VOIDED` audits | Void/cancel path with reason; `DRAFT`/`VOID` reachable; PDF remains RLS-scoped | PR-9 |
| R29 | Payments | COMPLETE | Manual `Installment` records remain manual, now with optional `dueAt`/`evidenceDocumentId`; only `NONE`/`APPROVED` rows count as paid, evidence-backed `PENDING` rows never activate licences; no accounting engine | Payment records remain manual; evidence and approval added per R31; no accounting engine | PR-9 |
| R30 | Balances and school statements | COMPLETE | `GET /billing/statements` and `/statements/export.csv` with optional `from`/`to` and mandatory `schoolId` for finance; chronological invoice/discount/payment/void entries with running balances, Arabic SAR formatting, UTF-8 BOM CSV and tenant scope | Chronological statement: invoices, instalments, discounts, running balance; tenant-scoped; Arabic SAR formatting | PR-9 |
| R31 | Payment evidence and approval | COMPLETE | `POST /billing/invoices/:id/evidence` reuses `schoolDocumentUpload`/`createSchoolDocument`/`requireActiveSchoolForWrite` with the tenant derived from the invoice; evidence rows start `PENDING`; `POST /billing/installments/:id/approve`/`reject` by `FINANCE_MANAGE`, with `PAYMENT_APPROVED`/`PAYMENT_REJECTED` audits and a licence gate until approval | Evidence attachment via existing upload path; approval by finance role; pending evidence cannot activate licences; audit approval | PR-9 |
| R32 | Discounts | COMPLETE | Offer accepts `discountHalalas` or `discountBasisPoints` (0–10000, mutually exclusive) plus `discountReason`; integer-halala helper recomputes VAT from the discounted amount, invoice copies amount/basis points/reason for self-contained PDF/statements, and offer/invoice audits carry discount metadata including renewals | Discount amount/percent on offer/contract with VAT recomputed by existing halala helpers; audited; no silent totals | PR-9 |
| R33 | Installment due dates | COMPLETE | Additive nullable `Installment.dueAt`; scheduler scans `PENDING` rows for due-soon and overdue windows and emits `INSTALLMENT_DUE` notices deduped by `dueAt` (not `receivedAt`); no grace period | Additive nullable `dueAt`; scheduler notifies due/overdue using existing windows; late state does not grant grace | PR-9 |
| R34 | Financial records/history | COMPLETE | Draft/publish/void, payment recording, approval and rejection all write `AuditLog` (`INVOICE_*`, `PAYMENT_*`, `LICENSES_ACTIVATED`); statement is derived from immutable invoice/installment rows; two additive migrations only, no in-place rewrite or ledger engine | All status/payment changes audited; statement derived from immutable rows; no in-place rewrite of history | PR-9 |

### M7 — Student and class administration, bulk operations

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R35 | Student administration | COMPLETE | `PATCH .../members/:membershipId/status` and `/role`; deactivation revokes sessions and blocks `student-login`, role change is limited to `STUDENT` ↔ `SCHOOL_TEACHER` with student-code lifecycle and seat re-check; `STUDENT_STATUS_CHANGED`/`MEMBER_ROLE_CHANGED`; `tests/pr3-students-classes.test.ts` | Student deactivation and role changes; access revoked while history remains; audit | PR-3 |
| R36 | Class administration | COMPLETE | Class CRUD/search/pagination/audit (`members.routes.ts:37-79`) | Keep existing behaviour and delete guards | — |
| R37 | Bulk operations | COMPLETE | CSV class column resolved and seat-checked in PR-0; `POST .../members/bulk` with `dryRun`, one transaction per row and explicit `results`; `tests/pr3-students-classes.test.ts` | CSV class column honoured; bulk update/move/deactivate with per-row results and preflight; no partial silent failure | PR-0/PR-3 |
| R38 | Student promotion | COMPLETE | `POST .../members/promote` is atomic, re-checks target-class seats, rejects inactive/unknown students, snapshots `academicPeriod`/`promotedAt` and audits `STUDENTS_PROMOTED`; `tests/pr3-students-classes.test.ts` | Promote selected students between classes/grades in one audited operation; historical membership preserved; seat re-check | PR-3 |
| R39 | Class promotion | COMPLETE | `POST .../classes/:classId/promote` keeps class `id`, snapshots previous name/grade on class and active students, audits `CLASS_PROMOTED`, leaves assignments attached; `tests/pr3-students-classes.test.ts` | Promote a class to a new grade/name for a period; students keep history; run membership unaffected | PR-3 |

### M8 — Targeted announcements and notifications

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R40 | Immediate announcements | COMPLETE | `POST /announcements` creates one `Announcement` and calls existing `notifyUsers` with `MESSAGE_NEW`; `tests/pr10-announcements.test.ts` | Composer sends immediately via existing `notifyUsers`/`notifySchoolRoles`; one canonical `Announcement` record | PR-10 |
| R41 | Scheduled announcements | COMPLETE | `scanNotificationWindows()` claims `Announcement.scheduledAt` with a conditional status update and retries stale `SENDING`; cancellation is `SCHEDULED`-only; repeat scans produce no duplicate receipts | `scheduledAt` honoured by existing scheduler; idempotent `dedupeKey`; cancellation before send; no duplicate delivery | PR-10 |
| R42 | Audience targeting and preview | COMPLETE | Shared `resolveRecipients` powers `POST /announcements/preview` and delivery; owner/school-admin guards scope platform/school/class/run audiences | Target by platform/school/role/class/run; preview count and sample before send; tenant isolation enforced | PR-10 |
| R43 | Announcement history | COMPLETE | `GET /announcements` and `GET /announcements/:id` with author/audience/schedule/status/stats; `PATCH`, cancel and delete reject sent content | Owner/admin list with author, audience, schedule, status, edit/delete constraints; delivered snapshots immutable | PR-10 |
| R44 | Delivery and read tracking | COMPLETE | `Notification.announcementId` receipts with `dedupeKey`, `readAt`, and `groupBy` stats; no delivery-log table | Per-recipient notification receipt carries `announcementId`; read receipts and delivery stats from existing rows; no delivery-log table | PR-10 |
| R45 | Notification deep links | NEEDS FIX | `sessionId` in payload (`types.ts:62`) dropped by `deepLink.ts:4-12` and `App.tsx:263-299` | Session route hint opens live session detail; unknown hints fall back safely | **PR-0** |

### M9 — Administrative audit logs and operational monitoring

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R46 | Audit-log interface | COMPLETE | `GET /audit` reads all 33+ `writeAudit` sites with date/actor/action/target/school filters and pagination; owner sees all, school admin is scoped server-side; `metadata` passes a scalar allowlist | Search/paginate by date, actor, action, target, school; owner sees all, school admin own school; metadata redacted | PR-11 |
| R47 | Operational monitoring | COMPLETE | `/health` runs `SELECT 1` and returns 503/degraded on failure without echoing errors; owner-only `GET /monitoring` exposes counts and config interval from existing rows | DB readiness check; no secrets; scheduler/recovery status visible | PR-11 |
| R48 | Administrative exports | COMPLETE | Four `/exports/*.csv` routes reuse `listStaff`/`listSchools`/`listMembers`/`listClasses` with the same guards and filters; shared `utils/csv.ts`; each export writes `ADMIN_EXPORTED` | CSV export for staff/students/classes/schools with same filters and permissions; Arabic headers, Latin numerals; audit export | PR-11 |

### M10 — Reporting, analytics, and educational outcomes (FINAL PHASE)

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R49 | Student report | COMPLETE | `GET /reports/students` joins existing `Progress`, `AttemptRun` and `LiveAttendance` rows; school/class/run/student filters and CSV export | Filter by school/class/run; completion, results, attendance; export-ready | PR-12 |
| R50 | School report | COMPLETE | `GET /reports/schools` aggregates members, classes, runs, sessions, invoices, licences and contracts from existing rows | School-level operational/financial/licensing summary; tenant-scoped | PR-12 |
| R51 | Class report | COMPLETE | `GET /reports/classes` reads promotion snapshots and resolves outcomes through frozen `CourseRunMember` provenance | Class performance and promotion history; frozen group membership respected | PR-12 |
| R52 | Course report | COMPLETE | `GET /reports/courses` summarises runs, learners, progress and graded results without reading answer payloads | Run/cohort completion and outcomes from `AttemptRun` snapshots | PR-12 |
| R53 | Instructor report | COMPLETE | `GET /reports/instructors` uses session ownership plus lead/additional run assignments | Sessions, attendance, workload, results by instructor assignment | PR-12 |
| R54 | Session report | COMPLETE | `GET /reports/sessions` exposes attendance, launches, scores and `hasRecording` only | Attendance, activities, recording status by session/run | PR-12 |
| R55 | Activity report | COMPLETE | `GET /reports/activities` reads only title/kind/question count from `definitionSnapshot` and groups by frozen `lessonId` plus kind/mode; answer snapshots never leave the service | Activity/kind outcomes from immutable snapshots; answer specs hidden | PR-12 |
| R56 | Group report | COMPLETE | `GET /reports/groups` uses `CourseRunMember` pairs and provenance-only `sourceClassGroupId` | Training-group outcomes using `CourseRunMember` frozen membership | PR-12 |
| R57 | Financial report | COMPLETE | `GET /reports/financial` reads invoices, halala totals and approved instalments; no statements are rewritten | Invoices, payments, discounts, balances, statements from existing records | PR-12 |
| R58 | Licensing report | COMPLETE | `GET /reports/licensing` reads licences, seat counts and contract/renewal metadata; `assignedSeats` reuses `listEffectiveStudentIds` keyed by `(schoolId, courseId)`; no mutable-only status claims | Contract/seat/renewal/expiry history; accurate effective seats; no mutable-only status claims | PR-12 |
| R59 | Reporting dashboards | COMPLETE | Arabic RTL «التقارير» tab with kind/school/date filters, metadata-driven table and CSV download; no new schema or permission | One clear question per dashboard; RTL and Latin numerals; no Phase 5 work before PR-11 approval | PR-12 |

### Cross-cutting security and engineering prerequisites

| ID | Requirement | Status | Evidence / gap | Acceptance criteria (concise) | PR |
|---|---|---|---|---|---|
| R60 | Development-mode tenant bypass | NEEDS FIX | `live.service.ts:63-98,186-230` opens all sessions to any signed-in user in development | Relaxations require explicit `ALIF_DEV_OPEN_LIVE=true` **and** `NODE_ENV=development`; never enable platform DB context for non-owners; tests prove tenant scoping | **PR-0** |
| R61 | Stale global role | NEEDS FIX | `auth.ts:45-66` refreshes school role only | Covered by R03 | **PR-0** |
| R62 | Push-token ownership | NEEDS FIX | `notification.service.ts:216-237` upsert by token alone reassigns another user's token | Token scoped by `(userId, token)`; reassignment attempt `403`; owner can re-register; RLS context used | **PR-0** |
| R63 | School-role DB context | NEEDS FIX | `DbContext.schoolRole` declared but never set (`db.ts:17,30-32`) | `app.current_school_role` set transaction-locally and helper exposed; no behavioural policy change until PR-1 matrix exists | **PR-0** |
| R64 | Excessive `withSystem` usage | NEEDS FIX | 137 call sites; write paths bypass RLS | User-facing push registration and tenant-owned reads use scoped context; documented rule: `withSystem` only for auth bootstrap, seed, signed webhook, scheduler/system jobs | **PR-0** |
| R65 | RLS coverage for tenant-owned records | NEEDS FIX | `CourseCategory`, `CourseCategoryLink`, `LiveRecordingEvent` have no RLS; catalog globally shared; webhook ledger system-owned | Catalog: authenticated read + platform-only write; ledger: platform-only; every new tenant-owned table gets `FORCE RLS` + `tenant_isolation`; existing policies unchanged | **PR-0** |
| R66 | CSV class assignment | NEEDS FIX | `className` parsed and ignored | Resolved per row against school classes; unknown class reported per row; default class used when omitted; seat check per resolved class | **PR-0** |
| R67 | License status consistency | COMPLETE | Scheduler persists `EXPIRED` atomically with a retryable outbox row (PR-0); PR-8 applies the same bounded write to `Contract.EXPIRED` | Scheduler persists `EXPIRED` atomically with a retryable notification outbox row; stable dedupe keeps retries idempotent; access logic unchanged | **PR-0 / PR-8** |
| R68 | Migration ordering conventions | NEEDS FIX | Duplicate prefixes at `20261125120000` and `20261127000000` | New migrations use unique UTC timestamp prefixes; automated test rejects duplicate prefixes; existing applied migrations are never renamed | **PR-0** |
| R69 | Additive migrations and history preservation | COMPLETE / monitored | Most migrations additive; historical exceptions documented | All new migrations additive; no row deletion or destructive FK rewrites; snapshots preserved | All PRs |
| R70 | Arabic RTL and fixed branding | COMPLETE | `index.html:2,7`, status registry, Latin numerals, fixed brand tokens | Every new screen uses shared status labels, RTL layout, Latin numerals; no theme/white-label config | All PRs |
| R71 | No internal IDs or technical configuration exposed | PARTIAL | Keys/tokens stripped from DTOs; bare UUIDs in some UI text | New DTOs expose only navigation-safe IDs; no keys, tokens, VAPID private key, or config values; technical details stay behind diagnostic disclosure | All PRs |
| R72 | Regression tests and docs | PARTIAL | 294 server tests pass after PR-4 review fixes; no frontend test runner; docs updated for PR-0/PR-1/PR-2/PR-3/PR-4 | Every PR adds server regression tests for its requirements and updates `docs/API.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md` where behaviour changes | All PRs |

---

## 3. Ownership and access rules by model (PR-0 decision record)

| Model group | Owner | Read | Write | Decision |
|---|---|---|---|---|
| School-owned records (`SchoolMembership`, `ClassGroup`, `Invoice`, `Installment`, `License`, `Assignment`, `LiveSession`, attendance, attempts, audit, future `CourseRun`/`CourseRunMember`/`Contract`) | School | Platform or matching `schoolId` via RLS | Matching `schoolId` via RLS + app guards | Existing `tenant_isolation` policy is correct; new tables must adopt it |
| Global course library (`Course`, `Module`, `Lesson`, `Question`, attachments) | Platform | Any authenticated user; private answer specs stripped by API | Platform only | Existing `library_read`/`library_write` retained |
| Global catalog (`CourseCategory`, `CourseCategoryLink`) | Platform | Any authenticated user (needed by catalogue) | Platform only | **Add RLS in PR-0** mirroring library read/write; do not tenant-scope a shared taxonomy |
| User-owned notifications/push subscriptions (`Notification`, `PushSubscription`) | User | Owner or platform | Owner or platform | Owner-based policy retained; ownership regression fixed in code |
| System webhook ledger (`LiveRecordingEvent`) | System | Platform context only | Platform context only | **Add RLS in PR-0** with platform-only policy; no `schoolId` is added because the ledger is global and keyed by `eventKey` |
| Cross-school live visibility | School + explicit sharing list | Owner, instructor, listed schools | School admin/instructor/owner | Existing `live_shared_read` + `live_instructor_read` retained; development bypass removed from normal operation |
| Global staff identity (`User`, `UserRole`) | Platform/self | Self, same-school members, platform; `UserRole` read policy mirrors `user_read` (platform/self/same-school) | Platform only; `UserRole` write policy mirrors `user_write`, and PR-1 staff routes intentionally run under `withSystem` after app-level permission checks | Existing `user_read`/`user_write` retained; PR-1 `UserRole` links are the source of truth while scalar `User.globalRole` stays a compatibility primary role; non-owner platform roles never get `isPlatform` RLS bypass |
| School documents and internal notes (PR-2) | School | `app_is_platform()` or matching school via RLS; app guards limit documents to owner/school admin and notes to owner/`SCHOOL_MANAGE`/school admin | `app_is_platform()` only in RLS, reached through `withSystem` after route guards; notes append-only; author names resolved only from ids read from that school's notes; candidate lookup authorized per route | No storage key in DTOs; metadata and audit history stay in the tenant; teachers and students cannot read notes; platform-authored notes remain readable by school admins |

---

## 4. Minimal schema deltas by PR (all additive)

| PR | Change | Note |
|---|---|---|
| PR-0 | `app_current_school_role()` helper; RLS on 3 catalog/ledger tables; `LiveSession` dev gate is config-only (no schema) | No schema data changes; no `Lesson` or billing columns |
| PR-1 | `20261128160000_pr1_staff_roles`: `UserRole` join table (unique `(userId, role)`, RLS mirroring `user_read`/`user_write`, backfill from non-`NONE` scalar roles), nullable `User.staffDeactivatedAt`, and three appended `GlobalRole` values | No permission tables; static matrix in `server/src/utils/permissions.ts`; scalar `User.globalRole` retained as compatibility primary role |
| PR-2 | School contact columns; document + internal-note storage using existing media/JSON where possible | Attachments reuse media upload; no white-label fields |
| PR-3 | `20261128180000_pr3_students_classes`: transition snapshots on `SchoolMembership` and `ClassGroup` (`statusReason`, `deactivatedAt`, `previousRole`, `roleChangedAt`, `previousClassGroupId`, `previousGrade`, `academicPeriod`, `promotedAt`); `Installment.dueAt` is PR-9 | Additive columns only; reuse `MembershipStatus` and `ClassGroup.grade`; full chain stays in `AuditLog` |
| PR-4 | `20261128190000_pr4_instructor_context`: `instructorSpecializations` (`TEXT[]`), `instructorAvailability` (`JSONB`), `instructorBlackoutDates` (`TEXT[]`) on `User`; `20261128193000_pr4_former_instructor_marker`: `instructorDeactivatedAt` backfilled from deactivation audits | 360 and assignment history computed from existing `LiveSession`/`LiveAttendance`/`AttemptRun`/`AuditLog` records; full scope for aggregates, 50-item cap for the recent list only; no `CourseRun` or `CourseRunGroup` |
| PR-5 | `20261128200000_pr5_course_runs`: `CourseRunStatus`; `CourseRun`, `CourseRunMember` (frozen `studentId` + provenance-only `sourceClassGroupId`), `CourseRunInstructor` (additional only); nullable `courseRunId` on `LiveSession`, `AttemptRun`, `LessonCompletion`, `Progress`, `LiveAttendance`, `LiveAttendanceInterval` with `ON DELETE SET NULL` and indexes | `CourseRunGroup` explicitly rejected; no permission tables, no new static permissions; additive migration only |
| PR-6 | `20261128210000_pr6_scheduling`: `LiveSession.durationMinutes` (integer, not null, default 60, CHECK 5–480) | Additive only; old sessions keep a 60-minute reservation; no permission or run-model changes |
| PR-7 | `20261128220000_pr7_execution_results`: `AssessmentPhase` enum (`PRE`/`POST`) and nullable `Lesson.assessmentPhase` | Reuse `AttemptRun` snapshots; no report tables, no permission changes, no snapshot rewrites |
| PR-8 | `20261128230000_pr8_contracts`: `ContractStatus`, `Contract` (school + approved offer + unique number + one renewal per contract + optional `SchoolDocument` attachment), nullable `License.contractId`, `CONTRACT_RENEWED`/`CONTRACT_EXPIRED` notification types; `FORCE RLS` with tenant read and platform-only write | Reuse offer/invoice/installment/licence engine; attachment is an existing uploaded school document; no seat table, permission table, or second billing lifecycle |
| PR-9 | `20261129000000_pr9_finance`: `SubscriptionOffer.discountHalalas` (default 0), `discountBasisPoints`, `discountReason`; `Invoice.discountHalalas` (default 0), `discountBasisPoints`, `voidedAt`, `voidedById`, `voidReason`; enum `PaymentApprovalStatus` (`NONE`/`PENDING`/`APPROVED`/`REJECTED`), `Installment.dueAt`, `evidenceDocumentId`, `approvalStatus` (default `NONE`), `approvedById`, `approvedAt`, `rejectionReason` plus `(schoolId, dueAt)`/`(schoolId, approvalStatus)` indexes. `20261129001000_pr9_invoice_discount_reason`: `Invoice.discountReason` | All columns additive/nullable or defaulted; no history rewrite, table creation, permission table or ledger engine |
| PR-10 | `20261129002000_pr10_announcements`: `AnnouncementAudience`/`AnnouncementStatus`, `Announcement` (author snapshot, school, title/body, audience fields, schedule/send/cancel timestamps), nullable `Notification.announcementId` with index and `SET NULL` FK; tenant RLS | No `Notification.scheduledAt` (scheduler reuses `Announcement.scheduledAt`); no delivery-log table; receipt = `Notification`; no permission/table engine added |
| PR-11/12 | No schema changes | Reports read existing immutable records |

---

## 5. Dependency-aware PR backlog (updated)

| PR | Phase | Depends on | Scope | Exit gate |
|---|---|---|---|---|
| **PR-0 — Security prerequisites** | 0 | — | R03, R19 (dev part), R37 (CSV part), R45, R60–R68, R72 docs/tests | All 10 named security items fixed; regression tests green; docs updated; **review record in §6; PR-1 follows it** |
| PR-1 — Staff roles and permission matrix | 1 | PR-0 | R01–R04; static matrix; multi-role | **Implemented on `pr-1-staff-roles`:** role changes immediate and audited, non-owner denied; see §7 |
| PR-2 — School lifecycle and details | 1 | PR-1 | R11–R15 | Lifecycle, contact, documents, notes, admin replacement |
| PR-3 — Students/classes/bulk/promotion | 1 | PR-0, PR-2 | R35, R37–R39 | **Implemented on `pr-3-students-classes-bulk-promotion`, pending review:** CSV class (PR-0) plus status/role changes, per-row bulk with dry-run, atomic student promotion and in-place class promotion; snapshots, audits and `tests/pr3-students-classes.test.ts` |
| PR-4 — Instructor management, 360, specializations, availability, assignments | 1 | PR-1 | R05–R09 | **Implemented on `pr-4-instructor-management`, pending review:** instructor directory + 360 + assignment history, specializations and availability checks; see §8 |
| PR-5 — Course runs and training groups | 2 | PR-1, PR-3, PR-4 | R16–R18 | **Implemented on `pr-5-course-runs`, pending review:** frozen membership from classes/individuals/multiple classes, run-level instructors, run attribution on live history; see §9 |
| PR-6 — Scheduling and bulk scheduling | 2 | PR-5 | R19–R20 | **Implemented on `pr-6-scheduling`, pending review:** explicit duration used for conflicts and whole-interval availability, reschedule/cancel with audit and notifications, atomic bulk with per-row errors and one batch audit id; see §10 |
| PR-7 — Attendance, assessments, results | 2 | PR-5, PR-6 | R21–R23 | **Implemented on `pr-7-attendance-results`, pending review:** run-level attendance view and audited correction, `Lesson.assessmentPhase` PRE/POST with latest-run snapshot pairing, flat historical results with run/group/school/course/period filters; `tests/pr7-execution-results.test.ts` |
| PR-8 — Contracts, renewals, seats | 3 | PR-2 | R24–R27, R67 | **Implemented on `pr-8-contracts-renewals`, review fixes applied and awaiting re-review on PR #9:** audited contract lifecycle, immutable renewal chain through the existing invoice engine, `/billing/seats` view, and scheduler-persisted contract expiry with retryable, API-visible notices; `tests/pr8-contracts.test.ts` |
| PR-9 — Finance, evidence, discounts, statements, exports | 3 | PR-8 | R28–R34 | **Implemented on `pr-9-finance`:** two additive migrations, draft/publish/void lifecycle, VAT-correct discounts copied to invoices, tenant-derived evidence with finance approval/licence gate, due/overdue notices, tenant-scoped statements and UTF-8 BOM CSV export; `tests/pr9-finance.test.ts` |
| PR-10 — Targeted announcements | 4 | PR-1, PR-3, PR-5 | R40–R44 | **Implemented on `pr-10-announcements`:** canonical announcement with immediate/scheduled fanout, idempotent scheduler claim/retry, audienced preview and tenant isolation, history/edit/cancel constraints, receipt-backed delivery/read stats; `tests/pr10-announcements.test.ts` |
| PR-11 — Audit interface, monitoring, admin exports | 4 | PR-1…PR-10 stable | R46–R48 | **Implemented on `pr-11-admin-ops`, open for review:** filtered tenant-scoped audit with redacted metadata, DB readiness and owner-only diagnostics, four reusable audited CSV exports; `tests/pr11-admin-ops.test.ts` |
| PR-12 — Reporting dashboards | 5 (FINAL) | PR-11 reviewed + explicit go-ahead | R49–R59 | Ten reports + dashboards, RTL, exports, no Phase 5 before approval |

**Critical path:** PR-0 → PR-1 → (PR-2/PR-4 parallel) → PR-3 → PR-5 → PR-6 → PR-7 → PR-8 → PR-9 → PR-10 → PR-11 → PR-12.

---

## 6. PR-0 verification results

**Status:** PR-0 implemented and verified on 2026-11-28; opened against `main` and awaiting independent review. PR-1 has since been implemented on branch `pr-1-staff-roles` (server, admin-web, mobile types and docs); its docs/mobile slice is recorded in §7. Later PRs remain blocked until PR-0 and PR-1 are reviewed and explicitly accepted.

### 6.1 Changes delivered

| Item | Change |
|---|---|
| R03 / R61 | `server/src/middleware/auth.ts` re-reads `globalRole` and the active school role from the DB on every authenticated request; a stale token can no longer carry an old platform role. |
| R60 / R64 | `server/src/env.ts` adds `ALIF_DEV_OPEN_LIVE` and `isDevLiveOpen` (requires `NODE_ENV=development` **and** the flag). `live.service.ts` replaces the generic dev bypass with that gate; `liveDbContext()` no longer widens DB context to platform for non-owners. |
| R63 | `server/src/db.ts` sets transaction-local `app.current_school_role`; `20261128140000_pr0_security_hardening` exposes `app_current_school_role()`. No RLS policy references it yet. |
| R62 / R64 | `notification.service.ts` scopes push-token registration to `withDb(ctx)` with a scoped read → update-or-create path; another user's token hits the unique constraint and is mapped to `403` with no system-context probe or ownership transfer. Revocation hard-deletes the caller-owned row so the next account on the same device can register the token; `admin-web` logout now calls that owner-authenticated revocation before revoking the refresh session, so account switching in one browser does not strand the subscription. |
| R66 | `members.service.ts` resolves each CSV class name against that school's classes, reports unknown classes per row, uses `defaultClassId` only when the name is omitted, and seat-checks the resolved class. |
| R67 | `notification.scheduler.ts` persists `LicenseStatus.EXPIRED` and a `NotificationOutbox` work item in one transaction, repeating the `status: ACTIVE` and `expiresAt <= now` bounds in the write so a renewal/extension cannot be overwritten. The next scan inserts canonical `Notification` rows before deleting the job; a crash between those steps is retried idempotently through the stable `dedupeKey`. The outbox is a retry queue, not a delivery log. |
| R45 | `admin-web/src/notifications/deepLink.ts` and `App.tsx` open the live-session detail from `route.sessionId`; unknown hints fall back safely. |
| R65 / R68 | Migration adds `catalog_read`/`catalog_write` to `CourseCategory`/`CourseCategoryLink` and `live_recording_event_system` to `LiveRecordingEvent` (new unique prefix `20261128140000`). `tests/migration-order.test.ts` rejects new duplicate prefixes and grandfathers the two already-applied legacy prefixes. |
| R72 | `tests/pr0-security.test.ts` (13 tests, including outbox commit/drain/retry and renewal cases) and `tests/migration-order.test.ts` (2 tests); `docs/API.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md`, and this document updated. |
| R64 / R68 review | `withSystem` remains limited to the auth bootstrap, signed webhook, scheduler and trusted admin imports. Live reads stay scoped under `withDb(liveDbContext(auth))`; shared course/library access is unchanged; push registration/revocation is owner-scoped. |
| R69 review | `requireAuth` performs one `withSystem` transaction with three indexed look-up paths (user PK, refresh-session PK, `(userId, schoolId)` membership unique index); no per-record role query or new N+1 was introduced. |

### 6.2 Commands and actual results

All DB commands used the isolated test instance on port 5433 with explicit URLs; the default `alif` database on 5432 and `infra_postgres_data` were not touched.

| Command | Result |
|---|---|
| `npm run typecheck` (`server/`) | Passed after the final hardening edits. |
| `npx prisma migrate deploy` (explicit 5433 URLs) | 29 migrations deployed. Applied this run: `20261125120000_livekit_migration`, `20261128000000_assessment_runs`, `20261128010000_activity_definitions`, `20261128020000_live_activities`, `20261128030000_activity_hardening`, `20261128031500_activity_hardening_backfill`, `20261128140000_pr0_security_hardening`, `20261128150000_notification_outbox`. |
| `npx prisma migrate status` (explicit 5433 URLs) | `29 migrations found`; `Database schema is up to date!` |
| `npx vitest run tests/pr0-security.test.ts tests/migration-order.test.ts` | **2 files passed, 15 tests passed.** |
| `npx vitest run tests/pr0-security.test.ts tests/notifications.test.ts` | **2 files passed, 23 tests passed** (includes the outbox drain/retry assertions and existing notification fanout tests). |
| `npm test` (`server/`, isolated DB env, WinGet FFmpeg directory added to `PATH`) | **33 files passed, 259 tests passed, 0 failed, 0 skipped.** `tests/recording-media.test.ts` now passes. |
| FFmpeg check | `ffmpeg` and `ffprobe` 9.1-full_build-www.gyan.dev exist at `C:\Users\Mohamed\AppData\Local\Microsoft\WinGet\Links\`, but that directory is not on the default shell `PATH`. Verification prefixed `PATH` with it; no `LIVE_RECORDING_FFMPEG_PATH`/`LIVE_RECORDING_FFPROBE_PATH` overrides were kept because a config-default test asserts the bare `ffmpeg`/`ffprobe` values. An override run caused only that default-value assertion to fail; the clean PATH-only rerun above passed. |
| `npm run typecheck` (`mobile/`) | Passed. |
| `npm run typecheck && npm run build` (`admin-web/`) | Passed; Vite emits the pre-existing chunk-size warning (>500 kB). |
| `npm run lint` (`server/`) | Could not run: `eslint` is not recognized. Investigation: `server/package.json` defines `lint: eslint . --ext .ts`, but `eslint` is absent from `server/devDependencies`, `npm ls eslint --all` is empty, no `.eslintrc*`/`eslint.config.*` exists in the repo or `server/`, and no root `package.json` provides it. Pre-existing setup gap; intentionally not fixed in PR-0 to avoid a broad tooling/formatting refactor. |

### 6.3 PR-0 review gates (prerequisites for PR-1)

- Confirm the dev gate is acceptable: local live relaxation now requires both `NODE_ENV=development` and `ALIF_DEV_OPEN_LIVE=true`, and never widens DB context for non-owners.
- Confirm `app.current_school_role` stays unused by RLS; PR-1 added the static matrix in application code but did not change any RLS policy to reference it.
- Confirm `withSystem` remains the exception, not the default, for user-facing reads and writes.
- Confirm the expiry outbox is acceptable: the licence transition and notification work commit together, `Notification` remains the canonical user inbox, and retries are idempotent via the stable dedupe key.
- Confirm the push-token lifecycle is acceptable: registration keeps ownership, revocation releases the device token, and the next account can register it only after the owner revokes it.
- Confirm FFmpeg must be installed and discoverable on the API/media worker; in this environment the WinGet install needs an explicit `PATH` entry, which is a deployment/environment requirement, not a code failure.
- Confirm the pre-existing `TODO.md` DRM note is still unmodified and excluded from this PR.

---

## 7. PR-1 implementation notes (staff roles)

**Status:** Implemented on branch `pr-1-staff-roles`; R01–R04 are COMPLETE in §2. This section records the implemented PR-1 behaviour; the server and admin-web verification runs are owned by the parent PR, while the docs/mobile slice below only ran the mobile typecheck.

| Item | Implemented evidence |
|---|---|
| R01 roles + matrix | `20261128160000_pr1_staff_roles` appends three enum values, adds `UserRole` with unique `(userId, role)` and RLS mirroring `user_read`/`user_write`, and backfills existing non-`NONE` scalar roles. Five assignable roles; `NONE` is a placeholder only. One static deny-by-default matrix in `server/src/utils/permissions.ts`: owner/operations receive `STAFF_READ/CREATE/UPDATE/DEACTIVATE`, content manager/finance/instructor/NONE receive none. No permission tables or dynamic RBAC engine. |
| R02 staff endpoints | `server/src/modules/staff/` mounted under `/api/v1/staff`: paginated `GET /staff` with `q`, `role`, `status=ACTIVE|INACTIVE`; `POST /staff`; `PATCH /staff/:userId`; `POST /staff/:userId/deactivate`. Every route uses `requirePlatformPermission`, staff work through `withSystem`, and responses never include password hashes or tokens. Owner-only guards cover owner-role assignment/removal; self-deactivation and removing one's own owner role are rejected. |
| R03 fresh roles | `requireAuth` re-reads scalar role, `UserRole` links, and school role every request. `/auth/me` and `/auth/profile` expose `globalRoles` plus computed `permissions`; access tokens also carry `globalRoles`. `dbContext().isPlatform` remains owner-only, so non-owner platform roles never gain RLS bypass. Role changes revoke target sessions and apply on the next request. |
| R04 audit | `STAFF_CREATED`, `STAFF_UPDATED`, `STAFF_ROLES_CHANGED` (`from`/`to` role lists, no secrets), and `STAFF_DEACTIVATED`. Deactivation clears role links, sets scalar `globalRole=NONE` and `staffDeactivatedAt`, and revokes active refresh sessions. |
| Seed/docs/mobile | Seed ensures the platform owner has both the scalar role and a `UserRole` link. `docs/API.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md`, `mobile/src/api/types.ts`, and mobile Arabic role labels updated; no staff-management UI was added to mobile. |

Verification recorded for this slice: `npm run typecheck` in `mobile/` — see §7.1.

### 7.1 Commands and actual results

| Command | Result |
|---|---|
| `npm run typecheck` (`mobile/`) | Passed (exit 0; `tsc --noEmit` produced no diagnostics). No server or admin-web verification was run by this slice. |

### 7.2 Post-review fixes

| Issue found in review | Fix | Regression evidence |
| --- | --- | --- |
| Operations could send a password-only `PATCH /staff/:ownerId` and then log in as platform owner; the old guard only fired when roles changed. | Owner-target credential changes (`password` or `email`) by a non-owner are rejected with `403` regardless of `rolesChanged`, including when the current role list is resubmitted unchanged. | `tests/pr1-staff-roles.test.ts` — "rejects non-owner credential changes to an owner account, including a password-only patch". |
| Adding operations/content-manager/finance to a platform instructor raised the compatibility scalar role, hiding them from `listPlatformInstructors()` and failing the platform-source instructor check in `createSessionInTx()`. | Both consumers read `UserRole` links via `effectiveGlobalRoles`; the picker matches linked instructor/owner roles and session creation checks linked roles for the target instructor and the actor. | "keeps teaching capability when an instructor gains a higher-priority role". |
| The self-owner-removal conflict blocked every self-service role change by operations, even adding an instructor role. | The `409` check now applies only when the target's current roles include `PLATFORM_OWNER`. | "allows a non-owner to change their own roles when owner is not involved". |

| Command | Result |
| --- | --- |
| `npm run typecheck` (`server/`) | Passed. |
| `npx vitest run tests/pr1-staff-roles.test.ts tests/migration-order.test.ts` | 2 files, 11 tests passed. |
| `npm test` (full server suite, isolated DB on port 5433) | 34 files, 268 tests passed; 0 failed/skipped. |

## 8. PR-4 implementation notes (instructor management)

**Status:** Implemented on branch `pr-4-instructor-management`, pending review; R05–R08 are COMPLETE in §2 and R09 is PARTIAL for the session-level history that exists before PR-5.

| Item | Implemented evidence |
|---|---|
| R05 endpoints | `server/src/modules/instructor/` mounted under `/api/v1/instructors`: paginated directory with `q`/`specialization`/`status`, create, context update, deactivation, 360, and assignment history. Writes use the existing `STAFF_*` static matrix and shared staff create/deactivate helpers; no new permission vocabulary. |
| R06 360 + R09 history | Profile aggregates identity, assigned courses, sessions, attendance, results and audited activity from existing tables. Reads allow platform `STAFF_READ`, self, or school staff with a real related `LiveSession`; unrelated school staff and students receive `403`. Assignment history is `LiveSession.instructorId`-based and paginated with optional `schoolId`; run-level lead/additional instructors remain PR-5. |
| R07 specializations | Simple deduplicated label list on `User.instructorSpecializations`, filterable in the directory, shown in 360, and exposed in live-session `instructor.specializations` through a DTO mapping that hides the raw column name. |
| R08 availability | `instructorAvailability` UTC windows (`0=Sunday`..`6=Saturday`, `[start, end)`) and `instructorBlackoutDates` (`YYYY-MM-DD`) are validated on write and checked in `createSessionInTx`; empty windows mean unrestricted. `INSTRUCTOR_CONTEXT_UPDATED` stores `from`/`to`, and `LIVE_SESSION_CREATED` metadata now carries `instructorId`. |
| Review fixes | `instructorDeactivatedAt` plus audit backfill keeps deactivated instructors distinct from other deactivated staff in the directory and identity guard; role reassignment clears the marker. 360 aggregates cover the full authorized session set while only the recent-session card is capped at 50. |
| UI/docs | Admin gets an instructors tab, directory/context form, and 360/history detail view; mobile types plus `SessionCard` and course-detail labels now distinguish school from instructor specialization. `docs/API.md`, `docs/ARCHITECTURE.md`, and `CHANGELOG.md` updated. |

### 8.1 Commands and actual results

| Command | Result |
|---|---|
| `npx prisma generate` (`server/`) | Passed after stopping the stale local watcher that held the generated Windows engine file. |
| `npx prisma migrate deploy` with explicit isolated 5433 URLs | 34 migrations found; `20261128190000_pr4_instructor_context` and review-fix `20261128193000_pr4_former_instructor_marker` applied to both isolated databases; "All migrations have been successfully applied." |
| `npm run typecheck` (`server/`) | Passed. |
| `npx vitest run tests/pr4-instructors.test.ts tests/migration-order.test.ts` | 2 files, 15 tests passed. |
| `npm test` (full server suite, isolated DB on port 5433) | 37 files, 294 tests passed; 0 failed/skipped. |
| `npm run typecheck` and `npm run build` (`admin-web/`) | Both passed; Vite emitted only the pre-existing chunk-size warning. |
| `npm run typecheck` (`mobile/`) | Passed. |

`npm run lint` remains a pre-existing setup gap (ESLint is not installed/configured in this workspace) and was not changed by PR-4.

## 9. PR-5 implementation notes (course runs and training groups)

**Status:** Implemented on branch `pr-5-course-runs`, pending review; review findings from PR #6 are addressed in this same branch. R16–R18 and R09 are COMPLETE in §2. PR-6 onwards remains out of scope.

| Item | Implemented evidence |
|---|---|
| R16 course runs | `server/src/modules/course-runs/` mounted under `/api/v1/schools/:schoolId/course-runs`: paginated list with `q`/`courseId`/`status`/`instructorId`, detail, create, update (no course change), and member/instructor add/remove. `CourseRunStatus` is `DRAFT`/`ACTIVE`/`COMPLETED`/`CANCELLED`; all writes are audited with `COURSE_RUN_*` actions. Course `PUBLISHED` + active licence gates are enforced for non-owner creators; platform owner bypasses. |
| R17 frozen membership | `CourseRunMember` stores `studentId` with provenance-only `sourceClassGroupId` (no FK/relation); whole-class, direct-student and multi-class selection in one operation, `skipDuplicates` plus class-wins dedupe. Later class edits, promotions and deletions never mutate run membership. |
| R18 run instructors | Lead on `CourseRun.leadInstructorId`, extras on `CourseRunInstructor` only; both validated as active platform owner/instructor or active school teacher/admin; lead cannot be removed as an extra, only changed via PATCH. Run links count toward instructor related-school access and merge into `GET /instructors/:userId/assignments` as `COURSE_RUN` entries with `runRole`. |
| Attribution | Nullable `courseRunId` on six execution tables with `ON DELETE SET NULL`. Validated in `assertCourseRunForSession` at session creation (school, course, assigned instructor); copied to attendance/intervals from session rows, and to `AttemptRun`/`LessonCompletion`/`Progress` from the live session. Quiz submissions stay unattributed by design. |
| Tenancy/UI | Tenant-owned tables with `FORCE RLS` and static permission matrix unchanged; reads use `withSystem` only after route guards because User RLS hides platform instructors during relation hydration. Admin gets an Arabic RTL course-runs tab embedded in School 360, a `create-run` nav action for school admins, and merged assignment history in Instructor 360. |
| PR #6 review fixes | `courseRunsRouter` mounts after `schoolsRouter` but before `membersRouter`, with `requireSchoolManagerParamAccess`/`requireActiveSchoolForWrite` scoped to `/:schoolId/course-runs/*`, so unrelated `/schools/:schoolId` writes remain unaffected. Privileged reads use `requireSchoolManagerRead` (owner, `SCHOOL_MANAGE`, or matching-school `SCHOOL_ADMIN`); students and teachers get `403`. `GET .../eligible-instructors` is registered before `/:runId` and returns paginated `{ userId, name, source, role }` without emails from the same qualification logic as instructor assignment. Admin selection no longer depends on `STAFF_READ`/the platform instructor directory and loads all pages with `MAX_PAGE_SIZE = 100`. Regression tests cover `PLATFORM_OPERATIONS` without school membership, student read denial, eligible-instructor visibility/no-email exposure, and student-code login. |

### 9.1 Commands and actual results

| Command | Result |
|---|---|
| `npx prisma format` / `npx prisma generate` (`server/`) | Passed. |
| `npx prisma migrate deploy` with explicit isolated 5433 URLs | 35 migrations found; "No pending migrations to apply" for both `alif_platform` and `alif_platform_test`. |
| `npm run typecheck` (`server/`), `npm run typecheck` (`admin-web/`), `npm run typecheck` (`mobile/`) | All passed. |
| `npx vitest run tests/pr2-schools.test.ts tests/pr5-course-runs.test.ts tests/migration-order.test.ts` | Final targeted run after review fixes: 3 files, 21 tests passed. |
| `npm test` (full server suite, isolated DB on port 5433) | Final run after review fixes: 38 files: 37 passed, 1 failed; 302 tests passed and 2 skipped. The only failure is `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — a pre-existing environment gap (ffmpeg not installed), unrelated to PR-5. |
| `npm run build` (`admin-web/`) | Passed; Vite emitted only the pre-existing chunk-size warning. |

`npm run lint` remains a pre-existing setup gap (ESLint is not installed/configured in this workspace) and was not changed by PR-5.

## 10. PR-6 implementation notes (scheduling and bulk scheduling)

**Status:** Implemented on branch `pr-6-scheduling`, pending review. R19–R20 are COMPLETE in §2. The only schema delta is the additive `LiveSession.durationMinutes` column; no roles, permission tables, `CourseRunGroup`, or unrelated models were introduced.

| Item | Implemented evidence |
|---|---|
| R19 duration and conflicts | `LiveSession.durationMinutes` (integer, default 60, CHECK 5–480) is persisted and returned in all live DTOs. `createSessionInTx`, `updateSession` and bulk creation share `assertNoScheduleConflict`, which compares the full `[start, start + duration)` interval under the existing advisory lock and excludes the edited session itself. Back-to-back sessions are allowed; overlapping `SCHEDULED`/`LIVE` sessions for the same instructor or school return `409`. |
| R19 availability and qualification | `availabilityWindowCovers` validates the whole interval against weekly UTC windows and both spanned UTC dates against blackout dates. Instructor qualification moved into one `assertSessionInstructor` helper used by create/update/bulk: platform source requires a platform instructor/owner, school source requires an active school teacher/admin. Dev relaxation is limited to local live visibility/source tokens and no longer gates conflict, availability, qualification, or start-from-cancelled rules. |
| R19 update/cancel | `PATCH /live/sessions/:id` and `POST /live/sessions/:id/cancel` re-run authorization, delivery-mode, availability and conflict checks; ended/cancelled sessions cannot be edited, only scheduled sessions can be cancelled, and a cancelled session cannot be started. Audit actions `LIVE_SESSION_UPDATED` (`from`/`to`) and `LIVE_SESSION_CANCELLED` (optional reason) are written in the transaction; `LIVE_UPDATED`/`LIVE_CANCELLED` notifications are emitted only after commit. Omitted fields keep their stored values, so a manager can reschedule a session shared by the owner without a false `403`; only an actual `visibleSchoolIds` change is owner-only. A transaction-scoped advisory lock on the session id is taken before reading in every mutate path, with conditional status transitions as a second guard, so concurrent patches cannot lose fields and cancel/start cannot both succeed. |
| R20 atomic bulk | `POST /live/sessions/bulk` accepts 1–50 rows, attempts each in a transaction savepoint, and returns `{ committed, total, succeeded, failed, results }`. Any row failure rolls back all rows: `committed:false`, `succeeded:0`, per-row `error.code`/`message`, no audit batch and no notifications. A committed batch writes one `LIVE_SESSION_BULK_CREATED` audit with `{ batchId, count, sessionIds }` and emits `LIVE_SCHEDULED` for each session after commit. |
| Tenancy/UI/docs | Reads stay under `withDb`/RLS; all scheduling writes run through `withSystem` only after explicit checks. Admin Live page adds a duration input, reschedule and cancel actions, and a bulk modal with per-row error display; mobile/admin DTOs carry `durationMinutes`. `docs/API.md`, `docs/ARCHITECTURE.md` and `CHANGELOG.md` describe the new contracts. Regression coverage is in `tests/pr6-scheduling.test.ts` and the migration-order test. |

### 10.1 Commands and actual results

| Command | Result |
|---|---|
| `npx prisma format` / `npx prisma generate` (`server/`) | Passed. |
| `npx prisma migrate deploy` with explicit isolated 5433 URLs | 36 migrations found; "No pending migrations to apply" for both `alif_platform` and `alif_platform_test`. |
| `npm run typecheck` (`server/`), `npm run typecheck` (`admin-web/`), `npm run typecheck` (`mobile/`) | All passed. |
| `npx vitest run tests/pr6-scheduling.test.ts tests/live.test.ts tests/live-interaction.test.ts tests/pr4-instructors.test.ts tests/pr5-course-runs.test.ts tests/migration-order.test.ts` | Final after review fixes: 6 files, 64 tests passed. The nine PR-6 regression tests cover explicit duration and interval conflicts, whole-interval availability, reschedule audit/notification plus conflicting update, cancel audit/notification plus start-from-cancelled rejection, atomic bulk rollback with per-row errors, and a committed batch with one batch audit id, plus the three review fixes: preserved owner visibility for managers, serialized concurrent patches, and cancel/start mutual exclusion. Reverting only the service fix makes exactly those three tests fail. |
| `npm test` (full server suite, isolated DB on port 5433) | Final after review fixes: 39 files: 38 passed, 1 failed; 312 tests passed and 2 skipped. The only failure is `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — a pre-existing environment gap (ffmpeg not installed), unrelated to PR-6. |
| `npm run build` (`admin-web/`) | Passed; Vite emitted only the pre-existing chunk-size warning. |
| `git diff --check` | No whitespace errors. |

`npm run lint` remains a pre-existing setup gap (ESLint is not installed/configured in this workspace) and was not changed by PR-6.

## 11. PR-7 implementation notes (attendance, assessments, results)

**Status:** Implemented on branch `pr-7-attendance-results`, pending review. R21–R23 are COMPLETE in §2. The only schema delta is the additive `20261128220000_pr7_execution_results` migration: enum `AssessmentPhase` (`PRE`/`POST`) and nullable `Lesson.assessmentPhase`. No new tables, roles, permission tables, `CourseRunGroup`, or rewrites of frozen `AttemptRun` snapshots were introduced.

| Item | Implemented evidence |
|---|---|
| R21 run attendance | `GET /schools/:schoolId/course-runs/:runId/attendance` and `PATCH .../:attendanceId` read/correct only rows whose `courseRunId` and `schoolId` match the run, after the course-runs router's `requireSchoolManagerParamAccess`/`requireActiveSchoolForWrite` and per-route `requireSchoolManagerRead`/`requireSchoolManagerOrSchoolAdmin`. `run-attendance.service.ts` returns stored times plus immutable `LiveAttendanceInterval` history keyed by `(sessionId, userId)`, so a learner attending several sessions in one run never sees another session's intervals on a row; the correction response uses the same helper and stays isolated. Corrections validate `leftAt >= joinedAt`, write only `LiveAttendance.joinedAt`/`leftAt`, and audit `LIVE_ATTENDANCE_CORRECTED` with `from`/`to`, `reason`, and `courseRunId` in the same transaction. |
| R22 PRE/POST | `Lesson.assessmentPhase` is optional on lesson create/update and carried in `toPublicLesson`. `/execution-results/pre-post` pairs each learner's latest completed `GRADED` PRE and POST `AttemptRun` in the same run (or course when unattributed), reading scores and titles from frozen snapshots. A later lesson title change updates `lessonTitle` but not `snapshotTitle`; unpaired phases and non-PRE/POST runs are excluded, with a 2000-row newest-first scan cap. |
| R23 historical results | `/execution-results` returns a flat, paginated DTO (one row per `AttemptRun`) with run/group/school/course/period/phase/status/mode/date filters, ready for export. The `classGroupId` filter resolves frozen `CourseRunMember` rows and filters attempts by the matching `(courseRunId, studentId)` pairs, so a mixed run never leaks attempts from directly added students or other classes into a class report; `/execution-results/pre-post` uses the same provenance rule. `/execution-results/pre-post` shares the scope and date filters. `definitionSnapshot` supplies only `{ title, kind, questionCount }` metadata; `answerSpecSnapshot`, `answerSnapshot`, and correct answers are never selected or returned. Quiz submit accepts `courseRunId` only for a frozen `CourseRunMember` of the same school, student, and course (`403` otherwise), so old attempts stay unchanged. |
| Tenancy/scope/docs | Static scope only: platform owner or `SCHOOL_MANAGE` may read any tenant; a school admin is pinned to their own school; teachers and students get `403`, anonymous callers `401`. Reads run through `withSystem` after explicit route checks. `tests/pr7-execution-results.test.ts` covers phase persistence, run-scoped attendance and cross-school denial, audited correction plus invalid/foreign/teacher rejection, validated quiz run attribution, filter/no-leak/immutability checks, PRE/POST pairing with a later title change, and latest-attempt selection. `docs/API.md`, `docs/ARCHITECTURE.md`, and `CHANGELOG.md` describe the new contracts. |

**Review fixes (P2):** `classGroupId` originally matched any member of the run, so mixed runs leaked directly added students into class reports; it now filters attempts by the frozen membership of the attempt owner in both endpoints. Attendance intervals were grouped by `userId` alone, so a learner with several sessions in one run saw every session's intervals on each row; they are now grouped and looked up by `(sessionId, userId)`, including the correction response. Two regression tests were added for each fix. Reverting only the class-provenance condition fails exactly the two class-scoped tests; reverting only the interval key fails exactly the two session-scoped tests.

### 11.1 Commands and actual results

| Command | Result |
|---|---|
| `npx prisma format` / `npx prisma generate` (`server/`) | Passed. |
| `npx prisma migrate deploy` with explicit isolated 5433 URLs | 37 migrations found; `20261128220000_pr7_execution_results` applied successfully to both `alif_platform` and `alif_platform_test`. |
| `npm run typecheck` (`server/`), `npm run typecheck` (`admin-web/`), `npm run typecheck` (`mobile/`) | All passed. |
| `npx vitest run tests/pr7-execution-results.test.ts tests/pr5-course-runs.test.ts tests/library.test.ts tests/live-interaction.test.ts tests/migration-order.test.ts` | Final after review fixes: 5 files, 47 tests passed. |
| `npm test` (full server suite, isolated DB on port 5433) | Final after review fixes: 40 files: 39 passed, 1 failed; 322 tests passed and 2 skipped. The only failure is `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — a pre-existing environment gap (ffmpeg not installed), unrelated to PR-7. |
| `npm run build` (`admin-web/`) | Passed; Vite emitted only the pre-existing chunk-size warning. |
| `git diff --check` | No whitespace errors. |

`npm run lint` remains a pre-existing setup gap (ESLint is not installed/configured in this workspace) and was not changed by PR-7.

## 12. PR-8 implementation notes (contracts, renewals, seats)

**Status:** Implemented on branch `pr-8-contracts-renewals`; PR #9 review findings fixed and awaiting re-review. R24–R27 and the contract part of R67 are COMPLETE in §2. The only schema delta is the additive `20261128230000_pr8_contracts` migration: `ContractStatus`, `Contract`, nullable `License.contractId`, and two notification types. No permission tables, dynamic RBAC, seat table, second billing engine, or destructive rewrite of offer/invoice/licence history was introduced.

| Item | Implemented evidence |
|---|---|
| R24 contract model | `Contract` links a school to exactly one issued `SubscriptionOffer`, keeps a sequential `CNT-<year>-<number>` identifier, service scope, delivery mode, signed date, dates, optional existing `SchoolDocument` attachment, and a unique `renewedFromId` self-link. Reads are tenant-scoped through `withDb`; writes run through `withSystem` only after `requirePlatformOwner`. Storage keys are never returned. |
| R25 lifecycle | `PATCH /billing/contracts/:id/status` allows `DRAFT`→`APPROVED`→`ACTIVE`→`TERMINATED`; expiry is scheduler-only. Approval requires a signed date, activation requires a paid invoice plus all linked licences `ACTIVE`, and termination requires a reason. Every transition writes `CONTRACT_STATUS_CHANGED` with `from`/`to` metadata in the same transaction. |
| R26 renewals | `POST /billing/contracts/:id/renew` validates the date window, course provenance, and that seats still cover effective students. It clones the approved offer through the extracted `createOfferTx`/`issueInvoiceTx`, creates a new draft contract and new pending licences linked to it, audits `CONTRACT_RENEWED`, and notifies school admins plus platform owners. The predecessor contract, invoice, and licences are not mutated; one renewal per contract is enforced by a unique index. |
| R27 seats and R67 expiry | `GET /billing/seats` reports licensed, used, and available seats from active unexpired licences and effective assignments. Existing seat guards still block over-seat class/student writes. Licences attached at contract creation adopt `Contract.endDate` even when the invoice was already paid, so activation does not inherit a shorter offer period; the scheduler persists `EXPIRED` with a bounded `status`/`endDate` write and an idempotent `NotificationOutbox` item using the PR-0 pattern. The expiry notice has no notification-level `expiresAt`, so it stays visible through the notification list, since, and unread-count APIs. |
| Static permissions and docs | Contract writes stay platform-owner-only; school admins read only their tenant, other tenants get `404` on detail and empty scoped lists, and teachers/students are denied. `docs/API.md`, `docs/ARCHITECTURE.md`, and `CHANGELOG.md` describe the new endpoints and guarantees. `tests/pr8-contracts.test.ts` covers creation from an issued offer, attachment-key redaction, tenant isolation, role denial, lifecycle audits, renewal immutability, contract-dated licence activation (including paid-before-contract attachment), seat guards, and audited expiry with retry plus API-visible notices. |

### 12.1 Commands and actual results

| Command | Result |
|---|---|
| `npx prisma validate` / `npx prisma generate` (`server/`) | Passed. |
| `npx prisma migrate deploy` with explicit isolated 5433 URLs | 38 migrations found; `20261128230000_pr8_contracts` applied successfully to both `alif_platform` and `alif_platform_test`. |
| `npm run typecheck` (`server/`), `npm run typecheck` (`admin-web/`), `npm run typecheck` (`mobile/`) | All passed after adding the two contract notification types to the web/mobile unions. |
| `npx vitest run tests/pr8-contracts.test.ts tests/billing.test.ts tests/pr0-security.test.ts tests/migration-order.test.ts tests/notifications.test.ts` | 5 files, 42 tests passed after the review fixes (8 PR-8 regression tests). |
| `npm test` (full server suite, isolated DB on port 5433) | Final run after review fixes: 41 files: 40 passed, 1 failed; 331 tests passed and 2 skipped. The only failure is `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — a pre-existing environment gap (ffmpeg not installed), unrelated to PR-8. |
| `npm run build` (`admin-web/`) | Passed; Vite emitted only the pre-existing chunk-size warning. |
| `git diff --check` | No whitespace errors. |

`npm run lint` remains a pre-existing setup gap (ESLint is not installed/configured in this workspace) and was not changed by PR-8.

## 13. PR-9 implementation notes (finance administration)

**Status:** Implemented on branch `pr-9-finance`; R28–R34 are COMPLETE in §2. The schema delta is two additive migrations only: `20261129000000_pr9_finance` and `20261129001000_pr9_invoice_discount_reason`. No history rows, ledger engine, contract lifecycle permissions or existing tenant policies were rewritten.

| Item | Implemented evidence |
|---|---|
| R28 invoice lifecycle | `POST /billing/invoices` accepts `status: DRAFT\|AWAITING_TRANSFER` (default `AWAITING_TRANSFER`); drafts have `issuedAt = null`, send no issue notice and reject installments. `POST /billing/invoices/:id/publish` moves only a draft to `AWAITING_TRANSFER`, sets `issuedAt`, audits `INVOICE_PUBLISHED` and notifies after commit. `POST /billing/invoices/:id/void` requires a 1–500 character reason, rejects already-void invoices and any invoice with `paidAmountHalalas > 0`, and audits `INVOICE_VOIDED` with `from`/`reason`. PDF renders the discount line/reason and a red void banner with the reason; finance PDF access requires an explicit matching `schoolId`. |
| R29/R31 evidence and approval | `POST /billing/invoices/:id/evidence` is `multipart/form-data` with `file`; it resolves the invoice under `withSystem`, rejects `DRAFT`/`PAID`/`VOID`, derives `schoolId` from the invoice (never the client), then applies `requireActiveSchoolForWrite` and reuses `schoolDocumentUpload`/`createSchoolDocument`. Responses are metadata-only. An `Installment` with `evidenceDocumentId` must reference a document of the invoice's school and starts `PaymentApprovalStatus.PENDING`; its amount does not increment `paidAmountHalalas` or activate licences. `POST /billing/installments/:id/approve` (FINANCE_MANAGE only) rechecks the total, sets actor/time, recalculates invoice status and activates licences; `/reject` stores the reason, preserves the balance and blocks later approval. Both write `PAYMENT_APPROVED`/`PAYMENT_REJECTED` audits. |
| R32 discounts | `createOfferSchema` accepts exactly one of `discountHalalas` or `discountBasisPoints` (0–10000) with an optional reason; the amount cannot exceed the subtotal. `discountFromBasisPoints` rounds to integer halalas, `invoiceTotals` charges VAT on `subtotal - discount` with the existing integer-halala helper, and `issueInvoiceTx` copies the amount, basis points and reason to the invoice. The reason is persisted on both offer and invoice so PDFs/statements stay self-contained; audits carry discount metadata, and contract renewals copy the predecessor offer's discount and reason. |
| R30 statements | `GET /billing/statements` and `/statements/export.csv` accept optional `from`/`to` (`to > from`) and resolve the school from the explicit finance `schoolId` or the caller's scope. Entries are sorted by occurrence, invoice/discount/payment/void sequence and id; they expose Arabic descriptions, integer halalas, SAR strings, running balances, `effective` and `status`. Draft, void, pending and rejected rows remain visible but non-effective. The CSV has Arabic headers, a UTF-8 BOM, CRLF rows and formula-injection escaping. |
| R33 due notices | Scheduler scans `PENDING` installments with `dueAt` in the next day or the previous day and emits `INSTALLMENT_DUE` for school admins with Arabic due-soon/overdue titles. `dedupeKey` is `installment:<id>:due\|overdue:<dueAt>`, so repeated scans do not duplicate notices and `receivedAt` changes do not regenerate them. |
| Static permissions and scope | `FINANCE_MANAGE` is granted only to `PLATFORM_OWNER` and `PLATFORM_FINANCE` in the code-level matrix. Every finance write route uses `requirePlatformPermission('FINANCE_MANAGE')` after `requireAuth`; contract lifecycle writes stay `requirePlatformOwner`. Invoice/contract/seat/license reads and invoice detail/PDF require an explicit `schoolId` from finance staff (`400` when missing, `404` for a mismatched tenant); owner and school scopes are unchanged. `GET /billing/school-options` gives finance staff a minimal `{ id, name }` tenant picker without granting `SCHOOL_MANAGE`, and is denied for other platform roles. `admin-web` exposes the billing tab/create-invoice action to `FINANCE_MANAGE`, requires a school selection before loading scoped data, and adds discount, draft/publish/void, evidence, approval/rejection, statement and CSV controls in Arabic RTL. `tests/pr9-finance.test.ts` covers discount/VAT/audit, draft/publish/void/PDF, evidence approval and license gate, rejection, cross-school evidence and non-finance denials, explicit read scope, the school-options guard and statement isolation, CSV isolation, and stable due/overdue notices. |

**Review follow-ups on the same branch:** `publishDraftInvoice` now returns the complete `getInvoice` DTO (including `installments` and `school`) so the billing modal cannot crash after replacing its selection. Recording a payment, deciding an approval/rejection and voiding an invoice take the same invoice-keyed PostgreSQL advisory transaction lock, and the decision re-reads the instalment after locking, so concurrent finance writes cannot both pass the overpayment check. Date-filtered statements accumulate effective entries before `from` into `openingBalanceHalalas`/`openingBalanceSar`, then filter displayed rows while carrying that balance into running balances and `outstandingHalalas`. Finance reviewers can inspect receipts through `GET /billing/invoices/:id/evidence/:documentId/file`, whose tenant comes from the invoice and whose document must belong to one of its instalments.

### 13.1 Commands and actual results

| Command | Result |
|---|---|
| `npx prisma format` / `npx prisma validate` (`server/`) | Passed. |
| `npx prisma migrate deploy` with explicit isolated 5433 URLs | 40 migrations found; `20261129000000_pr9_finance` and `20261129001000_pr9_invoice_discount_reason` applied to both `alif_platform` and `alif_platform_test`. |
| `npm run typecheck` (`server/`) | Passed. |
| `npm run typecheck` (`admin-web/`) | Passed. |
| `npx vitest run tests/pr9-finance.test.ts tests/billing.test.ts tests/money.test.ts tests/pr1-staff-roles.test.ts tests/migration-order.test.ts tests/notifications.test.ts` | Final targeted run after the PR review fixes: 6 files, 47 tests passed. |
| `npm test` (full server suite, isolated DB on port 5433) | Final run after the PR review fixes: 42 files: 41 passed, 1 failed; 346 tests passed and 2 skipped. The only failure is `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — a pre-existing environment gap, unrelated to PR-9. |
| `npm run build` (`admin-web/`) | Passed; Vite emitted only the pre-existing chunk-size warning. |
| `npx prisma migrate status` with explicit 5433 URLs | Both `alif_platform` and `alif_platform_test`: 40 migrations found, schema up to date. |
| `git diff --check` | Clean (only Git's LF→CRLF working-copy notices for touched files). |
| `npm run lint` (`server/`) | Could not run: ESLint is not installed/configured in this workspace. Pre-existing setup gap, unchanged by PR-9. |

`npx prisma generate` hit the known Windows `EPERM` rename on `query_engine-windows.dll.node`; the generated TypeScript client contents were updated and both typechecks passed.

## 14. PR-10 implementation notes (targeted announcements)

**Status:** Implemented on branch `pr-10-announcements`; R40–R44 are COMPLETE in §2. The schema delta is one additive migration, `20261129002000_pr10_announcements`: `AnnouncementAudience`/`AnnouncementStatus`, the canonical `Announcement` table, a nullable `Notification.announcementId` with an index and `SET NULL` FK, and tenant RLS. No `Notification.scheduledAt`, delivery-log table, permission table or RBAC engine was added. The PR #11 review fixes described below are included in this branch.

| Item | Implemented evidence |
|---|---|
| R40 immediate announcements | `POST /announcements` creates one `Announcement` snapshot and calls the existing `notifyUsers` fanout with `MESSAGE_NEW`; the response is re-read after delivery so `status: SENT` and receipt stats are immediately visible. |
| R41 scheduling | `scanNotificationWindows()` claims due `SCHEDULED` rows and stale `SENDING` rows with a conditional `updateManyAndReturn`, then reuses `deliverAnnouncement`. The stable `dedupeKey` `announcement:<uuid>` prevents duplicate receipts across retries; cancel is only allowed while `SCHEDULED`. |
| R42 targeting and preview | One `resolveRecipients` function powers both `POST /announcements/preview` and delivery, so the previewed count matches recipients. Platform audiences are owner-only; school/class/run audiences are rejected for another tenant before any write. |
| R43 history | `GET /announcements` and `GET /announcements/:id` expose author, audience, schedule, status and stats. `PATCH` requires a future `scheduledAt` and only works before send; `POST /:id/cancel` is `SCHEDULED`-only; `DELETE` allows only `SCHEDULED`/`CANCELLED`. Every state change is audited. Review fix: omitted audience fields are written as `null`, and `PATCH`/`DELETE` use a conditional write predicate that returns `409` if the scheduler claimed the row first. |
| R44 receipts and stats | Each recipient gets one `Notification` with `announcementId`, `readAt` and the deep-link route `tab: announcements` plus `announcementId`. Delivery/read stats come from `Notification.groupBy`; no second delivery ledger exists. Review fix: `GET /announcements/:id/message` returns the full title/body to any authenticated user holding that announcement's `Notification` receipt. |
| Admin UI | Arabic RTL `AnnouncementsPage` adds an audience composer, recipient preview, schedule picker, school/status filters and history actions. The announcements tab is visible to owner and school admin; notification deep links accept the new tab. Review fix: `AnnouncementMessagePage` opens from announcement clicks for every role, bypassing management-tab permissions. |

**Review fixes (PR #11):** (1) P1 — a school-to-platform replacement writes omitted audience fields as `null`, so `findForScope` no longer lets the old school's admin cancel/delete an owner broadcast and receipts are no longer tagged with that school. (2) P2 — `updateAnnouncement` and `deleteAnnouncement` assert the allowed status inside the write (`updateMany`/`deleteMany`) and throw `conflict()` when no row matches, closing the check-then-write race with the scheduler. (3) P2 — announcement deep links keep `announcementId`, and a recipient-authorized `GET /:id/message` plus a full-message page replace the two-line-clamped notification body and the management-only tab. Three regression tests were added.

### 14.1 Commands and actual results

| Command | Result |
|---|---|
| `npx prisma format` / `npx prisma validate` (`server/`) | Passed. |
| `npx prisma migrate deploy` with explicit isolated 5433 owner URLs | 41 migrations found; `20261129002000_pr10_announcements` applied to both `alif_platform` and `alif_platform_test`. |
| `npm run typecheck` (`server/`) | Passed. |
| `npm run typecheck` (`admin-web/`) | Passed. |
| `npx vitest run tests/pr10-announcements.test.ts` | Passed: 10/10 tests (immediate send, scheduled idempotency, cancellation, audience isolation, class/run targeting, history scopes, receipt/read stats, null-cleared audience, conditional scheduled-only writes and receipt-authorized message access). |
| Targeted related suite (`pr10-announcements`, `notifications`, `pr0-security`, `pr8-contracts`, `pr9-finance`, `migration-order`) | Passed: 6 files, 63 tests. |
| `npm test` (full server suite, isolated DB on port 5433) | 43 files: 42 passed, 1 failed; 356 tests passed and 2 skipped. The only failure is `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — a pre-existing environment gap, unrelated to PR-10. |
| `npm run build` (`admin-web/`) | Passed; Vite emitted only the pre-existing chunk-size warning. |
| `npx prisma migrate status` with explicit 5433 owner URLs | Both `alif_platform` and `alif_platform_test`: 41 migrations found, schema up to date. |
| `git diff --check` | Clean (only Git's LF→CRLF working-copy notices for touched files). |
| `npm run lint` (`server/`) | Could not run: ESLint is not installed/configured in this workspace. Pre-existing setup gap, unchanged by PR-10. |

`npx prisma generate` again hit the known Windows `EPERM` rename on `query_engine-windows.dll.node`; the generated TypeScript client already contains the new enum/model/field and both typechecks passed. The failed first deployment to `alif_platform_test` under `alif_app` was marked rolled back after confirming no PR-10 objects existed, then redeployed with the `alif` owner URL.

## 15. PR-11 implementation notes (audit, monitoring, admin exports)

**Status:** Implemented on branch `pr-11-admin-ops` and merged as GitHub PR #12 at `e1e757e`; R46–R48 are COMPLETE in §2. There is no schema delta: no migration, table, column or static permission was introduced. Every new view reads existing immutable `AuditLog`, `Announcement`, `NotificationOutbox`, `License` and `Contract` records.

| Item | Implemented evidence |
|---|---|
| R46 audit interface | `GET /audit` paginates `AuditLog` newest-first with ISO `from`/`to`, `actorId`, case-insensitive partial `action`, `targetType`, `targetId` and `schoolId` filters. The owner sees all tenants and may filter by `schoolId`; a school admin is forced to its own tenant and receives `403` for a foreign one. A small route guard admits only the owner and school admins — no new static permission. `publicMetadata` exposes a fixed allowlist of non-sensitive scalars (strings capped at 200 chars) and drops secrets and nested values. |
| R47 monitoring | `/health` runs a real `SELECT 1` readiness probe: 200/`ok` on success, 503/`degraded` on failure, with no error or connection detail echoed. Owner-only `GET /monitoring` reports the configured `NOTIFICATION_SCAN_MS`, announcement status counts, stale `SENDING` count, outbox size/retries and expired license/contract counts — counts only, never payloads or secrets. The owner's Overview card refreshes it every 60 seconds. |
| R48 exports | Four `/exports/*.csv` routes reuse `listStaff`, `listSchools`, `listMembers` and `listClasses` with the same guards and query filters, walking every page in 100-row batches. A single `server/src/utils/csv.ts` emits UTF-8 BOM + CRLF, quoted cells and a formula-injection guard; it also replaces billing's local serializer. Headers are Arabic with Latin numerals, and `studentCode` is never included. Each export writes one `ADMIN_EXPORTED` audit row with only `{ kind, rows }`. |
| Admin UI | New Arabic RTL `AuditLogsPage` with filters and actor/target details; an `audit` tab for the owner and school admins; an owner-only monitoring card on Overview; CSV download buttons on Staff, Schools and Members/Classes pages via `apiDownload`, passing the currently visible filters. Review fix: submitting the audit filters requests page 1 explicitly and a monotonic request id discards superseded responses, so a late old-page reply cannot overwrite the filtered result. |
| Verification | `tests/pr11-admin-ops.test.ts` covers all three requirements in 14 tests. |

### 15.1 Commands and actual results

| Command | Result |
|---|---|
| `npx tsc --noEmit` (`server/`) | Passed. |
| `npx tsc --noEmit` (`admin-web/`) | Passed. |
| `npx vitest run tests/pr11-admin-ops.test.ts` | Passed: 14/14 tests (audit filters, tenant isolation, metadata redaction, health 200/503, owner-only monitoring, all four exports with permissions/filters/audit rows and no login codes). |
| Targeted related suite (`billing`, `pr9-finance`, `authorization`, `tenant-isolation`, `pr10-announcements`, `members`) | Passed: 6 files. |
| `npx vitest run` (full server suite, isolated DB on port 5433) | 44 files: 43 passed, 1 failed; 370 tests passed and 2 skipped. The only failure remains `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — the same pre-existing environment gap. |
| `npm run build` (`admin-web/`) | Passed. |
| `npx prisma migrate status` with explicit 5433 owner URLs (`DATABASE_URL`, not `--url`) | Both `alif_platform` and `alif_platform_test`: 41 migrations found, schema up to date. |
| `git diff --check` | Clean (only Git's LF→CRLF working-copy notices for touched files). |
| `npm run lint` (`server/`) | Still unavailable in this workspace — pre-existing setup gap. |

No schema change means no `prisma generate` or `migrate deploy` was needed for this PR; the generated client is unchanged.

## 16. PR-12 implementation notes (read-only reporting dashboards)

**Status:** Implemented on branch `pr-12-reporting` (GitHub PR #13, open for review); R49–R59 are COMPLETE in §2. This is the final phase of the admin expansion. There is no schema delta: no migration, table, column or static permission was introduced. Every report reads existing records through one read-only module.

| Item | Implemented evidence |
|---|---|
| R49–R58 reports | `GET /reports/:kind` serves ten kinds (`students`, `schools`, `classes`, `courses`, `instructors`, `sessions`, `activities`, `groups`, `financial`, `licensing`) from existing `Progress`, `AttemptRun`, `LiveAttendance`, `CourseRunMember`, invoice/licence/contract and scheduling records. Each kind has an explicit server-owned column whitelist and applies only the common filters meaningful to it. |
| R59 dashboard | New Arabic RTL «التقارير» tab lets the user pick a report, tenant and date range, then renders a table from the returned `columns` metadata and downloads CSV. Numerals stay Latin; the table scrolls horizontally on narrow screens. |
| Scope and isolation | `resolveReportScope` resolves static role and tenant before any `withSystem` read. The owner may read all or one school; `SCHOOL_MANAGE`/`FINANCE_MANAGE` staff must send `schoolId`; school admins/teachers are pinned to their own school and a foreign `schoolId` is `403`; teachers get educational kinds only. Unknown query keys and kinds are `400`, unauthenticated access is `401`. |
| Safe snapshots | Activity DTOs read only title/kind/question count from frozen `definitionSnapshot`; answer specs, answer snapshots and `groupContext` never leave the service. `LiveSession.recordingKey` becomes `hasRecording` and room names are omitted. Class/group outcomes use frozen `CourseRunMember.studentId` with `sourceClassGroupId` as provenance only. |
| CSV export | `GET /reports/:kind.csv` is registered before `/:kind`, reuses `getReport` with `MAX_PAGE_SIZE`, the same Arabic column labels and the shared `utils/csv.ts`, and writes one `ADMIN_EXPORTED` row with `{ kind, rows }` and `targetType: \"Report\"`. |

| Review fixes | Activity rows are grouped by frozen `lessonId` plus kind and execution mode, so same-kind/same-mode lessons do not merge under the shared fallback title. A date-only `to` (including the independent `completedAt` filters) uses an exclusive next-day boundary, while explicit timestamps keep inclusive `lte` semantics. Licensing `assignedSeats` reuses `listEffectiveStudentIds` from billing keyed by `(schoolId, courseId)`: active direct/class assignments are counted once per tenant and stale frozen run members no longer inflate capacity. |

### 16.1 Commands and actual results

| Command | Result |
|---|---|
| `npm run typecheck` (`server/` and `admin-web/`) | Passed. |
| `npx vitest run tests/pr12-reporting.test.ts` | Passed: 9/9 tests (ten kinds and Arabic metadata, static-role and tenant scopes, date filters, frozen class provenance, hidden answer/storage fields, SAR money and licence seats, CSV BOM/headers/filters/audit, plus review regressions for lesson keys, date boundaries and effective per-school seats). |
| `npm test` (full server suite, isolated DB on port 5433) | 45 files: 44 passed, 1 failed; 379 tests passed and 2 skipped. The only failure remains `tests/recording-media.test.ts` with `spawn ffmpeg ENOENT` — the same pre-existing environment gap. |
| `npm run build` (`admin-web/`) | Passed. |
| `git diff --check` | Clean. |
| `npx prisma migrate status` with explicit 5433 owner `DATABASE_URL` (not `--url`) | Both `alif_platform` and `alif_platform_test`: 41 migrations found, schema up to date. |
| `npm run lint` (`server/`) | Still unavailable in this workspace — pre-existing setup gap. |

No migration was added or applied for this PR; the generated client is unchanged.
