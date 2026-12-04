# MUNZI — Stage 4 Implementation Roadmap

**Document Date:** 2026-12-03  
**Companion Assessment:** [STAGE_4_ARCHITECTURE_ASSESSMENT.md](file:///c:/PROJECTS/Code/Munzi/STAGE_4_ARCHITECTURE_ASSESSMENT.md)  
**Gate 4A Detailed Plan:** [GATE_4A_IMPLEMENTATION_PLAN.md](file:///c:/PROJECTS/Code/Munzi/GATE_4A_IMPLEMENTATION_PLAN.md)  
**Repository:** `c:\PROJECTS\Code\Munzi`  
**Status:** Architectural decisions (`1`–`3`) approved; Gate 4A detailed plan prepared and awaiting execution approval.

---

## 1. Stage 4 Strategic Principles

1. **Close Broken Financial & Trust Loops Before Adding New Paradigms:** Fix hardcoded `12.5%` commissions, COD cash-to-payout settlement, UGX-calibrated fraud checks, and hardcoded analytics before building auctions or RFQs.
2. **Authentic Polyglot Workload Placement:**
   - **TypeScript/Node.js:** Keep transactional core, gateway, auth, catalogue, checkout, orders, payments, logistics, disputes, B2B/C2C orchestration.
   - **Python:** Activate genuine intelligence/ML/analytics pipelines (`recommendation-service`, `analytics-service`, ML fraud anomaly scoring, pricing intelligence) and **retire** duplicate Python CRUD prototypes in `user-service` and `currency-service`.
   - **Go:** Introduce a dedicated Go service (`auction-service`) solely where sub-millisecond deterministic concurrency and real-time WebSocket fan-out genuinely justify it (eBay-style proxy bidding & soft-close auctions). Avoid artificial rewrites of existing services.
3. **Every Feature Verified End-to-End Against Live Stores:** No mocked dashboard feeds, unrouted prototype pages, or untested multi-service state machines.
4. **No Schema Coupling Regression:** Preserve existing Prisma migration discipline, pre-migration backups, and non-destructive additive migrations.

---

## 2. Gate Dependency & Parallelism Topology

```mermaid
flowchart TD
    G4A["Gate 4A: Financial Integrity, Commission Wiring, Fraud UGX Calibration & Infra Cleanup (TS)"] --> G4B["Gate 4B: Python Intelligence Activation — Analytics, Recommendations, Fraud ML & Pricing (Python)"]
    G4A --> G4C["Gate 4C: PUDO Checkout Wiring, COD Settlement Loop & Surface Unmocking (TS + Web + Mobile)"]
    G4A --> G4D["Gate 4D: Multi-Vendor E2E Hardening, Chat Best-Offer Redemption & Buy Box v2 (TS)"]
    G4D --> G4E["Gate 4E: Real-Time Auctions & Proxy Bidding Engine (Go + Web + Mobile)"]
    G4C --> G4F["Gate 4F: B2B Wholesale Checkout, RFQ Marketplace & Milestone Trade Assurance (TS + Web + Seller)"]
    G4B --> G4G["Gate 4G: C2C Used-Item Grading, Backup Coverage & Production Readiness (TS + Python + Go + Ops)"]
    G4E --> G4G
    G4F --> G4G
```

### Safe Parallel Execution Windows
- **Parallel Window 1 (Post-Gate 4A):** **Gate 4B (Python Intelligence)**, **Gate 4C (PUDO & COD Settlement)**, and **Gate 4D (Multi-Vendor E2E, Chat Offer Token & Buy Box v2)** touch disjoint services and can run concurrently once Gate 4A stabilizes commission/event contracts and Compose/CI tooling.
- **Parallel Window 2 (Post-Gate 4C & 4D):** **Gate 4E (Go `auction-service`)** and **Gate 4F (Alibaba B2B RFQ & Milestone Trade Assurance)** can execute in parallel after checkout/payment escrow primitives and multi-vendor E2E harnesses are verified.
- **Serial Prerequisites:** Gate 4A **must** land first (every downstream payment/split/fraud/CI workflow depends on accurate commissions, UGX fraud thresholds, and clean CI). Gate 4G closes all cross-cutting operational/backup/audit requirements last.

---

## 3. Polyglot Runtime & Workload Allocation Plan

| Workload / Service | Current Runtime | Stage 4 Target Runtime | Concrete Stage 4 Change |
|---|---|---|---|
| **Core Marketplace & Gateway** (29 services + `api-gateway`) | TypeScript (Node 20) | **TypeScript (Node 20)** | Retain 100%; remove dual RabbitMQ duplication cleanly onto Kafka (or formalize single-bus boundary); decommission `search-service` duplicate container. |
| `user-service`, `currency-service` | TS active + orphaned Python | **TypeScript (Node 20) only** | Archive/remove duplicate `app/`, `tests/`, `Dockerfile.python` from these two CRUD services to eliminate split-brain drift. |
| `analytics-service` | TS active (hardcoded) + orphaned Python (hardcoded) | **Python 3.12 (`FastAPI`)** | Switch `docker-compose.yml` to `Dockerfile.python`; replace hardcoded UGX mock numbers with Kafka/DB-backed OLAP aggregations, seller cohorts, GMV/refund BI & demand forecasting (`pandas`, `numpy`). |
| `recommendation-service` | TS active + orphaned Python (no ML libs) | **Python 3.12 (`FastAPI`)** | Switch `docker-compose.yml` to `Dockerfile.python`; add `numpy`, `scipy`, `scikit-learn` for collaborative filtering, FBT matrix & feature-store recommendations synced from `muni_products` + Kafka. |
| **Fraud & Risk Intelligence** (`fraud-service` + ML scorer) | TypeScript rules (USD thresholds, disconnected) | **TS API/Rules + Python ML Risk Scorer** | Recalibrate UGX rule thresholds in TS + wire synchronous pre-payment/checkout check; add Python anomaly/velocity/COD-abuse scoring service or async model endpoint fed by Kafka events. |
| **Pricing Intelligence** (`pricing-service` + worker) | TypeScript (`MATCH`/`BEAT_BY`/`PERCENTAGE`) | **TS Rule API + Python Price Intelligence Worker** | Keep seller floor/rule CRUD in TS (`pricing-service`); add Python worker computing price elasticity, Buy Box win simulation & predatory-pricing alerts over `ProductOffer` & history. |
| **Auctions & Proxy Bidding** (`auction-service`) | Does not exist (`0` Go lines) | **Go (`1.23+`)** | Build new Go microservice owning `muni_auctions` (PostgreSQL + Redis) for deterministic single-writer bid sequencing, proxy auto-bidding, anti-sniping extensions & WebSocket live bid streams. |

---

## 4. Ordered Implementation Gates

---

### Gate 4A — Financial Integrity, Commission Wiring, Fraud UGX Calibration & Infra Cleanup

**Primary Runtime:** TypeScript / Node.js  
**Depends On:** Stage 3G closure (`ACCEPT`)  
**Blocks:** Gates 4B, 4C, 4D

#### Existing vs Missing Functionality
- **Existing:** `Category.commissionFeePercent` (`product-service`), `Store.commissionRate` (`marketplace-service`), `PaymentSplitService` (`payment-service`), `VendorPayoutService` (`payout.service.ts`), `FraudService` (`fraud.service.ts`), `requireInternalCaller` (`backend/shared/http/service-auth.middleware.ts`), `admin-panel` mock hooks (`verification.api.ts`, `containers.api.ts`).
- **Missing:** Authenticated internal offer contract (`GET /api/v1/internal/offers/:id`) returning unsanitized stock/commission/weight metadata; commission precedence lookup (`Override > Category > Store > Platform`) & immutable order/ledger snapshots; currency-aware UGX fraud rules, checkout integration, bounded degraded fallback, and mandatory risk-review payout release gating; Freight Containers feature flag.

#### Scope & Actions
1. **Internal Offer Contract Fix (`/api/v1/internal/offers/:id`):** Expose `GET /api/v1/internal/offers/:id` in `product-service` (protected by `requireInternalCaller` HMAC assertion with `svc` claim) returning full `stock`, `reserved`, `availableStock`, `sellerSku`, `weightKg`, `product.categoryId`, and `category.commissionFeePercent`; switch `cart-service`, `checkout-service`, and `order-service` off `/api/v1/public/offers/:id`.
2. **Commission Hierarchy & Immutable Financial Snapshot (Decision 1):** Implement deterministic precedence **(1) Admin-approved seller/category override (`marketplace-service`) -> (2) Category default (`product-service` `Category.commissionFeePercent`) -> (3) Store default (`marketplace-service` `Store.commissionRate`) -> (4) Platform default (`12.5%`)**. Resolve effective rate per line/sub-order at the order/checkout boundary (normalizing `%` to decimal fraction), persist rate, source, and amount on the order snapshot (`SubOrder` / `OrderItem`) and `payment-service` ledger (`PlatformCommissionEntry`, `VendorLedgerEntry`) without altering historical orders or duplicating existing category/store models. Persist admin overrides for `admin-panel/src/api/verification.api.ts`.
3. **Currency-Aware Fraud Detection & Payout Gating (Decision 2):** Upgrade `fraud-service` with UGX-primary currency-aware thresholds (converting non-UGX orders via `currency-service`), integrate risk scoring with `checkout-service` and `payment-service` with bounded degraded-service fallback (allow low-value traffic tagged `DEGRADED_FALLBACK` rather than blocking all legitimate checkouts, while gating high-value/suspicious transactions and never auto-approving suspicious orders), and block `payment-service` escrow/payout release while mandatory risk review remains unresolved.
4. **Freight Containers Feature Flag (Decision 3):** Gate `admin-panel` Freight Containers (`ContainersAdminPage` `'freight'` tab, `ContainerFreightTracker`, `containers.api.ts`) behind `VITE_ENABLE_FREIGHT_CONTAINERS=false` (disabled by default) until real `shipping-service` integration is built in Gate 4F, preserving all merchandising `container-service` tabs.

*(Deferred non-core operational items removed from Gate 4A and preserved in future gates: Payment disbursement reconciliation worker -> Gate 4C; `inventory-service` `TS2556` cleanup -> Gate 4D; `AdminAuditLog` & activity-log API, Kafka event consolidation, `container-service` baseline migration, and `search-service` Docker Compose cleanup -> Gate 4G.)*

#### Database & Migration Implications
- `muni_marketplace`: Additive `SellerCommissionOverride` table (avoiding any duplicate copy of `Category.commissionFeePercent` or `Store.commissionRate`).
- `muni_fraud`: Additive columns on `fraud_cases` for `user_id`, `currency`, `amount`, `amount_ugx`, `exchange_rate`, `payment_method`, `assessment_mode`.
- `muni_payment`: Additive `fraud_payout_holds` risk-hold projection + `commission_source` on `platform_commission_entries`.
- `muni_orders`: Additive optional snapshot fields (`commissionRate`, `commissionSource`, line-level commission breakdown) on new `OrderItem` / `SubOrder` documents (zero rewrite of historical orders).

#### Security & Financial Risks
- Changing commission resolution must **never** retroactively recalculate historical `Order`, `VendorLedgerEntry`, or `PlatformCommissionEntry` rows.
- `/api/v1/internal/offers/:id` and `/api/v1/internal/commission/resolve` must use `requireInternalCaller` (`x-internal-identity` with `svc` claim) and never be mounted on `api-gateway`.
- Degraded fraud mode must enforce strictly bounded UGX limits and mandatory review/payout holds so an attacker cannot trigger fraud downtime to bypass high-value risk controls.

#### Acceptance Criteria & Test Requirements
- Internal offer route denies public/browser callers (`401`/`403`) and returns full fields to signed internal service callers; `cart-service`/`checkout-service`/`order-service` stock & pricing checks use `/api/v1/internal/offers/:id`.
- Mixed-category multi-seller checkout verifies exact commission precedence (`Override > Category > Store > Platform 12.5%`), exact `%` -> fraction conversion, immutable snapshots, and untouched historical rows.
- Currency-aware `fraud-service` converts non-UGX orders to UGX, blocks `BLOCK` orders at checkout, routes `REVIEW` orders into mandatory payout hold in `payment-service` until cleared by admin, and passes simulated `fraud-service` outage fallback tests.
- Real service-to-service integration tests (`checkout`/`order`/`payment`/`fraud`/`marketplace`/`product`) and `admin-panel` Freight Containers feature-flag tests pass.

---

### Gate 4B — Polyglot Activation Track: Python Intelligence Services

**Primary Runtime:** Python 3.12 (FastAPI + ML/Data stack)  
**Depends On:** Gate 4A (clean Kafka event contracts & non-hardcoded event schemas)  
**Can Run In Parallel With:** Gates 4C, 4D

#### Existing vs Missing Functionality
- **Existing:** Orphaned FastAPI skeletons in `analytics-service/app`, `recommendation-service/app`, `currency-service/app`, `user-service/app` with `Dockerfile.python` and `pytest` suites; TS services currently built in `docker-compose.yml` (with `analytics-service` returning hardcoded mock data).
- **Missing:** Real database/warehouse persistence & aggregation in `analytics-service`; ML dependencies (`numpy`, `pandas`, `scikit-learn`) and real collaborative filtering/model training in `recommendation-service`; Python ML fraud & pricing intelligence workers; CI/CD & Compose build targets for Python services.

#### Scope & Actions
1. **Decommission Duplicate CRUD Python Code:** Remove unused `app/`, `tests/`, `requirements.txt`, `Dockerfile.python` from `user-service` and `currency-service` (retain TypeScript only).
2. **Activate `analytics-service` on Python (`Dockerfile.python`):**
   - Point `docker-compose.yml` `analytics-service` build to `Dockerfile.python` (`PORT=4009`).
   - Add Postgres analytical read-store (`muni_analytics`) + Kafka consumers (`order-events`, `payment-events`, `product-events`, `dispute-events`) computing real daily/weekly/monthly GMV, seller BI cohorts, conversion funnels, category trends, and demand forecasts (`numpy`/`pandas`).
   - Delete all hardcoded metric literals (`385400000`, `"Kampala Electronics Hub"`, `"phone-001"`). Rewire `seller-center` & `admin-panel` analytics views to verify non-mocked DB numbers.
3. **Activate `recommendation-service` on Python (`Dockerfile.python`):**
   - Point `docker-compose.yml` `recommendation-service` build to `Dockerfile.python` (`PORT=4008`).
   - Upgrade `requirements.txt` with `numpy`, `scipy`, `scikit-learn`, `asyncpg`/`sqlalchemy`; sync live active catalogue + `ProductOffer` availability from `muni_products` / Kafka events so zero out-of-stock/inactive or invented items are recommended.
   - Replace in-memory `event_store.py` lists with Redis Streams + persistent interaction store + periodic item-similarity / FBT co-occurrence & collaborative-filtering matrix job.
4. **Python Fraud Anomaly & Pricing Intelligence Workers:**
   - Add Python scoring pipeline (`fraud-ml-worker`) publishing asynchronous account/device/COD-abuse risk features into `fraud-service`.
   - Add Python pricing intelligence job feeding Buy Box win-probability & price elasticity signals into `pricing-service` (`muni_pricing`) without overwriting seller `minPriceFloor`.
5. **CI Integration:** Update `.github/workflows/ci.yml` to run `pytest` and Docker build verification for all Python services.

#### Database & Migration Implications
- Provision `muni_analytics` (or ClickHouse/Timescale extension in PostgreSQL 16) for analytical rollups + `muni_recommendations` interaction/model metadata store in `backend/scripts/postgres-init/01-create-databases.sql`.
- Update `api-gateway` & service healthchecks (`Dockerfile.python` uses Python `urllib.request` or `httpx` check instead of `node -e` in `docker-compose.yml` `*node-healthcheck`!).

#### Security & Financial Risks
- Python services receiving `x-internal-identity` from `api-gateway` must verify HMAC assertions using the shared `INTERNAL_IDENTITY_SECRET` (`app/core/internal_identity.py` already exists — audit for timing-safe comparison & expiry checks).
- Pricing intelligence recommendations must remain advisory or respect `minPriceFloor`; never auto-reprice below seller cost or bypass `offer.service.ts` validation.

#### Acceptance Criteria & Test Requirements
- `docker compose --profile services up` boots Python `analytics-service` (:4009) and `recommendation-service` (:4008) passing `/health/live` and `/health/ready`.
- Placing a real order updates `analytics-service` GMV/order time-series and seller metrics within SLA (zero hardcoded constants).
- `recommendation-service` excludes `INACTIVE`/`OUT_OF_STOCK` items and passes `pytest` suite covering collaborative filtering, cold-start fallback, and Kafka ingestion.

---

### Gate 4C — Jumia-Grade PUDO Checkout Integration & End-to-End COD Settlement

**Primary Runtime:** TypeScript / Node.js + React + React Native (Expo)  
**Depends On:** Gate 4A  
**Can Run In Parallel With:** Gates 4B, 4D

#### Existing vs Missing Functionality
- **Existing:** `shipping-service` (`PickupStation`, `PackageHold`, `Shipment`, tariff engine); `fulfillment-service` (`Fulfillment`, `CodCollection`, `CashLedgerEntry`, `/api/v1/rider/*`); `payment-service` (`PaymentMethod.cod`).
- **Missing:** Customer PUDO station selection in `checkout-service`, `customer-web`, and `mobile`; end-to-end COD cash remittance -> `payment-service` transaction completion -> `VendorBalance` payout release; bank/MoMo deposit matching on courier cash handovers; Seller Center hub drop-off manifest & barcode/QR generation; customer guest shipment tracking route + `qa-service` gateway route parity; unmocking `seller-center` `CampaignBuilder.tsx`.

#### Scope & Actions
1. **PUDO Selection Across Checkout Stack:**
   - Extend `InitiateCheckoutSchema` (`checkout-service`) and `Order` schema (`order-service`) with `deliveryMethod: 'DOOR_DELIVERY' | 'PUDO_PICKUP'` and optional `pickupStationId`.
   - When `PUDO_PICKUP` is selected, `checkout-service` quotes zero/reduced PUDO tariff via `shipping-service`, reserves capacity, and creates `PackageHold` on dispatch returning the 6-digit pickup code (hashed at rest in `muni_shipping`).
   - Add station selector UI (`GET /api/v1/shipping/pickup-stations?region=...`) to `customer-web/src/pages/CheckoutPage.tsx` and `mobile/app/checkout/index.tsx` (removing static rate fallback dependency in `shipping.api.ts`).
2. **Closed-Loop COD & Payout Disbursement Reconciliation (`payment-service` + `fulfillment-service`):**
   - *(Deferred from Gate 4A into Gate 4C so payment payout workers align cleanly with COD remittance)*: Add Redis-scheduled **Payout Disbursement Reconciliation Worker** in `payment-service` polling `VendorPayout` rows stuck in `processing` against `mtn-momo.driver.ts` / `airtel-money.driver.ts` disbursement APIs and cleanly restoring `VendorBalance` on confirmed `failed` transfers.
   - Extend `fulfillment-service` `CashLedgerEntry` with deposit reference / bank or MoMo float slip metadata & admin verification workflow.
   - Emit idempotent Kafka event `cod.collection_reconciled` -> consumed by `payment-service` to settle the order's `cod` `PaymentTransaction` (`status = completed`), run `PaymentSplitService` into `VendorLedgerEntry` / `VendorBalance`, and gate seller COD payout eligibility strictly on reconciled courier remittance.
   - Surface Rider Cash Remittance & Variance desk in `admin-panel` (replacing blind delivery-only credit).
3. **Gateway Route Restorations & Surface Unmocking:**
   - Align `qa-service` routes (`/api/v1/qa/...` or gateway rewrite to `/products/:id/questions`) and guest parcel tracking endpoint (`GET /api/v1/shipping/track/:trackingNumber` with safe redacted fields) so neither remains orphaned.
   - Wire `seller-center` `CampaignBuilder.tsx` to real `productsApi` / `offersApi` seller listings (removing `@/mocks/campaigns.mock` `PRODUCT_POOL`), and add Seller Center Hub Drop-Off shipping manifest / label view.

#### Database & Migration Implications
- `muni_shipping`: Optional `PickupStation` reservation capacity tracking & pickup-station tariff zone links.
- `muni_fulfillment`: Additive columns on `cash_ledger_entries` (`remittance_reference`, `remittance_channel`, `verified_at`, `settled_to_payment`).
- `muni_orders`: Optional `deliveryMethod` & `pickupStationId` on `Order`/`SubOrder`.

#### Security & Financial Risks
- **COD Settlement Double-Spend:** `cod.collection_reconciled` consumer in `payment-service` must be keyed idempotently per `(orderId, subOrderId)` using unique constraints so replayed events never double-credit `VendorBalance`.
- **Pickup PIN Security:** Plaintext 6-digit pickup code is transmitted only once via notification/order confirmation and never logged; `muni_shipping` stores `pickupCodeHash` (bcrypt) only.

#### Acceptance Criteria & Test Requirements
- End-to-end test: buyer selects `PUDO_PICKUP`, checks out at PUDO tariff, `PackageHold` created, pickup succeeds with correct PIN and fails (`403`) with wrong PIN.
- End-to-end test: COD order delivered -> rider `collectCash()` -> `reconcileLedger()` exact match -> `payment-service` settles `PaymentTransaction` (`completed`) and credits `VendorBalance.availableBalance`; unremitted (`OPEN`/`FLAGGED`/`SHORT`) ledger keeps seller payout blocked.
- `CampaignBuilder.tsx` builds campaigns from real seller products with zero `@/mocks/campaigns.mock` runtime imports.

---

### Gate 4D — Multi-Vendor E2E Hardening, Chat Best-Offer Redemption & Buy Box v2

**Primary Runtime:** TypeScript / Node.js + Web + Mobile  
**Depends On:** Gate 4A  
**Can Run In Parallel With:** Gates 4B, 4C

#### Existing vs Missing Functionality
- **Existing:** Buy Box scoring (`buybox.service.ts`), `ProductOffer` cart/checkout/split-order logic, `chat-service` signed `checkoutToken` creation (`offer.service.ts`), `backend/e2e/checkout.flow.test.ts` (testing legacy `variantId` flow).
- **Missing:** Live full-stack E2E tests covering multi-vendor `ProductOffer` checkout, Buy Box winner selection, split suborders, and per-vendor escrow release; `cart-service`/`checkout-service` verification & redemption of `chat-service` negotiated `checkoutToken`s; Buy Box v2 factors (shipping cost/ETA + `review-service` ratings + seller ODR); UX polish (`ProductDetails.tsx:136` `stock ?? 10` cap removal, mobile `ProductOffersList.tsx:25` legacy `LIKE_NEW` label cleanup).

#### Scope & Actions
1. **Chat Best Offer Checkout Token Integration (C2C Negotiation Loop):**
   - Share `OFFER_CHECKOUT_SECRET` cleanly in `.env` / Compose for `chat-service`, `cart-service`, and `checkout-service` (strict >=32 chars fail-closed in production).
   - Allow `cart-service` (`addItem`) and `checkout-service` (`pricing.service.ts`) to accept an optional `negotiatedOfferToken`, verify JWT signature + `buyerId === actor.id` + `sellerId`/`productId` match + non-expired + **single-use redemption lock in Redis/DB** so a negotiated C2C price cannot be replayed multiple times or shared across users.
   - Surface "Add Accepted Offer to Cart / Checkout" in `customer-web` `CustomerChatPage.tsx` and `mobile/app/chat/[id].tsx`.
2. **Buy Box v2 Scoring Enrichment:**
   - Replace `buybox.service.ts` roadmap placeholders with live (cached/circuit-broken) signals: estimated standard shipping fee & delivery SLA from `shipping-service`, seller average rating & order defect rate (ODR) from `user-service`/`review-service`, plus strict failure handling when seller eligibility services are unreachable.
3. **Full-Stack Multi-Vendor Offer E2E Suite:**
   - Expand `backend/e2e/` with `multi-vendor-offer-checkout.flow.test.ts`: two competing sellers list offers on one canonical product variant -> Buy Box awards winner -> buyer places basket containing items from both sellers -> verify 1 master order, 2 suborders, 2 `EscrowHold` rows, separate per-vendor escrow release, and stock deduction strictly on each seller's `ProductOffer` (never touching the other seller's offer).
   - Upgrade Playwright `backend/tests/e2e/customer-checkout.spec.ts` to assert real offer selection & completed order confirmation.
4. **Offer UX & `inventory-service` Typecheck Cleanup:**
   - Replace `selectedOffer.stock ?? 10` assumption in `ProductDetails.tsx:136` with explicit quantity limit / live stock check feedback; remove dead `'LIKE_NEW'` string fallback in `mobile/src/components/ProductOffersList.tsx:25`.
   - *(Deferred from Gate 4A)*: Fix pre-existing `TS2556` spread-argument typing errors in `inventory-service/src/__tests__/offer-inventory.service.test.ts` lines 298–299 so workspace `tsc --noEmit` exits `0` across all services.

#### Database & Migration Implications
- `muni_chat` / `muni_orders`: Store `redeemedAt` / `redeemedCheckoutSessionId` on negotiated offer records (or Redis/Postgres single-use `jti` table) to enforce single-use token redemption.
- `muni_products`: Optional cached `sellerMetricsUpdatedAt` or non-breaking metadata if needed (no breaking schema change).

#### Security & Financial Risks
- **Forged or Replayed Best-Offer Tokens:** Without single-use nonce (`jti`) tracking + `buyerId` binding + seller confirmation, a buyer could replay a negotiated 50% discount token on unlimited orders. Both `cart-service` (quote time) and `checkout-service` (commit time) must verify `jti` unredeemed status and mark redeemed atomically on order creation.

#### Acceptance Criteria & Test Requirements
- `npm run test:e2e` passes both legacy checkout and new multi-vendor 2-seller offer split-order/escrow E2E suite against live Compose stack.
- Accepted chat Best Offer unlocks discounted checkout **once** for the exact buyer/product/quantity and rejects replay (`409 Conflict`) or cross-user attempts (`403 Forbidden`).

---

### Gate 4E — Real-Time Auctions & Proxy Bidding Engine (Go)

**Primary Runtime:** **Go (`auction-service`)** + TypeScript (`api-gateway` HTTP/WS proxy, `checkout-service`, `order-service`) + React + Expo  
**Depends On:** Gate 4D (escrow & checkout reservation primitives hardened)  
**Can Run In Parallel With:** Gate 4F

#### Existing vs Missing Functionality
- **Existing:** **0%** consumer auction/bidding implementation anywhere in the repository (`advertising-service` only has ad keyword CPC bids).
- **Missing:** Auction domain model (`Auction`, `Bid`, `ProxyMaxBid`, `AuctionWatchlist`, `AuctionWinnerObligation`), deterministic bid sequencer, proxy bidding auto-increment algorithm, reserve price logic, anti-sniping clock extensions, real-time WebSocket/SSE live price push, automated post-close checkout/payment deadline enforcement & non-paying bidder strikes.

#### Scope & Actions
1. **New Go Microservice (`backend/services/auction-service`):**
   - Owns dedicated PostgreSQL DB `muni_auctions` (`pgx` + versioned SQL migrations in `backend/migrator/migrate.sh`) and Redis for real-time auction state & pub/sub.
   - **Why Go:** Single-writer sharded goroutine actor per active `auctionId` (serialized in-memory state backed by durable Postgres write-ahead commit + Redis snapshot) processes thousands of concurrent bids in microseconds without Node event-loop stalls or row-lock thrashing during final-second sniping spikes.
   - **Core Engine Features:**
     - English ascending auctions with configurable minimum increment schedule (`price` bands in UGX), optional hidden `reservePrice`, optional `buyNowPrice` (closes auction immediately & locks item), and **Anti-Sniping Soft Close** (e.g., valid bid within last 120s extends `endsAt` by +120s, capped at configured max extensions).
     - **Proxy Auto-Bidding (eBay model):** Stores encrypted/private `maxProxyAmount` per bidder; automatically raises current winning bid by 1 minimum increment above the second-highest bidder's max proxy (tie-breaking on earliest timestamp). Never leaks highest bidder's ceiling `maxProxyAmount` on public endpoints or WebSocket broadcasts!
     - **Inventory Lock & Settlement Handoff:** Creating an auction holds `1` unit on Seller's `ProductVariant` / `ProductOffer` (via `inventory-service` auction hold); closing schedules immediate winner obligation -> creates pre-priced checkout session in `checkout-service` with 24h payment TTL; unpaid expiration triggers second-chance offer or release + buyer strike recorded in `user-service`.
   - **Auth Parity:** Verifies `api-gateway` HMAC `x-internal-identity` headers identically to TypeScript services (`INTERNAL_IDENTITY_SECRET`).
2. **API Gateway & Client Surfaces:**
   - Mount `/api/v1/auctions` (`pubReadOnly` + authenticated `/bids` POST), `/api/v1/seller/auctions`, `/api/v1/admin/auctions`, and `/ws/auctions` WebSocket upgrade proxy in `api-gateway`.
   - Build live auction bidding card, countdown timer, proxy max-bid drawer & real-time bid history feed in `customer-web` (`ProductDetailPage` + `/auctions` browse), `seller-center` (create/manage auctions), and `mobile` (`app/auction/[id].tsx`).

#### Database & Migration Implications
- Add `CREATE DATABASE muni_auctions` to `backend/scripts/postgres-init/01-create-databases.sql`.
- Add Go migration tool step (e.g., `golang-migrate` or Go binary `--migrate`) into `backend/migrator/migrate.sh`.
- `inventory-service`: Support long-lived `AUCTION_LOCK` reservation status exempt from the 15-minute cart expiry sweep until auction closes/cancels.

#### Security & Financial Risks
- **Proxy Max-Bid Leakage:** Public REST & WebSocket payloads **must never** expose any bidder's `maxProxyAmount` or `userId` (expose masked handle e.g. `b***4` and visible `currentBid` only).
- **Shill Bidding:** Enforce `bidderId !== sellerId` and emit bid velocity/IP/device signals to `fraud-service` to detect seller self-bidding rings.
- **Unpaid Winner Abuse:** Restrict high-value auction bidding to verified accounts (`phoneVerified` / optional refundable deposit hold for high-reserve items).

#### Acceptance Criteria & Test Requirements
- Go unit & race-detector tests (`go test -race ./...`): 500 concurrent goroutines bidding on one auction produce strictly monotonic bid sequence, exact proxy increments, zero lost updates, and deterministic anti-sniping extensions.
- `k6` load test achieves p99 bid latency `<50ms` and clean WebSocket broadcast under 1,000+ concurrent watchers.
- Full-stack E2E: seller creates auction -> two buyers compete with proxy bids -> anti-sniping extends close -> winner checks out via `checkout-service` & stock deducts cleanly.

---

### Gate 4F — Alibaba-Style B2B Wholesale, RFQ Marketplace & Milestone Trade Assurance

**Primary Runtime:** TypeScript / Node.js + React + React Native (Expo)  
**Depends On:** Gate 4C (shipping/fulfillment integration) & Gate 4D (multi-vendor checkout/E2E baseline)  
**Can Run In Parallel With:** Gate 4E

#### Existing vs Missing Functionality
- **Existing:** `wholesale.service.ts` (Mongo-backed `WholesaleOrder`, MOQ check, dynamic `wholesaleTiers`, `DEPOSIT_MILESTONE` 30% calculation, state machine only); `ProductOffer.wholesaleTiers` & `moq`.
- **Missing:** Live `customer-web` wholesale checkout (replacing mock `WholesaleCheckoutPage.tsx`); seller wholesale-tier UI in `seller-center`; RFQ & supplier quotation marketplace (`rfq-service` or domain in `order-service`/`marketplace-service`); **financial** milestone Trade Assurance in `payment-service` (real escrow deposit + final balance tranches); Incoterms (`FOB`/`CIF`/`EXW`), pro-forma invoice & commercial packing list generation.

#### Scope & Actions
1. **Replace Hardcoded Wholesale Web Mock & Seller Tier UI:**
   - Rewrite `customer-web/src/pages/WholesaleCheckoutPage.tsx` and mount it cleanly in `router/index.tsx`, wired to live `ProductOffer` tiers & `POST /api/v1/wholesale/orders`.
   - Add MOQ & `wholesaleTiers` editor to `seller-center` offer creation/edit modal + B2B wholesale order view in `mobile/`.
2. **RFQ (Request for Quotation) Marketplace:**
   - Add persistent RFQ domain (`RfqRequest`, `RfqQuote`, `RfqRevision`) with `/api/v1/rfqs`, `/api/v1/seller/rfqs`, `/api/v1/admin/rfqs` gateway mounts:
     - Buyers post item specs, target unit price, target quantity, target delivery city/Incoterm (`EXW`, `FOB`, `CIF`, `DDP`), and expiry date.
     - Verified B2B sellers submit tiered quotes (`unitPrice`, `moq`, `leadTimeDays`, `paymentTerms`, `validUntil`).
     - Buyer side-by-side quote comparison -> 1-click convert accepted quote into a `WholesaleOrder`.
3. **Real Financial Milestone Trade Assurance (`payment-service` <-> `order-service`):**
   - Extend `payment-service` `EscrowHold` with milestone tranche support (`trancheType: 'DEPOSIT' | 'BALANCE' | 'SINGLE'`, `milestoneIndex`, `parentEscrowId`):
     - When `WholesaleOrder` selects `tradeAssurance: true` and `DEPOSIT_MILESTONE`, `payment-service` collects real 30% deposit via MoMo/Card/Bank, holds funds in `EscrowHold` (`in_escrow`), and notifies `order-service` (`confirmTradeAssurancePayment` only triggered by verified `payment-service` event/internal callback — remove manual trust shortcuts).
     - Upon production/inspection proof + dispatch, collect/hold 70% balance tranche -> release to `VendorBalance` on delivery confirmation; freeze all tranches automatically if `dispute-service` opens a Trade Assurance claim.
4. **Pro-Forma Invoices, Incoterms & Logistics Docs (Optional Freight Domain):**
   - Extend `tax-service` to generate downloadable VAT-compliant Pro-Forma & Commercial Invoices for B2B wholesale/RFQ orders; add `Incoterm` & `packingList` fields to `WholesaleOrder`.
   - Confirm in Gate 4F whether `admin-panel` Freight Containers should be backed by a real cross-border import model in `shipping-service` (`muni_shipping`, avoiding any duplicate shipment-tracking system) before turning on the feature flag added in Gate 4A (**Decision 3**).

#### Database & Migration Implications
- `muni_payment`: Additive `MilestoneEscrowTranche` table (or additive columns on `escrow_holds` updating unique constraint from `[orderId, vendorId]` to `[orderId, vendorId, milestoneSeq]`).
- `muni_orders` (or new `muni_b2b` Postgres DB if separated cleanly): `rfqs`, `rfq_quotes` collections/tables + `incoterm`, `paymentTransactionIds`, `escrowHoldIds` on `WholesaleOrder`.

#### Security & Financial Risks
- **Trust Boundary Bypass on Trade Assurance:** `confirmTradeAssurancePayment` and `releaseTradeAssuranceEscrow` must never advance financial state from untrusted client flags; state transitions must originate from signed `payment-service` / `buyer-protection-service` / admin arbitration workflows.
- **Unbacked `NET_30` / `NET_60` Credit Risk:** Gate `NET_30`/`NET_60` payment terms strictly behind verified B2B buyer KYB credit approval limits in `user-service` (`creditLimitUGX`), defaulting standard buyers to `FULL_UPFRONT` or `DEPOSIT_MILESTONE`.

#### Acceptance Criteria & Test Requirements
- Buyer posts RFQ -> 2 sellers submit quotes -> buyer accepts quote -> creates `WholesaleOrder` -> pays real 30% deposit via `payment-service` -> real `EscrowHold` row persisted in `muni_payment` -> 70% balance paid & released on delivery.
- Zero hardcoded `"Samsung Galaxy S24 Ultra"` mock code remains in `WholesaleCheckoutPage.tsx`; Playwright test covers wholesale tier calculation & live submission.

---

### Gate 4G — C2C Used-Item Grading, Operational Hardening & Production Readiness

**Primary Runtime:** TypeScript + Python + Go + Infrastructure/CI  
**Depends On:** Gates 4B, 4C, 4D, 4E, 4F

#### Existing vs Missing Functionality
- **Existing:** 7-value canonical `ProductCondition` enum; `docs/DISASTER_RECOVERY.md` + hourly PostgreSQL `pg_dump`; Helm/Terraform/Prometheus/Jaeger scaffolds.
- **Missing:** Condition photo-evidence & grading checklist for C2C/used offers (`USED_LIKE_NEW`, `USED_GOOD`, `USED_FAIR`, `OPEN_BOX`, `FOR_PARTS`); MongoDB & S3/MinIO automated backups + tested restore drills; unified multi-runtime CI pipeline (TS + Python + Go + Mobile + live multi-vendor E2E); shared `muni_products` DB decoupling strategy between `product-service` & `inventory-service`; verified Grafana/Alertmanager alerting for payment/COD/auction SLAs.

#### Scope & Actions
1. **C2C Used Grading & Verification:**
   - Require `conditionNote` + minimum multi-angle inspection photos in `offer.service.ts` (`CreateOfferSchema`) when `condition !== 'NEW'`; render standardized grading matrix & buyer guarantee badge in `customer-web`, `seller-center`, and `mobile`, linked directly to `dispute-service` / `return-service` "Not As Described" evidence checks.
2. **Disaster Recovery Gap Closure:**
   - Implement scheduled `mongodump` off-site backup container (`muni-mongo-backup`) + restore script + test for `muni_orders` & `muni_chat` (closing explicit gap in `docs/DISASTER_RECOVERY.md:90`).
   - Enforce `DOCUMENT_STORE=s3` with bucket versioning & off-box replication for seller KYC documents and inspection media (`DISASTER_RECOVERY.md:93`).
3. **Database Ownership Boundary Review:**
   - Either execute staged extraction of `InventoryReservation` & warehouse stock tables into a dedicated `muni_inventory` DB (via Kafka sync of `offerId`/`variantId` keys) **or** formalize strict schema-owner CI checks prohibiting `inventory-service` from drifting from `product-service`'s canonical schema.
4. **Unified Polyglot CI/CD, Security Auditability & Infrastructure Hygiene:**
   - *(Deferred from Gate 4A)* **Admin RBAC Audit Trail (`auth-service` + `admin-panel`):** Persist `AdminAuditLog` in `muni_auth` during `rbac.service.ts` `assignRole()`, expose `GET /api/v1/admin/activity-log` (`ROLE_ADMIN`/`ROLE_SUPER_ADMIN`), and replace `@/mocks/activityLog.mock` in `admin-panel/src/api/rbac.api.ts`.
   - *(Deferred from Gate 4A)* **Kafka Event Consolidation:** Standardize transactional events (`order-events`, `payment-events`, `inventory-events`) onto Kafka with dead-letter topics and retire redundant RabbitMQ dual-publish/consumer paths (`order-rabbitmq.consumer.ts` in `inventory-service` and dual AMQP publishers in `order-service`/`payment-service`) once load/E2E parity is confirmed.
   - *(Deferred from Gate 4A)* **`container-service` Migration Alignment & `search-service` Compose Cleanup:** Generate initial baseline Prisma migration for `container-service` (`muni_container`) and add `container-service:muni_container` to `backend/migrator/migrate.sh`; remove/disable unrouted `search-service` container from default `docker-compose.yml` profile (since `/search` routes to `product-service`).
   - Ensure `ci.yml` executes Node `turbo run lint/typecheck/test`, Python `pytest` + `ruff`/`mypy`, Go `go test -race ./...` + `go vet`, and Docker image builds for all active runtimes.
   - Verify Prometheus alert rules (`payment` webhook failures, `COD` variance flags, `checkout` saga compensation rate, `auction` goroutine/Redis latency, `db-migrator` exit status) against staging load tests (`k6`).

#### Acceptance Criteria & Test Requirements
- Automated backup + restore drill passes cleanly on **both** PostgreSQL (`24+` DBs) and MongoDB (`muni_orders`, `muni_chat`) with verified checksum/row parity.
- Creating a `USED_GOOD` offer without condition description or required inspection photos fails validation (`422`).
- All CI workflows (`ci.yml`, `e2e.yml`, `mobile-ci.yml`, `security-scan.yml`) pass green across TypeScript, Python, Go, Web, and Mobile.

---

## 5. Approved Decisions & Gate 4A Readiness Checklist

### Approved Architectural Decisions
1. **Decision 1 — Commission Precedence:** `1. Admin-approved seller/category override -> 2. Category default -> 3. Store default -> 4. Platform default`. Resolved at the order/checkout boundary, persisted in immutable order + ledger financial snapshots, never retroactively modifying existing records, and reusing canonical `Category.commissionFeePercent` / `Store.commissionRate` without duplicate sources of truth.
2. **Decision 2 — Fraud Detection:** Currency-aware risk scoring with UGX as the primary local currency (supporting multi-currency conversion), integrated with checkout/payment workflows, resilient degraded fallback (never blocking all low-value legitimate checkout traffic on `fraud-service` downtime, never auto-approving suspicious high-risk orders), and mandatory risk-review holds blocking seller payout/escrow release until resolved.
3. **Decision 3 — Freight Containers:** Feature-flagged disabled by default in `admin-panel` until real `shipping-service` integration is built and verified (no duplicate shipment-tracking service).

### Technical Prerequisites Verified
- Stage 3G finalized cleanly (`gate-3g3-final-independent-audit.md`: **ACCEPT**).
- Gate 4A engineering blueprint prepared in [GATE_4A_IMPLEMENTATION_PLAN.md](file:///c:/PROJECTS/Code/Munzi/GATE_4A_IMPLEMENTATION_PLAN.md).
- Recommend committing Stage 3 working-tree changes cleanly on a checkpoint commit/branch before executing Gate 4A migrations and code edits.

Stopped as instructed after updating planning documents and preparing [GATE_4A_IMPLEMENTATION_PLAN.md](file:///c:/PROJECTS/Code/Munzi/GATE_4A_IMPLEMENTATION_PLAN.md). Awaiting explicit approval to execute Gate 4A.
