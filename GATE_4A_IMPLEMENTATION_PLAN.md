# MUNZI — Gate 4A Implementation Plan (Refined Scope)
## Internal Offer Contract, Commission Precedence, Currency-Aware Fraud & Payout Gating, and Freight Feature Flag

**Plan Date:** 2026-12-03  
**Parent Roadmap:** [STAGE_4_IMPLEMENTATION_ROADMAP.md](file:///c:/PROJECTS/Code/Munzi/STAGE_4_IMPLEMENTATION_ROADMAP.md)  
**Architecture Assessment:** [STAGE_4_ARCHITECTURE_ASSESSMENT.md](file:///c:/PROJECTS/Code/Munzi/STAGE_4_ARCHITECTURE_ASSESSMENT.md)  
**Primary Runtime:** TypeScript / Node.js (preserving polyglot boundaries: Python intelligence in Gate 4B, Go auctions in Gate 4E; zero unnecessary rewrites)  
**Status:** Scope refined — awaiting explicit approval before any code edits, schema changes, or migrations.

---

## 1. Precise Gate 4A Scope

Gate 4A is strictly focused on **four** core financial, authorization, and UI-safety objectives:

1. **Internal Offer Contract Fix:**
   - Expose `GET /api/v1/internal/offers/:id` in `product-service`, protected by `requireInternalCaller` (`backend/shared/http/service-auth.middleware.ts`, requiring signed `x-internal-identity` carrying an `svc` claim).
   - Return full operational fields (`stock`, `reserved`, `availableStock`, `sellerSku`, `moq`, `wholesaleTiers`, `condition`, `currency`, `product.id`, `product.name`, `product.status`, `product.categoryId`, `product.category.commissionFeePercent`, `product.thumbnail`, `product.images`, `variant.id`, `variant.sku`, `variant.weightKg`).
   - Keep external routes (`GET /api/v1/offers/:id`, `GET /api/v1/public/offers/:id`, `GET /api/v1/products/:id/offers`) strictly sanitized via `toPublicOffer()` / `toPublicBuyBoxOffer()`.
   - Migrate internal callers (`cart-service/src/clients/catalog.client.ts`, `checkout-service/src/services/pricing.service.ts`, `order-service/src/clients/catalog.client.ts`) from `/api/v1/public/offers/:id` to `/api/v1/internal/offers/:id` using `signServiceIdentity()`.
2. **Commission Precedence & Immutable Snapshots (Decision 1):**
   - Implement explicit 4-tier resolution without duplicating existing canonical models (`Category.commissionFeePercent` stays in `product-service`; `Store.commissionRate` stays in `marketplace-service`):
     1. **Admin-approved seller/category override** (`SellerCommissionOverride` in `marketplace-service`: exact `(sellerId, categoryId)` match takes priority over seller-wide `(sellerId, categoryId = NULL)` override within active date window).
     2. **Category default commission** (`product-service` `Category.commissionFeePercent`).
     3. **Store default commission** (`marketplace-service` `Store.commissionRate`).
     4. **Platform default commission** (`DEFAULT_PLATFORM_COMMISSION_RATE = 0.125` / `12.5%`).
   - Resolve at the order/checkout boundary per line item / sub-order, explicitly normalizing percentage (`0..100`) vs decimal fraction (`0..1`), and persist immutable snapshots (`commissionRate`, `commissionSource`, `platformCommission`, `vendorShare`) on `OrderItem` / `SubOrder` (`order-service`) and `PlatformCommissionEntry` / `VendorLedgerEntry` (`payment-service`).
   - Preserve all historical orders and financial ledger rows untouched.
   - Replace session-memory `commissionOverrides` in `frontend/admin-panel/src/api/verification.api.ts` with authenticated `/api/v1/admin/marketplace/commission-overrides` persistence.
3. **Currency-Aware Fraud Detection & Payout Gating (Decision 2):**
   - Upgrade `fraud-service` to evaluate risk in `UGX` as the primary local reference currency while supporting multi-currency inputs via `currency-service` (with bounded static fallback if `currency-service` is degraded). Replace USD-era literals (`500`, `1000`) with UGX-calibrated rules and configurable limits.
   - Protect `POST /api/v1/fraud/score` with `requireInternalCaller` (`svc` claim required; currently unguarded). Persist `userId`, `currency`, `amount`, `amountUGX`, `exchangeRate`, `paymentMethod`, `assessmentMode` (`LIVE | DEGRADED_FALLBACK`). Capture admin `reviewedBy` from `res.locals.userId` and emit Kafka events (`fraud.review_required`, `fraud.case_resolved`).
   - Connect `fraud-service` into `checkout-service` (post-inventory-hold / pre-payment) and `payment-service`:
     - `BLOCK` -> reject checkout immediately (`403`/`422`), unwind inventory holds, never charge payment.
     - `REVIEW` -> require review queue; create mandatory risk-review payout hold in `payment-service` (and reject/step-up orders exceeding `FRAUD_REVIEW_MAX_ORDER_UGX` if configured) — never auto-approve suspicious orders.
     - **Degraded outage behavior:** When `fraud-service` is unreachable/times out, allow low-value transactions at or below `FRAUD_DEGRADED_ALLOW_MAX_UGX` tagged `DEGRADED_FALLBACK` (queued for async review) so legitimate small purchases are not universally halted; transactions above `FRAUD_DEGRADED_ALLOW_MAX_UGX` are NOT auto-approved — they receive a mandatory `DEGRADED_HIGH_VALUE` review/payout hold (and block above `FRAUD_DEGRADED_HARD_BLOCK_UGX`).
   - Enforce payout release gating in `payment-service` (`releaseSubOrderVendorFunds`, `escrowService.releaseEscrow`, `payoutService.approvePayout`): prevent releasing vendor funds from any order whose mandatory fraud review (`REVIEW`, `BLOCK`, `DEGRADED_HIGH_VALUE`) remains unresolved until an admin updates the case to `ALLOW`.
4. **Freight Containers Feature Flag (Decision 3):**
   - Gate `ContainerFreightTracker` / `'freight'` tab in `frontend/admin-panel/src/pages/ContainersAdminPage.tsx` and `containers.api.ts` behind `VITE_ENABLE_FREIGHT_CONTAINERS` (default `false` / disabled). Preserve all existing merchandising `container-service` tabs (`containers`, `upload`, `csv`, `db`, `nominations`). Do not build a duplicate shipment-tracking system.

### Explicitly Moved Out of Gate 4A (Preserved in Stage 4 Roadmap)
To avoid bloating Gate 4A and prevent risky edits across unrelated subsystems:
- **Payment disbursement reconciliation worker** -> Moved to **Gate 4C** (`payment-service` payout/COD settlement track).
- **`inventory-service` `TS2556` test cleanup** -> Moved to **Gate 4D** (test & E2E hardening track).
- **`AdminAuditLog` & `/admin/activity-log` API (`auth-service`)**, **Kafka event consolidation (retiring RabbitMQ dual paths)**, **`container-service` initial Prisma migration**, and **`search-service` Docker Compose cleanup** -> Moved to **Gate 4G** (Operational Hygiene, Security Auditability & CI Readiness).

---

## 2. Authoritative Ownership of Calculations & Risk Decisions

| Concern | Authoritative Service (Single Source of Truth) | Boundary Consumers / Enforcers | Explicit Non-Owner Rule |
|---|---|---|---|
| **Offer Operational Stock, SKU, Weight & Category Link** | `product-service` (`muni_products` via `GET /api/v1/internal/offers/:id`) | `cart-service`, `checkout-service`, `order-service` | Shoppers only see sanitized `toPublicOffer()` without raw `stock`, `reserved`, or `sellerSku`. |
| **Category Default Commission (`%`)** | `product-service` (`Category.commissionFeePercent`) | `order-service` (via internal offer lookup) | No duplicate category commission table in `marketplace-service`, `order-service`, or `payment-service`. |
| **Store Default Commission (`%`) & Seller/Category Overrides (`%`)** | `marketplace-service` (`Store.commissionRate`, `SellerCommissionOverride` in `muni_marketplace`) | `order-service` (`resolveCommission` call), `admin-panel` (`verification.api.ts`) | `auth-service`, `product-service`, and `payment-service` do **not** store mutable store rates or override rules. |
| **Per-Order Commission Rate Selection & Split Math** | `order-service` (`order.service.ts` at order creation) | `checkout-service` forwards authoritative `vendorShare`, `platformCommission`, `commissionRate`, `commissionSource` to `payment-service` | `payment-service` `linkSubOrders` records `order-service`'s snapshot rather than recomputing independently. |
| **Ledger Persistence & Escrow / Payout Enforcement** | `payment-service` (`muni_payment`: `PlatformCommissionEntry`, `VendorLedgerEntry`, `EscrowHold`, `VendorPayout`, `FraudPayoutHold`) | `payout.service.ts`, `split.service.ts`, `escrow.service.ts` | `order-service` and `fraud-service` never mutate `VendorBalance`. |
| **Risk Scoring, Thresholds & Admin Review Verdicts** | `fraud-service` (`muni_fraud`: `FraudCase`) | `checkout-service` (pre-payment gate), `payment-service` (payout hold gate) | `checkout-service` does not invent ad-hoc fraud rules; `payment-service` never overrides a `fraud-service` `REVIEW`/`BLOCK` verdict. |
| **Currency Conversion Reference** | `currency-service` (`UGX` base target) | `fraud-service` (`amount -> amountUGX`), `payment-service` | Static FX fallback used strictly when `currency-service` is unreachable, never treated as authoritative settlement rate. |

---

## 3. Dependency Order & Conflict-Safe Execution Sequence

> **Concurrency Guardrail:** Shared money-path files (`checkout.saga.ts`, `pricing.service.ts`, `order.service.ts`, `order.model.ts`, `split.service.ts`, `escrow.service.ts`, `payout.service.ts`) MUST NOT be edited concurrently across parallel streams. Parallelism is restricted to disjoint edge services in Step 1.

```mermaid
flowchart TD
    subgraph S1["Step 1: Parallel Edge Services & UI Flag (Disjoint Files)"]
        T1["1A: product-service GET /internal/offers/:id + tests"]
        T2["1B: marketplace-service SellerCommissionOverride + /internal/commission/resolve"]
        T3["1C: fraud-service UGX calibration + currency conversion + Kafka events + requireInternalCaller"]
        T4["1D: admin-panel Freight Containers feature flag (Decision 3)"]
    end

    subgraph S2["Step 2: Sequential Money-Path Core 1 — Offer Contract & Commission Precedence"]
        W2["cart-service -> checkout pricing.service -> order-service snapshot -> checkout.saga Step 4b -> payment-service split snapshot -> admin-panel verification.api"]
    end

    subgraph S3["Step 3: Sequential Money-Path Core 2 — Fraud Gate & Payout Hold"]
        W3["checkout.saga Step 2c fraud check & degraded fallback -> payment-service FraudPayoutHold & release/payout block -> fraud.case_resolved release handler"]
    end

    subgraph S4["Step 4: Cross-Service Integration, E2E & Audit Verification"]
        V1["Gateway routing + real HTTP/DB multi-service integration tests + backend/e2e + Gate 4A Independent Audit"]
    end

    T1 --> W2
    T2 --> W2
    W2 --> W3
    T3 --> W3
    W3 --> V1
    T4 --> V1
```

### Detailed Step-by-Step Dependencies
1. **Step 1 (Safe Parallelism — Zero Shared File Overlap):**
   - `1A` (`product-service`): Add `GET /api/v1/internal/offers/:id` + authorization tests.
   - `1B` (`marketplace-service`): Add `SellerCommissionOverride` Prisma model + migration (`muni_marketplace`), admin CRUD, `/internal/commission/resolve`, and `requireInternalCaller` middleware export.
   - `1C` (`fraud-service`): Add `muni_fraud` additive migration (`user_id`, `currency`, `amount`, `amount_ugx`, `exchange_rate`, `payment_method`, `assessment_mode`), `currency-service` client, UGX rule calibration, `requireInternalCaller` on `/fraud/score`, `reviewedBy` fix, Kafka publisher (`fraud.review_required`, `fraud.case_resolved`).
   - `1D` (`frontend/admin-panel`): Feature-flag `'freight'` tab & `ContainerFreightTracker` behind `VITE_ENABLE_FREIGHT_CONTAINERS` (default `false`).
2. **Step 2 (Sequential on `cart` -> `checkout` -> `order` -> `payment` -> `admin-panel`):**
   - Requires `1A` & `1B` contracts.
   - Switch `cart-service`, `checkout-service` (`pricing.service.ts`), and `order-service` (`catalog.client.ts`) to `GET /api/v1/internal/offers/:id` with `signServiceIdentity`.
   - Implement Decision 1 commission resolution (`Override > Category > Store > Platform 12.5%`) in `order-service`, normalize `%` to decimal fraction (`percent / 100`), store immutable snapshot fields on `OrderItem` / `SubOrder`, forward them through `checkout.saga.ts` Step 4b to `payment-service` `linkSubOrders`, persist on `PlatformCommissionEntry`, and wire `admin-panel` `verification.api.ts`.
3. **Step 3 (Sequential on `checkout.saga.ts` & `payment-service`):**
   - Requires `1C` AND completion of Step 2 edits to `checkout.saga.ts` / `payment-service`.
   - Wire `checkout.saga.ts` Step 2c (`fraud-service` check + degraded fallback), pass risk hold indicator on payment/escrow creation, persist `FraudPayoutHold` in `muni_payment` (migrated additively), block `releaseSubOrderVendorFunds` / `escrowService.releaseEscrow` / `payoutService.approvePayout` when any order/sub-order has an unresolved hold, and consume `fraud.case_resolved` (`ALLOW`) to release eligible holds idempotently.
4. **Step 4 (Verification & Gateway Routes):**
   - Mount `/api/v1/admin/marketplace/commission-overrides` & verify `/api/v1/admin/fraud/*` in `api-gateway` (`admin.routes.ts`), confirm `/api/v1/internal/*` is unreachable externally, and run unit + real multi-service integration + `backend/e2e` suites.

---

## 4. Affected Services, Schemas, APIs & Frontend Components

| Layer | File / Target | Change Summary |
|---|---|---|
| **`product-service`** | `src/app.ts`, `src/controllers/offer.controller.ts`, `src/services/offer.service.ts` | Add `GET /api/v1/internal/offers/:id` with `requireInternalCaller` (`svc` required) + `category.commissionFeePercent`. |
| **`marketplace-service`** | `prisma/schema.prisma`, new additive migration, `src/middleware/auth.middleware.ts`, `src/routes/index.ts`, `src/services/commission.service.ts` | Add `SellerCommissionOverride` model (`muni_marketplace`), `GET /api/v1/internal/commission/resolve` (`requireInternalCaller`), `/api/v1/admin/marketplace/commission-overrides` (`requireAdmin`). |
| **`cart-service`** | `src/clients/catalog.client.ts` | Call `GET /api/v1/internal/offers/:id` with signed `signServiceIdentity(..., 'cart-service')`. |
| **`checkout-service`** | `src/services/pricing.service.ts`, `src/saga/checkout.saga.ts`, `src/models/checkout.model.ts` | Use `/internal/offers/:id`; add Step 2c `fraud-service` pre-payment check + degraded fallback; forward `commissionRate`/`commissionSource` & risk hold status to `order-service` / `payment-service`. |
| **`order-service`** | `src/clients/catalog.client.ts`, `src/clients/marketplace.client.ts` (new), `src/models/order.model.ts`, `src/models/order.schema.ts`, `src/services/order.service.ts` | Use `/internal/offers/:id`; resolve 4-tier commission per line (`percentToFraction`), reconcile rounding on `SubOrder`, persist immutable snapshot fields without changing legacy orders. |
| **`payment-service`** | `prisma/schema.prisma`, new additive migration, `src/controllers/payment.controller.ts`, `src/services/split.service.ts`, `src/services/escrow.service.ts`, `src/services/payout.service.ts`, `src/consumers/fraud.consumer.ts` (new) | Persist `commissionSource` on `PlatformCommissionEntry`; add `FraudPayoutHold` table; block `releaseSubOrderVendorFunds`, `releaseEscrow`, and `approvePayout` when unresolved `FraudPayoutHold` exists for order/vendor; consume `fraud.case_resolved`. |
| **`fraud-service`** | `prisma/schema.prisma`, new additive migration, `src/routes/index.ts`, `src/controllers/fraud.controller.ts`, `src/services/fraud.service.ts`, `src/services/currency.client.ts` (new) | Protect `POST /fraud/score` with `requireInternalCaller`; convert multi-currency to UGX; UGX thresholds; store `amountUGX`, `exchangeRate`, `assessmentMode`; capture `reviewedBy` from `res.locals.userId`; emit Kafka events. |
| **`api-gateway`** | `src/routes/admin.routes.ts` | Mount `/marketplace/commission-overrides` (`targets.marketplace`); verify `/fraud` admin route alignment; confirm zero external `/internal/*` route exposure. |
| **`admin-panel`** | `src/api/verification.api.ts`, `src/pages/ContainersAdminPage.tsx`, `src/api/containers.api.ts`, `vite-env.d.ts` | Wire `commissionOverrides` CRUD to real API; gate Freight Containers tab & tracker behind `VITE_ENABLE_FREIGHT_CONTAINERS=false`. |

---

## 5. Financial Controls, Concurrency, Idempotency, Auth & Rollback

### 5.1 Unit Normalization & Rounding Policy (Decision 1)
- **Canonical Input Units:** `Category.commissionFeePercent` (`0..100`%) and `Store.commissionRate` (`0..100`%) and `SellerCommissionOverride.commissionRatePercent` (`0..100`%) are percentages. `Order`, `SubOrder`, and `PlatformCommissionEntry` store decimal fraction (`0.0000`–`1.0000`, e.g., `12.5%` -> `0.1250`).
- **Conversion:** Shared helper `percentToFraction(percent)` divides by `100` rounded cleanly to 4 decimal places (`Decimal(6,4)`). Validate `0 <= percent <= 100`.
- **0% Commission Category Handling:** Clarify explicitly in `product-service`: `Category.commissionFeePercent` defaults to `0.00`. Since `0.00` today means "not configured" on existing categories unless explicitly set (or zero-commission promo), resolution treats `commissionFeePercent > 0` as configured Category Default unless an explicit `categoryCommissionConfigured` boolean or override exists (keeping zero breaking changes to existing categories).
- **Sub-Order Mixed-Category Reconciliation:** When one vendor sub-order contains items from different categories, compute `netLineAmount = lineTotal - allocatedLineDiscount` (largest-remainder via existing `shared/utils/discount-allocation.ts`), compute `lineCommission = Math.round(netLineAmount * lineRate)` per item, sum `platformCommission = sum(lineCommission)`, derive `vendorShare = netSubtotal - platformCommission`, and record weighted effective `commissionRate = round4(platformCommission / netSubtotal)` + `commissionSource` (`MIXED_ITEMS` if items differ, or the single item source). Guarantee `vendorShare + platformCommission === netSubtotal` strictly.

### 5.2 Idempotency, Concurrency & Risk Payout Gating (Decision 2)
- **Checkout Redrive Safety:** `checkout.saga.ts` caches fraud assessment outcome on `CheckoutSession` (`fraudAssessment: { decision, score, assessmentMode, assessedAt }`) and passes deterministic `orderId = session.id` to `POST /api/v1/fraud/score` (`FraudCase.orderId` `@id` upsert). Re-driving `confirmPayment` does not trigger duplicate `FraudCase` rows or duplicate `FraudPayoutHold` rows.
- **Payout Hold Concurrency:**
  - `FraudPayoutHold` keyed uniquely on `orderId` (status: `ACTIVE | CLEARED | CONFIRMED_FRAUD`).
  - `paymentSplitService.releaseSubOrderVendorFunds()` and `escrowService.releaseEscrow()` check `FraudPayoutHold` inside `prisma.$transaction`: if `ACTIVE` (for `orderId`) or `CONFIRMED_FRAUD`, **refuse release** (leaving funds safely in `pendingBalance` / `in_escrow`) even when `order.delivered` arrives!
  - Furthermore, if a vendor already has available balance from *other* clean orders alongside a held order, `VendorBalance.pendingBalance` retains the disputed/reviewed order's funds (`VendorLedgerEntry` cannot transition `pending -> available` while `FraudPayoutHold` is `ACTIVE`).
  - Only an admin calling `PATCH /api/v1/admin/fraud/cases/:id` -> `ALLOW` emits `fraud.case_resolved`, clearing `FraudPayoutHold -> CLEARED` and triggering idempotent release of eligible delivered sub-orders!
- **Degraded Outage Policy:** Bounded 2,500ms timeout on `fraud-service` in `checkout-service`. If `fraud-service` fails/times out:
  - Convert checkout `total` to `UGX` (using session/pricing rate or conservative static table).
  - If `amountUGX <= FRAUD_DEGRADED_ALLOW_MAX_UGX` (default `500_000` UGX): continue checkout tagged `DEGRADED_FALLBACK`, enqueue async scoring job/event.
  - If `amountUGX > FRAUD_DEGRADED_ALLOW_MAX_UGX` and `<= FRAUD_DEGRADED_HARD_BLOCK_UGX` (default `5_000_000` UGX): allow authorized payment into escrow ONLY with a mandatory `ACTIVE` `FraudPayoutHold` (`DEGRADED_HIGH_VALUE`) queued for human clearance before seller release.
  - If `amountUGX > FRAUD_DEGRADED_HARD_BLOCK_UGX`: reject (`503 RISK_VERIFICATION_UNAVAILABLE`) so multi-million UGX orders cannot exploit outage windows.

### 5.3 Internal Service Authentication & Authorization
- All newly created internal routes (`product-service` `GET /api/v1/internal/offers/:id` and `marketplace-service` `GET /api/v1/internal/commission/resolve`) and `fraud-service` `POST /api/v1/fraud/score` **must** use `requireInternalCaller` from `backend/shared/http/service-auth.middleware.ts`.
- Verified security properties of `requireInternalCaller`:
  - Returns `503` if `INTERNAL_IDENTITY_SECRET` is unset/weak (never falls back to trusting plain headers).
  - Returns `401` if `x-internal-identity` JWT is missing, expired, or forged.
  - Returns `403 INTERNAL_ONLY` if `svc` claim is absent (preventing browser shoppers with valid gateway tokens from hitting internal endpoints).
- `api-gateway` **must never** mount `/internal/*` prefixes in `customer.routes.ts`, `seller.routes.ts`, or `admin.routes.ts`.
- All admin override & fraud review mutations enforce `requireRole('ROLE_ADMIN', 'ROLE_SUPER_ADMIN')` and bind `approvedBy` / `reviewedBy` from gateway-verified `res.locals.userId`.

### 5.4 Database Migration & Rollback Safety
- Before running any Gate 4A migrations, take verified `pg_dump -Fc` backups of `muni_marketplace`, `muni_fraud`, and `muni_payment`.
- All Prisma migrations (`muni_marketplace`, `muni_fraud`, `muni_payment`) are strictly **additive** (`CREATE TABLE`, `ADD COLUMN ... NULL` or safe `DEFAULT`).
- **Rollback Plan:**
  - Feature/code rollback: reverting service containers remains backwards-compatible with additive nullable columns (`ignore` unused columns in prior code; `VITE_ENABLE_FREIGHT_CONTAINERS=false` cleanly hides UI).
  - Zero destructive `DROP` migrations during Gate 4A; historical `orders`, `vendor_ledger_entries`, and `platform_commission_entries` remain immutable.

---

## 6. Test Requirements (Unit, Live Service-to-Service Integration & E2E)

1. **Unit Tests (Fast Mocked Logic & Boundary Edge Cases):**
   - `product-service`: `/internal/offers/:id` rejects missing/forged/non-`svc` tokens (`401`/`403`/`503`) and returns complete stock/reserved/category fields to signed callers; public `/offers/:id` and `/public/offers/:id` still redact internal fields.
   - `marketplace-service`: override precedence (`seller+category` > `seller global` > `Store.commissionRate`), expired/inactive override filtering, bounds validation (`0..100%`).
   - `order-service`: `% -> fraction` math, 4-level precedence fallback chain, mixed-category sub-order reconciliation (`vendorShare + platformCommission === netSubtotal`), non-mutation of legacy orders.
   - `fraud-service`: multi-currency UGX conversion (`USD`, `KES`, `UGX`), UGX threshold triggers, `reviewedBy` attribution, degraded fallback boundaries (`<= 500k`, `500k..5M`, `> 5M`).
   - `payment-service`: `FraudPayoutHold` blocks `releaseSubOrderVendorFunds` & `releaseEscrow` while `ACTIVE`; `fraud.case_resolved (ALLOW)` unblocks release idempotently; historical splits unaffected.
   - `frontend/admin-panel`: `ContainersAdminPage` & `verification.api` tests verifying Freight tab stays hidden when flag is `false` and merchandising tabs remain rendered.

2. **Real Service-to-Service Integration Tests (Live HTTP + Real Test DBs — Not Mocked Doubles):**
   - Boot real Express app instances of `product-service`, `marketplace-service`, `order-service`, `fraud-service`, and `payment-service` (connected to isolated Postgres/Mongo/Redis test schemas/DBs with real `INTERNAL_IDENTITY_SECRET`):
     - **Integration Test 1 (Internal Offer Contract):** `cart-service` / `order-service` `fetchOffer()` over HTTP fails if calling unprivileged route and succeeds against real `product-service` `GET /api/v1/internal/offers/:id`, receiving true `stock`, `reserved`, `availableStock`, and `category.commissionFeePercent`.
     - **Integration Test 2 (Live Commission Precedence Chain):** Create real `Category` (`10%`), `Store` (`5%`), and `SellerCommissionOverride` (`7.5%`); execute `checkout` -> `order-service` -> `payment-service` `linkSubOrders`; assert exact persisted rows in MongoDB `orders` and PostgreSQL `platform_commission_entries` + `vendor_ledger_entries`. Toggle override inactive and confirm next order uses `Category` (`10%`), verifying previous order snapshot stays `7.5%`.
     - **Integration Test 3 (Live Fraud -> Checkout -> Payout Hold -> Admin Clearance):** Submit high-risk UGX order triggering real `fraud-service` `REVIEW` -> confirm `checkout-service` creates order + `FraudPayoutHold` in `muni_payment`; emit order `delivered` event -> confirm `VendorBalance.availableBalance` stays `0` (`pendingBalance` unchanged); admin resolves `FraudCase` to `ALLOW` -> confirm `FraudPayoutHold` clears and `VendorBalance.availableBalance` unlocks cleanly.
     - **Integration Test 4 (Degraded Fraud Outage Fallback):** Point `FRAUD_SERVICE_URL` to closed port; verify `300,000 UGX` order succeeds tagged `DEGRADED_FALLBACK`, `1,500,000 UGX` order enters `DEGRADED_HIGH_VALUE` payout hold, and `6,000,000 UGX` order fails closed (`503`).
     - **Integration Test 5 (`api-gateway` Security):** Verify `GET /api/v1/internal/offers/off_1` returns `404` at `api-gateway`, and `/api/v1/admin/marketplace/commission-overrides` rejects non-admins (`401`/`403`) while proxying admins (`200`).

3. **Full-Stack E2E (`backend/e2e`):**
   - Add `backend/e2e/gate-4a.flow.test.ts` validating live Compose stack end-to-end: admin sets commission override -> buyer purchases offer -> verify exact commission snapshot in DB -> flagged risk order blocks seller payout until admin review approves.

---

## 7. Gate 4A Acceptance Criteria

Gate 4A is complete ONLY when an independent read-only audit confirms all of the following:
1. All internal offer consumers (`cart-service`, `checkout-service`, `order-service`) use `GET /api/v1/internal/offers/:id` with signed `svc` authentication; external public offer routes remain sanitized (`sellerSku`, `stock`, `reserved` stripped) and `/internal/*` is unreachable through `api-gateway`.
2. Commission resolution strictly enforces `Override -> Category -> Store -> Platform (12.5%)` with verified `%`-to-fraction accuracy, single canonical rate ownership (no duplicate rate tables), immutable snapshots on new orders/ledgers, and **0 modifications** to historical financial rows.
3. Fraud evaluation converts multi-currency orders to UGX, integrates with checkout and payment flows, applies bounded degraded fallback during simulated outages, and blocks seller payout/escrow release until mandatory risk reviews are resolved to `ALLOW`.
4. `admin-panel` Freight Containers (`ContainerFreightTracker` / `'freight'` tab) is gated behind `VITE_ENABLE_FREIGHT_CONTAINERS=false` by default while all merchandising container workflows work normally.
5. All unit tests, real service-to-service integration tests, TypeScript builds, and `prisma validate` / `migrate status` checks pass with zero regressions.

---

Stopped as instructed. Awaiting explicit implementation approval before executing **Step 1 of Gate 4A**.
