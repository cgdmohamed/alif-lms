# TODO

## Whiteboard

Implemented as a **native LiveKit video source**, not as a separate collaborative system. Excalidraw is embedded in the admin studio, its scene is rendered into a dedicated 1080p canvas, and that canvas is captured with `HTMLCanvasElement.captureStream()` and published through the existing room as `Track.Source.ScreenShare`. Learners and Room Composite Egress receive it like any other screen share.

Deliberately out of scope (do not add):

- Yjs/Hocuspocus or any collaboration server: the board is local to the broadcaster.
- WebViews, extra databases, separate whiteboard recordings, or post-processing.
- Exposing LiveKit tokens, room names, or participant identities through board state.

Future polish (optional): persist a broadcaster's board between sessions, and add a shared-annotation mode if a real use case appears.

## Unified Platform — «ألف للأفراد» (Individuals / B2C channel)

Plan v3.2 (implementation edition, cash-only) — architecture approved; implementation phases start on the owner's explicit go. Full plan: [`docs/UNIFIED_PLATFORM_PLAN.md`](docs/UNIFIED_PLATFORM_PLAN.md) (§14 holds the detailed tracker; keep this table in sync per phase).

Workflow: one phase at a time · branch from latest `main` · PR with test results + manual instructions + rollback · **owner review gates every merge** · no scope expansion.

| Phase | Branch | Status |
| --- | --- | --- |
| PR-1 Individual Authentication & Learner Profiles | `pr-1-identity-profiles` | **Merged — PR #34 approved** | [#34](https://github.com/cgdmohamed/alif-lms/pull/34) |
| PR-2 Entitlements & Course Access Resolver | `pr-2-entitlements-resolver` | **Merged — PR #35 approved** | [#35](https://github.com/cgdmohamed/alif-lms/pull/35) |
| PR-3 Course Catalog, Orders & Cash Payment | `pr-3-catalog-orders-cash` | **Merged — PR #36 approved** | [#36](https://github.com/cgdmohamed/alif-lms/pull/36) |
| PR-4 Mobile Login Switch & Learning Integration | `pr-4-mobile-auth-switch` | **Merged — PR #37 approved** | [#37](https://github.com/cgdmohamed/alif-lms/pull/37) |
| PR-5 Unified Website & Checkout | `pr-5-website-checkout` | **Merged — PR #38 approved** | [#38](https://github.com/cgdmohamed/alif-lms/pull/38) |
| PR-6 Admin Workspace & Sales Management | `pr-6-admin-workspace` | **Merged — PR #39 approved** | [#39](https://github.com/cgdmohamed/alif-lms/pull/39) |
| PR-7 QA, Security, Regression & Deployment Readiness | `pr-7-qa-regression-deploy` | **Merged — PR #40 approved** | [#40](https://github.com/cgdmohamed/alif-lms/pull/40) |
| PR-9 Staff-Assisted Account Onboarding | `pr-9-onboarding` | **In review — PR #41** | [#41](https://github.com/cgdmohamed/alif-lms/pull/41) |
| PR-8 Moyasar Integration | `pr-8-moyasar` | Deferred by design (future independent enhancement) |

Key invariants (security/data integrity — never simplify away): individual auth = email/password + learner profiles (never student codes); access = runtime entitlements `startsAt <= now < expiresAt ∧ revokedAt IS NULL` (never licenses); virtual school = internal compatibility layer only; per-order/per-seat idempotent provisioning with targeted refund revocation; D11 in-tenant isolation; `INDIVIDUALS_ENABLED` / `EXPO_PUBLIC_INDIVIDUAL_AUTH` kill switches; financial records never hard-deleted.

Deferred out of the initial release: Moyasar & online payment attempts, webhooks + automated reconciliation, automated refunds, coupons & marketing codes, accountless redemption + guest accounts, abandoned-checkout reminders, buyer notification center, conversion tracking (pixels/UTM/sale events), sales reports.

Post-merge ops (main): admin «المبيعات» supports 4 manual order modes (مسودة/DRAFT, بانتظار الدفع/PENDING_PAYMENT, مدفوعة/PAID, هدية/GIFT). Gifts are zero-value tracked rows (no invoice/VAT) granting MANUAL entitlements; sales-report revenue rule = `status=PAID AND kind!=GIFT` (DRAFT/PENDING/GIFT/CANCELLED/REFUNDED/REVOKED never count as revenue). Additive migration `20261224000000_draft_gift_orders` applied.

Next action: owner reviews/merges PR-9 (#41). PR-8 Moyasar remains deferred by design.
