# Alif — Unified Platform Plan v3.2 «Implementation Edition» («ألف للمدارس» + «ألف للأفراد»)

**Status:** v3.2 — architecture approved (v3, 2026-12-11), v3.1 corrections approved; **cash-only simplification + execution protocol added; awaiting owner approval to begin PR-1. No code written.**
**Repo:** `D:\Alif` · **Supersedes:** v3.1 · **Working mode:** AI-assisted implementation ("vibe coding"); **owner review is the gating resource**; one phase at a time; no merge without explicit approval.
**Canonical copy:** this file (`docs/UNIFIED_PLATFORM_PLAN.md`) is the in-repo source of truth for the work; the phase tracker in `TODO.md` is kept in sync as phases progress (detailed tracker: §14).
**Principles:** KISS + YAGNI; minimum necessary changes; no overengineering; no premature abstractions; no unrelated changes; **never compromise security or data integrity for simplicity**.
**Guiding principle:** One platform, one website, one mobile app, one admin panel, one backend, two business domains, shared learning engine, secure independent access rules.

---

## 0. v3.1 → v3.2 changes (owner's final implementation directive)

| Area | v3.1 | v3.2 |
| --- | --- | --- |
| Payments | Moyasar + transfer + webhooks + attempts + reconciliation + automated refunds | **CASH only.** Customers create `PENDING_PAYMENT` orders; authorized finance staff **manually confirm payment**; confirmation **atomically** marks `PAID` + grants entitlements; duplicate confirmations/grants prevented; payment details + audit recorded; manual cancellation, refunds, access revocation; **invoicing preserved** (sequential VAT invoice PDF + ZATCA QR) |
| Deferred to PR-8/later | — | **Moyasar integration, online payment attempts, gateway abstractions, webhooks + automated reconciliation, automated refunds, advanced marketing automation and reporting**; and (KISS/YAGNI, flagged for owner veto in the approval chat): **coupons/promo codes, marketing `FULL_ACCESS` codes + accountless redemption + guest accounts, abandoned-checkout reminders, buyer notification center, conversion tracking (pixels/UTM/sale-event ledger), sales reports pages** |
| Roadmap | 7 PRs | **8 PRs** (PR-8 = Moyasar, future independent enhancement) |
| Execution | per-PR review gates | **Mandatory execution protocol** (§13) + lightweight **progress tracker** (§14) |
| Kept verbatim from v3.1 | — | Architecture, compatibility tenant, individual email/password auth + learner profiles, entitlement-based access + runtime predicate, independent grants + targeted revocation, refresh integrity, discovery audit, D11 isolation, admin workspace switch (backend-enforced), unified website, mobile auth switch, kill switch, SecureStore, brute-force hardening |

---

## 1. Scope

**In the initial release:**
- **Alif for Schools (B2B):** unchanged, byte-for-byte (licenses, seats, assignments, live, billing — F5 paths untouched).
- **Alif for Individuals (B2C):** buyers sign up on the unified website (email/password, verified, terms/privacy consent), own learner profiles, create **cash orders** for priced courses; finance confirms payment in the admin Individuals workspace; confirmation grants entitlements; learners use the **same mobile app** via the individual auth tab + profile picker; access = **runtime entitlements** (no codes, no licenses).
- Invoicing: sequential Arabic RTL VAT invoice (15%) + ZATCA QR per paid order, attached to the order-paid email, downloadable in My Orders and admin.

**Deferred (explicit):** everything in the table above under "Deferred to PR-8/later". PR-8 (Moyasar) plugs into the **same confirm-payment seam**: a verified webhook simply performs the same atomic PAID transition instead of staff.

---

## 2. Verified codebase facts (inspected; unchanged from v3.1 — implementers rely on these)

| # | Fact | Where |
| --- | --- | --- |
| F1 | Student login resolves `studentCode`; email/password login rejects STUDENT members | `server/src/modules/auth/auth.service.ts:159-212` |
| F2 | `requireAuth` re-reads roles/session/membership per request → individual learner sessions ride the existing pipeline via compatibility memberships | `server/src/middleware/auth.ts:12-91` |
| F3 | RLS = GUCs from `withDb` + permissive tenant policies; `Notification`/`PushSubscription` per-user | `server/src/db.ts:28-41`; `prisma/migrations/20261122064000_rls` |
| F4 | **Access brain = one file:** `assertCourseContentAccess` → `evaluateCourseAccess` internally; dispatching inside these two covers all 16 authorization call sites with zero caller changes | `server/src/modules/billing/license-access.service.ts:26-236` |
| F5 | School seat paths (`assertSeatAvailable` + `lockSeatSlot`) — school-only, untouched | `license-access.service.ts:107-173`; `members.service.ts:108,498,591,655,801,957` |
| F6 | Discovery surfaces beyond the resolver: student course list (`library.service.ts:164`), raw `courseSeats` (`library.service.ts:99`), school reports (`reports.service.ts:14,1402`), profiles-360 raw (`profiles.service.ts:461`), **recording playback visibility-only gap** (`live.service.ts:756`), search scoping audit | §6 inventory |
| F7 | Outbox/scheduler patterns proven (`notification.scheduler.ts`) — *not needed for cash flow* (staff-driven, synchronous); noted for PR-8 | `notifications/notification.scheduler.ts:36-137` |
| F8 | Mobile auth concentrated: `AuthProvider.login()` only auth call; reactive session bootstrap | `mobile/src/auth/AuthProvider.tsx`; `mobile/App.tsx:386-387` |
| F9 | Mobile UI kit has both new pieces: `SegmentedControl`, `BottomSheet` + `SelectableOption` | `mobile/src/components/ui/SegmentedControl.tsx`, `BottomSheet.tsx`, `SelectableOption.tsx` |
| F10 | Mobile fixes needed: `visibleMobileRoutes()` gating; `CoursesScreen` school lookup; `ProfileScreen` fallback label; **`CourseDetailScreen` access-bypass when `!me?.schoolId`** | `mobile/App.tsx:118-130`; `CoursesScreen.tsx:37,113`; `ProfileScreen.tsx:260-351`; `CourseDetailScreen.tsx:44-71` |
| F11 | Mobile tokens in plain AsyncStorage → SecureStore migration in PR-4 | `mobile/src/api/client.ts:28-67` |
| F12 | Admin shell: nav in `Layout.tsx`; radix `DropdownMenu` precedent for the workspace switcher | `admin-web/src/components/Layout.tsx:35-106,329-345` |
| F13 | Admin session in `localStorage['alif.admin.session']` — public web section must never import admin auth stores | `admin-web/src/api/client.ts:49,85` |
| F14 | `AuditLog.actorId` is a required FK to `User` → additive nullable-actor change for customer-actor audit | `server/prisma/schema.prisma:1311-1322` |
| F15 | Course editor form: `LibraryPage.tsx` modal (field block L1230-1291); `CourseDetailsPage.tsx` consumes `/billing/access/:id` | `admin-web/src/pages/LibraryPage.tsx`; `CourseDetailsPage.tsx:56-94` |
| F16 | Conventions: halalas, SAR, `vatBasisPoints 1500`, pdfkit Arabic RTL invoices, writeAudit, per-PR Vitest (`server/tests/prN-*.test.ts`), additive migrations with appended enums | `billing.service.ts`; repo docs |

---

## 3. Architecture (unchanged from approved v3; v3.2 simplifications noted)

**Domains (modular monolith):** Identity & Auth (`auth` + new customer/profile/individual-login services) · School Management (unchanged modules) · Individual Learning (`modules/individuals`: profiles, entitlements, IndividualAccessProvider) · Commerce (`modules/commerce`: catalog pricing exposure, orders, cash confirmation, invoicing, admin actions) · Shared Learning Core (unchanged; resolver dispatch + discovery fixes).

### 3.1 Identity & grants (v3.2: no guests, no codes)

```
DirectCustomer (email/password, verified, consent)         [web buyer + mobile individual login]
   │ owns
   ▼ N
LearnerProfile (ownerId, name, userId? ← lazy at first grant)
   │ receives
   ▼ N   — one INDEPENDENT row per purchase / renewal / manual grant
CourseEntitlement (grantKey UNIQUE, source ORDER|MANUAL, sourceSeatId UNIQUE for ORDER grants,
                   startsAt, expiresAt, revokedAt?)
DirectOrder —quantity→ DirectOrderSeat(learnerProfileId, accessExpiresAt, entitlementId)
Access: ANY row with startsAt ≤ now < expiresAt ∧ revokedAt IS NULL  ⇒ allowed
Refund of order X ⇒ revoke ONLY rows with sourceSeatId ∈ X (unrelated grants survive)
Compatibility layer: first grant lazily creates User + SchoolMembership(STUDENT) in the
VIRTUAL SCHOOL — NO studentCode, NO License, NO Assignment, NO seats. (ADR-004)
```

### 3.2 Authentication flows (unchanged from v3.1)

- **School student:** `POST /auth/student-login` unchanged + brute-force hardening (backoff/lockout, generic errors, `LOGIN_FAILED` audit) in PR-1.
- **Individual learner (mobile):** `POST /auth/individual/login` (email/password, verified) → `{ customerSession, profiles[] }` → auto-select or `LearnerPickerSheet` → `POST /auth/individual/select-profile` → learner `SessionDto` (JWT: `userId=profile.userId`, `schoolId=VIRTUAL`, `schoolRole=STUDENT`, `scope:'individual'`, `learnerProfileId`, `sessionId`) → existing learning shell unchanged.
- **Refresh integrity (v3.1 correction 3, kept):** `RefreshToken.learnerProfileId`; refresh re-validates ownership + customer state and re-issues scope/profile or 401; profile deletion cascades sessions; `requireAuth` session check per request.
- **Buyer (web):** signup (versioned terms/privacy consent) → verify email → login → checkout → My Orders. *(Guest accounts deferred with marketing codes.)*

### 3.3 Authorization — Course Access Resolver (v3.1 correction 7, kept)

```ts
evaluateCourseAccess(tx, { schoolId, courseId, userId, schoolRole, requireAssignment? })
  → schoolId === VIRTUAL_SCHOOL_ID
      ? allowed ⇔ EXISTS CourseEntitlement e:
            e.learnerProfile.userId = userId ∧ e.revokedAt IS NULL
          ∧ e.startsAt <= now() ∧ now() < e.expiresAt
        (denial: 'NO_ENTITLEMENT' → «لا توجد صلاحية فعّالة لهذه الدورة»)
      : /* existing license + assignment logic — byte-for-byte unchanged */
assertCourseContentAccess(...)  // unchanged signature; inherits dispatch → 16 call sites covered
```

### 3.4 Workspace permissions (kept)

`INDIVIDUALS_READ` / `INDIVIDUALS_MANAGE` (finance/owner manage; operations read) enforced by `requirePlatformPermission` on every `/storefront/admin/*` route. The admin workspace switcher is navigation only; the backend is the authority (ADR-008).

### 3.5 ADRs (committed as `docs/adr/` in PR-7)

ADR-001 unified platform · ADR-002 individual identity (customer / learner profile / compatibility User; no codes) · ADR-003 Course Access Resolver (one seam) · ADR-004 virtual school = internal compatibility layer · ADR-005 runtime entitlement expiry · ADR-006 cash-first commerce with a single confirmation seam (Moyasar later) · ADR-007 mobile two-mode auth · ADR-008 admin workspaces backend-enforced · ADR-009 independent per-grant entitlements + targeted revocation · ADR-010 individual session refresh integrity · **ADR-011 (new) cash-only initial release — webhooks/attempt/outbox machinery deferred to PR-8; security/isolation guarantees NOT deferred.**

---

## 4. Data model (v3.2 — additive migrations; enums appended at end)

```prisma
enum DirectPaymentMethod { CASH }                 // PR-8 appends MOYASAR
enum DirectOrderKind      { PURCHASE RENEWAL }
enum DirectOrderStatus    { PENDING_PAYMENT PAID CANCELLED REFUNDED REVOKED }
enum EntitlementSource    { ORDER MANUAL }         // REDEMPTION appended when marketing codes return

model DirectCustomer {
  id               String    @id @default(uuid()) @db.Uuid
  email            String    @unique
  name             String
  passwordHash     String
  phone            String?
  emailVerifiedAt  DateTime?
  policyVersion    String?
  policyAcceptedAt DateTime?
  createdAt        DateTime  @default(now())
  updatedAt        DateTime  @updatedAt
  learnerProfiles  LearnerProfile[]
  orders           DirectOrder[]
  refreshTokens    CustomerRefreshToken[]
  emailTokens      CustomerEmailToken[]
  auditLogs        AuditLog[]  @relation("CommerceActor")
}

model LearnerProfile {
  id        String    @id @default(uuid()) @db.Uuid
  ownerId   String    @db.Uuid
  name      String
  /// Lazily linked compatibility User (virtual school) at first entitlement grant.
  userId    String?   @db.Uuid
  grade     String?   @db.VarChar(50)
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  owner        DirectCustomer     @relation(fields: [ownerId], references: [id], onDelete: Restrict)
  entitlements CourseEntitlement[]
  sessions     RefreshToken[]      // deletion cascades learner sessions
  @@index([ownerId])
}

/// ONE ROW PER GRANT — purchase, renewal, or manual staff grant.
model CourseEntitlement {
  id               String           @id @default(uuid()) @db.Uuid
  /// Idempotency key: seat:<seatId> | manual:<uuid>
  grantKey         String           @unique
  learnerProfileId String           @db.Uuid
  courseId         String           @db.Uuid
  source           EntitlementSource
  /// ORDER grants: exact seat of origin — refunds revoke only these.
  sourceSeatId     String?          @unique @db.Uuid
  status           String           @default("ACTIVE")   // ACTIVE | REVOKED
  startsAt         DateTime         @default(now())
  expiresAt        DateTime                                 // runtime gate
  grantedAt        DateTime         @default(now())
  revokedAt        DateTime?
  revocationReason String?
  learnerProfile LearnerProfile @relation(fields: [learnerProfileId], references: [id], onDelete: Restrict)
  course         Course         @relation(fields: [courseId], references: [id], onDelete: Restrict)
  @@index([learnerProfileId, courseId])   // NON-unique: independent grants allowed
  @@index([expiresAt])
  @@index([courseId])
}

model DirectOrder {
  id                String            @id @default(uuid()) @db.Uuid
  number            String            @unique          // DO-2026-000123
  customerId        String            @db.Uuid
  courseId          String            @db.Uuid
  kind              DirectOrderKind   @default(PURCHASE)
  quantity          Int                                 // invariant: quantity == seats.length
  unitPriceHalalas  Int
  vatBasisPoints    Int               @default(1500)
  vatAmountHalalas  Int
  totalHalalas      Int
  periodMonths      Int
  paymentMethod     DirectPaymentMethod @default(CASH)
  status            DirectOrderStatus @default(PENDING_PAYMENT)
  /// Cash confirmation details recorded by finance.
  paymentNote       String?
  receiptRef        String?
  paymentConfirmedById String?       @db.Uuid           // FK → User (finance staff)
  invoiceNumber     String?           @unique            // DI-2026-000123, set on first PAID
  receiptFileKey    String?
  refundedAt        DateTime?
  refundAmountHalalas Int?
  refundReason      String?
  paidAt            DateTime?
  /// Idempotency marker for provisioning (manual grants born PAID + provisioned inline).
  provisionedAt     DateTime?
  createdAt         DateTime          @default(now())
  updatedAt         DateTime          @updatedAt
  customer  DirectCustomer @relation(fields: [customerId], references: [id], onDelete: Restrict)
  course    Course       @relation(fields: [courseId], references: [id], onDelete: Restrict)
  seats     DirectOrderSeat[]
  @@index([customerId, createdAt])
  @@index([status, createdAt])
  @@index([courseId])
}

model DirectOrderSeat {
  id               String    @id @default(uuid()) @db.Uuid
  orderId          String    @db.Uuid
  learnerProfileId String    @db.Uuid
  entitlementId    String?   @db.Uuid
  accessExpiresAt  DateTime
  createdAt         DateTime  @default(now())
  order          DirectOrder        @relation(fields: [orderId], references: [id], onDelete: Restrict)
  learnerProfile LearnerProfile     @relation(fields: [learnerProfileId], references: [id], onDelete: Restrict)
  entitlement    CourseEntitlement? @relation(fields: [entitlementId], references: [id])
  @@index([orderId])
  @@index([accessExpiresAt])
}

model CustomerRefreshToken { /* mirrors RefreshToken; FK → DirectCustomer */ }
model CustomerEmailToken   { /* VERIFY_EMAIL | RESET_PASSWORD; hashed, expiring; FK → DirectCustomer */ }
```

**Existing-table additions (the only existing-model changes):**
- `RefreshToken`: `learnerProfileId String? @db.Uuid` (FK `LearnerProfile`, cascade) — refresh integrity.
- `AuditLog`: `actorId` → nullable (safe `DROP NOT NULL`) + `actorCustomerId` FK (`SetNull`) — customer-actor commercial audit.
- `Course`: `directPurchaseEnabled Boolean @default(false)`, `directPriceHalalas Int?`, `directPeriodMonths Int?` (+ back-relations).
- `School`: `isDirectTenant Boolean @default(false)`.
- D11 additive RLS migration: `app.is_direct` GUC + `AS RESTRICTIVE` ownership policies on `User`, `Attempt`, `AttemptRun`, `Submission`, `LessonCompletion`, `Progress`, `StudentAchievement`.

**Dropped from v3.1 (deferred):** `PaymentAttempt`, `CommerceOutboxEvent`, `PromoCode`/`PromoRedemption`, `DirectSaleEvent`, `CourseViewDaily`, `CustomerNotification`, UTM fields, reminder fields, `transferReference`, guest accounts (customer `passwordHash` back to required). All are additive re-additions later.

**Uniqueness/FK inventory (v3.1 correction 6, kept):** uniques on `DirectCustomer.email`, `CourseEntitlement.grantKey`, `CourseEntitlement.sourceSeatId`, `DirectOrder.number`, `DirectOrder.invoiceNumber`, email-token hashes; **all financial rows use `onDelete: Restrict`** — nothing cascades away money. Retention: orders/seats/entitlements (revoked kept)/invoices/audit are never hard-deleted; customer/learner deletion is soft (anonymize PII, keep rows).

---

## 5. Cash payment flow (the heart of v3.2)

```
Customer (web, verified) ── POST /storefront/orders ──► order PENDING_PAYMENT
                          (course priced + enabled; quantity 1..10;
                           each seat → existing learner profile or new one;
                           VAT computed on subtotal; order number assigned)
                                 │
Finance staff (INDIVIDUALS_MANAGE, Individuals workspace)
                                 │  POST /storefront/admin/orders/:id/confirm-payment
                                 │  { paymentNote?, receiptRef? }
                                 ▼
  ONE TRANSACTION (withSystem) under pg_advisory_xact_lock(alif:direct-order:<id>):
    1. Guard: order.status == PENDING_PAYMENT (duplicate confirm ⇒ 409)  ← duplicate prevention
    2. status → PAID; paidAt, paymentNote, receiptRef, paymentConfirmedById
    3. provisionPerSeat(): per seat → lazily ensure compatibility User+membership
       (virtual school, NO code) → create entitlement (grantKey seat:<seatId>,
       startsAt=now, expiresAt=now+period; P2002-safe) → link seat.entitlementId
    4. provisionedAt = now                                        ← duplicate grant prevention
    5. generate invoice (sequential invoiceNumber; pdfkit VAT invoice + ZATCA QR; receiptFileKey)
    6. writeAudit(PAYMENT_CONFIRMED, actor=staff, metadata=amount/note)  + ENTITLEMENT_GRANTED per seat
  After commit: order-paid email (+ invoice) — logged failure, admin resend, My Orders fallback
```

**Lifecycle actions (all staff-only, `INDIVIDUALS_MANAGE`, all audited):**
- `cancel` — `PENDING_PAYMENT → CANCELLED` (no entitlements exist yet; nothing to undo).
- `refund` — `PAID → REFUNDED` + `refundAmountHalalas`/`refundReason` + **revoke only this order's grants** (`sourceSeatId ∈ order`); a renewal/manual grant on the same learner+course keeps access (access = max over active rows); cash refund is handled physically; progress rows are **never deleted**.
- `revoke-access` — `PAID → REVOKED` without refund (policy/abuse); same targeted entitlement revocation.
- `renewal` — customer creates a `RENEWAL` order against an existing profile; confirmation adds a **new** grant row `expiresAt = max(now, currentEffectiveEnd) + period`.
- `manual grant` — staff creates a `MANUAL` entitlement directly on a profile (comps/support) — born ACTIVE, `grantKey manual:<uuid>`, audited. *(Replaces marketing codes in the initial release.)*

**Commercial audit actions:** `ORDER_CREATED` (customer actor) · `PAYMENT_CONFIRMED` · `ENTITLEMENT_GRANTED`/`REVOKED` (source + reason) · `ORDER_CANCELLED` · `REFUND_RECORDED` · `ACCESS_REVOKED` · `MANUAL_GRANT`. Customer-originated events use `actorCustomerId` (F14 fix).

---

## 6. Discovery & listing audit (v3.1 correction 4 — kept)

| Surface | File:line | v3.2 rule |
| --- | --- | --- |
| Student course listing | `library.service.ts:164` | Resolver ✓ — individuals see exactly their entitled set |
| Catalog seat badges | `library.service.ts:99` (`courseSeats` raw) | Individual branch: no seat metering; entitlement state only |
| Billing access status | `billing.service.ts:846` | Resolver ✓ (admin `CourseDetailsPage` consumer) |
| My quizzes / assignments | `my-quizzes.service.ts:37`; `my-course-assignments.service.ts:33` | Resolver ✓ |
| Access requests | `access-request.service.ts:70` | School-only surface — direct tenant excluded |
| Live join / in-room | `live.service.ts:881`; `live-interaction.service.ts:39` | Resolver ✓ |
| **Recording playback** | `live.service.ts:756` | **Adopt resolver for individuals** (visibility-only gap) |
| **Search** | `modules/search` | Audit + test: individual sessions never surface unentitled course content |
| Profiles-360 (school) | `profiles.service.ts:461` | School-only; individual learner views (admin) use entitlement queries |
| Reports / contracts / monitoring / course-runs / live scheduling | `reports.service.ts:14,1402`; `contract.service.ts:137,424`; `course-runs.service.ts:177`; `live.service.ts:327` | School-only; direct tenant excluded (tests assert) |

---

## 7. API contracts (v3.2)

**Public:** `GET /storefront/catalog/courses` · `GET /storefront/catalog/courses/:slugOrId` (safe DTO: `slug`, title, description, cover via existing signed access, module/lesson counts, duration, price + VAT, period — no content keys, no `answerSpec`, no live ids; accepts current slug, old slug alias, or UUID).
**Customer (web, `scope:'customer'`):** `POST /storefront/auth/{signup,login,refresh,logout,verify-email,resend-verification,forgot-password,reset-password}` · `GET /storefront/me` · `GET|POST|PATCH /storefront/me/learner-profiles` · `POST /storefront/orders` · `POST /storefront/orders/renewal` · `GET /storefront/orders[/:id]` · `GET /storefront/orders/:id/invoice.pdf` (PAID only).
**Individual mobile:** `POST /auth/individual/login` → `{ customerSession, profiles[] }` · `POST /auth/individual/select-profile` → learner `SessionDto`. Refresh/logout reuse existing endpoints (context preserved, §3.2).
**Admin (`INDIVIDUALS_*`):** `GET /storefront/admin/orders` (+filters: status/date/search) · `GET .../orders/:id` · `POST .../orders/:id/{confirm-payment,cancel,refund,revoke-access}` · `POST .../entitlements/manual-grant` · `GET .../learners` (profiles + entitlements + access state).
**Kill switch:** `INDIVIDUALS_ENABLED=false` → individual login/select-profile + storefront commerce 403 «الخدمة غير متاحة مؤقتاً»; resolver denies the direct tenant; school routes unaffected; **no data touched**.
*(Removed vs v3.1: moyasar webhook, transfer-reference, redeem, promos, reports endpoints.)*

---

## 8. Component reuse matrix (REUSE / EXTEND / REFACTOR / NEW)

**REUSE:** server — `library` content/quiz/completion/submission/attachment call sites (resolver covers, F4), `activities` + `shared/activities`, `execution-results`, `live` join/interaction/scheduling, `notifications` (school), `members`/`assignments`/`course-runs` seat paths (F5), `billing` school lifecycle, `schools`, `staff`, `search` (audit only), `realtime`, `profiles`-360, `reports`, `admin-exports`, `monitoring`, pdfkit invoice utilities (adapted for direct invoices), `writeAudit`, JWT infra, rate-limiter infra. Mobile — all learning screens (label tweaks only; `CourseDetailScreen` bug-fix only), `api/client.ts` refresh logic, push stack, `TabBar`, `ScreenHeader`, `WelcomeCard`. Admin-web — `api/client.ts`, `src/components/ui` kit, all existing school pages.
**EXTEND:** `auth.service.ts` (+customer auth, individual login/select-profile, **refresh context preservation**), `middleware/auth.ts` (+`requireCustomer`), `db.ts` (+`app.is_direct`), `permissions.ts` (+`INDIVIDUALS_*`), `routes.ts` (+mounts), `app.ts` (rate limits + student-code backoff), `live.service.ts` (playback resolver), `library.*` (pricing fields, catalog, `courseSeats` branch), `search` (audit/test), `seed.ts` (virtual school, no members). Mobile: `AuthProvider.tsx`, `LoginScreen.tsx` (+`SegmentedControl` + email/password fields; `AccessCodeInput` untouched), `App.tsx` (route gating), `roles.ts`, `api/types.ts`, `ProfileScreen.tsx` («متعلم مستقل»), `CoursesScreen.tsx`, `CourseDetailScreen.tsx` (bypass fix), `api/client.ts` (SecureStore). Admin-web: `Layout.tsx` (workspace switcher via radix `DropdownMenu`, F12), `App.tsx`, `LibraryPage.tsx` (pricing block, F15), `CourseDetailsPage.tsx` (entitlement status).
**REFACTOR (deliberate, minimal):** `license-access.service.ts` internal dispatch (golden tests pin school behavior) · `CourseDetailScreen.tsx` bypass fix · `AuditLog.actorId` nullable (safe ALTER).
**NEW:** server — `modules/individuals` (profiles, entitlements, IndividualAccessProvider), `modules/commerce` (catalog, orders, cash confirmation, direct invoicing, admin actions), customer auth service, `mailer.ts` (SMTP; verify/reset/order-paid + invoice). Mobile — `LearnerPickerSheet` + individual login fields. Admin-web — Individuals workspace pages + public `/individuals` section (code-split inside `admin-web`, top-level Schools/Individuals switch; **no marketing scripts in v3.2**, so isolation = "public chunk imports no admin auth module" assertion + default CSP).

---

## 9. Threat model (v3.2 — security NOT simplified away)

| Surface | Threat | Mitigation |
| --- | --- | --- |
| Student code login | Brute force/guessing | 32^8 space; per-code+IP backoff & lockout (PR-1); generic errors; `LOGIN_FAILED` audit |
| Customer auth | Stuffing, enumeration | bcrypt; uniform errors; reset/verify never confirm existence; IP+account limits |
| Individual sessions | Refresh losing scope; hijack; orphans | Refresh re-validates ownership or dies; profile deletion cascades sessions; per-request session check (F2) |
| Token storage | Mobile plaintext tokens | SecureStore migration (PR-4, F11) |
| Public web vs staff | Credential/session exposure | No third-party marketing scripts in v3.2; public chunk imports no admin auth module (build assertion, F13); isolated customer storage namespace |
| Cross-channel isolation | School ↔ direct leakage | Separate tenants (F3) + D11 restrictive policies + surface rule + tests |
| Cash confirmation | Duplicate confirm/grant; race | State-machine guard (`PENDING_PAYMENT` only) + per-order advisory lock + `provisionedAt` + `grantKey`/`sourceSeatId` uniques |
| Entitlements | Persistence after refund/expiry | Runtime predicate; targeted revocation; progress preserved; golden + matrix tests |
| Refunds | Killing unrelated access; mistakes | Staff-only + reason + audit; revoke only order-sourced grants; renewal/manual survive |
| Admin workspaces | UI overreach | `INDIVIDUALS_*` backend-enforced; ops read-only |
| Financial records | Deletion/tampering | Restrict FKs, soft-delete only, audit list §5, additive-only migrations |

---

## 10. PR roadmap (8 PRs — one at a time, review-gated; estimates re-based for AI-assisted build + owner review)

| PR | Branch (from latest `main`) | Contents | Acceptance criteria (summary) | Build | **Owner review** | Verify | Elapsed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **PR-1** | `pr-1-identity-profiles` | Schema: `DirectCustomer`, `CustomerRefreshToken`, `CustomerEmailToken`, `LearnerProfile`, `RefreshToken.learnerProfileId`, `AuditLog` nullable actor; customer auth (signup/verify/login/refresh/logout/forgot/reset, consent capture); learner-profiles CRUD (ownership-checked); `POST /auth/individual/login` + `select-profile`; `requireCustomer`; `INDIVIDUALS_*` permissions; rate limits + **student-code backoff**; SMTP mailer (verify/reset) | Customer auth flows green; token isolation both directions; refresh preserves scope/profile; profile deletion kills sessions; **school flows untouched** (golden tests land here) | 1–1.5 d | **1–1.5 d** | 0.5 d | 2.5–3 d |
| **PR-2** | `pr-2-entitlements-resolver` | `CourseEntitlement` migration; virtual school seed (no members); `app.is_direct` + D11 restrictive policies; **resolver dispatch in `evaluateCourseAccess`**; playback resolver adoption; `courseSeats` branch; search audit + test; entitlement service (idempotent grants, manual grant, targeted revoke) | Golden tests: school decisions byte-identical; runtime predicate boundary tests (`startsAt`/`expiresAt`/revoked); two purchases → two independent grants, both valid; **DB-level in-tenant isolation**; individual list = exactly entitled set; playback gated for individuals | 1–1.5 d | **1–1.5 d** | 0.5–1 d | 3–4 d |
| **PR-3** | `pr-3-catalog-orders-cash` | `Course.directPurchase*` fields + public catalog (safe DTO); `DirectOrder`/`DirectOrderSeat` migrations; order + renewal creation (VAT, numbers, `quantity==seats.length`); **cash confirmation** (atomic PAID + provision + invoice + audit); cancel/refund/revoke; manual grant; invoice PDF + ZATCA QR; order-paid email; admin order endpoints | Confirm idempotent (replay ⇒ 409, single grant set); refund revokes only order grants (renewal/manual survive); invoice sequential + QR TLV correct; retention: anonymization keeps financial rows; all §5 audit actions written (customer actors included); school billing untouched | 1.5–2 d | **1.5 d** | 1 d | 4–5 d |
| **PR-4** | `pr-4-mobile-auth-switch` | `SegmentedControl` modes; individual login form; `LearnerPickerSheet`; `AuthProvider` extension; full student tabs for individual learners; `ProfileScreen`/`CoursesScreen` labels; **`CourseDetailScreen` bypass fix**; SecureStore; graceful 403 when flag off (`EXPO_PUBLIC_INDIVIDUAL_AUTH`) | School mode regression-identical; individual: login → pick → entitled courses only; expired hides, progress intact; flag-off keeps school mode working | 1 d | **0.5–1 d** | 0.5–1 d | 2–3 d |
| **PR-5** | `pr-5-website-checkout` | Public `/individuals` section (code-split): landing Schools/Individuals switch, catalog, course detail, auth pages, checkout → pending cash order («سيتم تأكيد الدفع نقداً في المقر» copy), My Orders (status, invoice download, renew buttons), terms/privacy pages | Sandbox E2E through one build; public chunk imports no admin auth module; existing admin routes untouched; CORS same-origin | 1–1.5 d | **1 d** | 0.5–1 d | 2.5–3.5 d |
| **PR-6** | `pr-6-admin-workspace` | Workspace switcher («مدارس»/«الأفراد»); orders page (list/filters/**confirm/cancel/refund/revoke**, payment details, invoice); learners page (profiles, entitlements, manual grant, revoke); `LibraryPage` pricing block; `CourseDetailsPage` entitlement status; direct-tenant labeling; audit views incl. customer actors | Finance confirms/cancels/refunds/revoke + manual grants from «الأفراد» workspace; ops read-only enforced by backend; schools workspace unchanged; **cash order → entitlement → mobile access E2E** | 1 d | **0.5–1 d** | 0.5 d | 2–2.5 d |
| **PR-7** | `pr-7-qa-regression-deploy` | Full both-channel regression; security pass; kill-switch drill; `docs/adr/`; README env (`SMTP_*`, `INDIVIDUALS_ENABLED`, `STOREFRONT_URL`); `docs/STOREFRONT.md` (cash workflow for finance); CHANGELOG; Arabic ARCHITECTURE note; **ZATCA QR spec verification recorded** | E2E signed off: buy → confirm → learn → renew → expire → re-gain; refund → only that order's grants revoked, progress intact; **kill-switch drill: disable → no individual access, records intact → re-enable resumes**; docs verification recorded with versions/dates | 0.5–1 d | **0.5–1 d** (sign-off) | 1 d | 2–3 d |
| **PR-8** | `pr-8-moyasar` *(future, independent)* | Moyasar integration at the **confirm-payment seam**: verified webhook performs the same atomic PAID transition; `PaymentAttempt` model, gateway adapter, reconciliation, automated refunds — re-using the v3.1 designs deferred in §0 | Webhook replay idempotent; verify-by-fetch; reconciliation settles stuck payments; cash flow unchanged | ~2 d | **~1.5 d** | ~1 d | ~4–6 d |

**Totals:** PR-1→7: build ≈ 6.5–9 d · **owner review ≈ 6–8 d (critical path)** · verify ≈ 4–6 d → **elapsed ≈ 17–23 days sequential**. PR-8 scheduled separately when ready.

---

## 11. Regression testing strategy

1. **Golden tests land in PR-1/PR-2 first** (school `evaluateCourseAccess`/`assertCourseContentAccess` decisions pinned before the resolver merges).
2. Every existing `server/tests/pr*.test.ts` stays green through all PRs.
3. **Per-phase suites:** PR-1 auth/token/refresh/ownership; PR-2 resolver predicate boundaries + independent grants + D11 DB isolation + discovery (list/search/playback); PR-3 cash state machine (duplicate confirm 409, atomicity, targeted refund matrix, invoice QR, retention, audit); PR-4 school-mode parity + individual learning pass; PR-5 web E2E + bundle isolation; PR-6 admin permission enforcement; PR-7 kill-switch drill + full regression + ZATCA verification.
4. Manual testing instructions + UI screenshots accompany each PR (§13 template).

---

## 12. Migration, rollback & feature flags

- **Additive-only migrations**; the single existing-column change is `AuditLog.actorId → NULL` (safe `DROP NOT NULL`). No existing RLS policy modified (D11 adds restrictive ones).
- **Flags:** API kill switch `INDIVIDUALS_ENABLED`; mobile `EXPO_PUBLIC_INDIVIDUAL_AUTH`; admin workspace visibility via `INDIVIDUALS_*`. Rollback: revert API image (additive tables inert), flip mobile flag, unpublish web section — **orders/entitlements/audit/invoices persist untouched**; re-enable resumes everything.
- **Deploy order:** server (PR-1→3) → web (PR-5/6) → mobile (PR-4) with flags; each phase ships behind flags so production is always safe mid-rollout.

---

## 13. Execution protocol (mandatory — the implementing agent follows this verbatim)

1. Inspect the repository before each phase; keep this plan as the single source of truth.
2. **One phase at a time.** Implement only the minimum necessary changes; no overengineering, no premature abstractions, no duplicated functionality, no unrelated changes, no scope expansion.
3. Create each feature branch **from the latest `main`**.
4. Run relevant unit/integration/regression tests + typechecks + builds before proposing review.
5. Commit and push; open a **GitHub PR targeting `main`** containing: implementation summary · acceptance criteria (from §10) with actual test results · manual testing instructions · UI screenshots where applicable · known risks · rollback instructions.
6. **Stop and wait for owner review.** Address feedback within the same branch/PR. **Never merge without explicit owner approval.**
7. Start the next phase **only after the previous PR is approved and merged**.
8. Update the progress tracker (§14) at every step.

## 14. Implementation progress tracker (updated per phase; latest state at top)

| PR | Branch | Status | PR link | Review outcome |
| --- | --- | --- | --- | --- |
| PR-1 Individual Authentication & Learner Profiles | `pr-1-identity-profiles` | **Merged — PR #34 approved** | [#34](https://github.com/cgdmohamed/alif-lms/pull/34) | Approved |
| PR-2 Entitlements & Course Access Resolver | `pr-2-entitlements-resolver` | **Merged — PR #35 approved** | [#35](https://github.com/cgdmohamed/alif-lms/pull/35) | Approved |
| PR-3 Course Catalog, Orders & Cash Payment | `pr-3-catalog-orders-cash` | **Merged — PR #36 approved** | [#36](https://github.com/cgdmohamed/alif-lms/pull/36) | Approved |
| PR-4 Mobile Login Switch & Learning Integration | `pr-4-mobile-auth-switch` | **Merged — PR #37 approved** | [#37](https://github.com/cgdmohamed/alif-lms/pull/37) | Approved |
| PR-5 Unified Website & Checkout | `pr-5-website-checkout` | **Merged — PR #38 approved** | [#38](https://github.com/cgdmohamed/alif-lms/pull/38) | Approved |
| PR-6 Admin Workspace & Sales Management | `pr-6-admin-workspace` | **Merged — PR #39 approved** | [#39](https://github.com/cgdmohamed/alif-lms/pull/39) | Approved |
| PR-7 QA, Security, Regression & Deployment Readiness | `pr-7-qa-regression-deploy` | **Merged — PR #40 approved** | [#40](https://github.com/cgdmohamed/alif-lms/pull/40) | Approved |
| PR-9 Staff-Assisted Account Onboarding | `pr-9-onboarding` | **In progress** — implementing | — | — |
| PR-8 Moyasar Integration (future) | `pr-8-moyasar` | Deferred by design (§0) | — | — |

---

*No application code has been written. On owner approval of this v3.2 plan, implementation begins with PR-1 (`pr-1-identity-profiles`) and stops at its PR for review.*
