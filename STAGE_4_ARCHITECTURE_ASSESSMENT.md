# MUNZI — Stage 4 Architecture Assessment

**Document Date:** 2026-12-03  
**Audit Method:** Strictly read-only inspection of repository source code, Prisma/Mongoose schemas, API Gateway mounts, Dockerfiles, compose topology, CI/CD workflows, and Stage 3 audit artifacts  
**Repository:** `c:\PROJECTS\Code\Munzi`  
**Baseline:** Post-Stage 3G (`gate-3g3-final-independent-audit.md`: **ACCEPT**)

---

## 1. Executive Summary

Following completion of **Stage 3 (Gates 3A–3G)**, MUNZI has moved substantially beyond the pre-Stage 3 baseline documented in `stage-3-assessment-and-roadmap.md`. The core **Amazon-style multi-vendor catalogue**, **Buy Box selection engine**, **gateway offer routing**, **front-end/mobile offer UIs**, **MongoDB-backed wholesale persistence**, and **live PostgreSQL backfill (`34` offers, `8` eligible Buy Box winners, `17` refreshed product projections)** are implemented and verified. Additionally, core transactional services (`payment-service`, `fulfillment-service`, `shipping-service`, `dispute-service`, `buyer-protection-service`, `fraud-service`, `pricing-service`, `marketplace-service`) have migrated away from volatile in-memory `Map` stores to dedicated PostgreSQL databases.

However, deep inspection reveals four structural gaps that Stage 4 must resolve before full commercial launch across all four marketplace paradigms:

1. **Disconnections at Domain Boundaries:** Commission calculations hardcode `12.5%` instead of reading `Category.commissionFeePercent` or `Store.commissionRate`; `fraud-service` is never invoked in checkout and uses USD-scale thresholds (`500`) against UGX orders; `chat-service` signed Best Offer checkout tokens are never redeemed by `cart-service`/`checkout-service`; `shipping-service` PUDO pickup stations are not selectable in checkout; and COD cash reconciliation in `fulfillment-service` does not settle or gate seller payouts in `payment-service`.
2. **Hardcoded/Mocked Operational Surfaces:** `analytics-service` returns **100% hardcoded metrics** in both TypeScript and Python; `customer-web/src/pages/WholesaleCheckoutPage.tsx` is a standalone unrouted hardcoded mock; `admin-panel` still mocks Freight Containers, Admin Activity Logs, and Commission Overrides; and `seller-center` `CampaignBuilder.tsx` still imports mock product pools.
3. **Unstarted Four-Platform Pillars:** **eBay-style auctions & proxy bidding** have **0% consumer implementation** (`auction` only appears in `advertising-service` ad keyword bidding), and **Alibaba-style B2B RFQs, milestone financial Trade Assurance, and Incoterms/customs workflows** are missing (`WholesaleOrder` Trade Assurance in `order-service` explicitly tracks state labels only without moving money in `payment-service`).
4. **Unused Polyglot Infrastructure:** Four services (`analytics-service`, `recommendation-service`, `currency-service`, `user-service`) contain orphaned FastAPI Python prototypes (`app/`, `Dockerfile.python`, `requirements.txt`) that `docker-compose.yml` ignores completely, and **0 Go files** exist anywhere in the repository.

### Four-Platform Capability Summary (Verified Current State)

| Paradigm | Target Capability | Verified Status | Evidence Summary |
|---|---|---|---|
| **Amazon B2C** | Canonical catalog, variants, multi-vendor offers | **Implemented** | Stage 3A–3G complete; 34 offers & 8 Buy Box winners live in `muni_products`; web/seller/mobile wired. |
| **Amazon B2C** | Algorithmic Buy Box | **Partial** | Scoring (price, stock, condition, seller trust), concurrency locks & partial unique index implemented; lacks shipping ETA/cost & review/ODR inputs. |
| **Jumia Africa** | MTN MoMo, Airtel Money, SAQ A-EP Card | **Implemented** | Real drivers in `payment-service` + idempotent webhooks; Flutterwave/Pesapal intentionally fail-closed (503). |
| **Jumia Africa** | Pickup Stations (PUDO) | **Partial** | `PickupStation` & `PackageHold` (bcrypt PIN) persisted in `muni_shipping`, but **not wired into checkout or web/mobile UIs**. |
| **Jumia Africa** | Cash on Delivery (COD) & Courier Reconciliation | **Partial** | `CodCollection` & `CashLedgerEntry` persisted in `muni_fulfillment`, but disconnected from `payment-service` settlement, bank deposit matching & payout gating. |
| **eBay C2C** | Auctions & Proxy Bidding / Anti-Sniping | **Missing** | **0 lines** of consumer auction/bidding code in backend, web, or mobile. |
| **eBay C2C** | Best Offer Negotiation | **Partial** | Exists inside `chat-service` (`OfferModel` + HMAC `checkoutToken`), but **cart/checkout cannot redeem tokens**. |
| **eBay C2C** | Used Grading, Buyer Protection & Disputes | **Partial** | 7-value `ProductCondition` enum + `dispute-service` + `buyer-protection-service` in Postgres; missing photo grading / inspection proof flows. |
| **Alibaba B2B** | MOQ & Wholesale Volume Tiers | **Partial** | Enforced in `cart-service` & Mongo-backed `wholesale.service.ts`; `WholesaleCheckoutPage.tsx` mock is unrouted; Seller Center lacks tier editor. |
| **Alibaba B2B** | RFQs, Supplier Quotes & Incoterms | **Missing** | **0 lines** of RFQ, quotation comparison, FOB/CIF/EXW, or pro-forma/customs document generation. |
| **Alibaba B2B** | Financial Milestone Trade Assurance | **Partial (State Only)** | `WholesaleOrder` stores `paymentTerms` (`DEPOSIT_MILESTONE`) & `escrowStatus`, but **does not call `payment-service`**. |

---

## 2. Detailed Assessment Across All 10 Areas

### Area 1: Customer Storefront, Seller Center, Admin Panel & Mobile Integration

| Surface | Implemented | Partially Implemented | Missing / Mocked |
|---|---|---|---|
| **Customer Web** (`frontend/customer-web`) | `ProductDetailPage.tsx` loads `productsApi.getOffers()`; `ProductDetails.tsx` & `ProductOffersList.tsx` select Buy Box winner and allow switching offers; `MultiVendorCartGroup.tsx`, `CartPage.tsx`, `CheckoutPage.tsx` (idempotency + pending MoMo polling), `MasterSubOrderView.tsx`. | `ProductDetails.tsx:136` uses `selectedOffer.stock ?? 10` after public `stock` stripping (caps UI stepper at 10 when stock > 10); `shipping.api.ts` falls back to static UGX rates on error; `axios.config.ts` retains opt-in `devMocks.ts`. | `WholesaleCheckoutPage.tsx` is a hardcoded "Samsung Galaxy S24 Ultra" mock not mounted in `router/index.tsx`; no PUDO pickup station picker in `CheckoutPage.tsx`; no RFQ, auction, or freight container views. |
| **Seller Center** (`frontend/seller-center`) | `offers.api.ts` & `OffersTable.tsx` wired to `/seller/offers` (list, create against catalogue, update price/stock/status, delete); `SubOrderStatusManager.tsx`; `finance.api.ts`; `scorecard.api.ts` (live `user-service`). | `OffersTable.tsx` edits price/stock/status only — no inline MOQ or `wholesaleTiers` editor; seller analytics fetches from `analytics-service` (which returns hardcoded metrics). | `CampaignBuilder.tsx` imports `PRODUCT_POOL` from `@/mocks/campaigns.mock`; `BannerDragDrop.tsx` & `FeaturedCarouselEditor.tsx` use `mockUtils`; no RFQ inbox, no auction management, no vendor hub drop-off manifest/barcode workflow. |
| **Admin Panel** (`frontend/admin-panel`) | Moderation, dispute resolution, buyer protection (`buyerProtection.api.ts`), seller verification (`verification.api.ts`), staff role assignment (`rbac.api.ts`), offer moderation APIs. | `DocumentInspectionDrawer.tsx` uses `DOC_TYPE_LABELS` from `@/mocks/sellers.mock`; admin executive analytics reads hardcoded `analytics-service` stats. | `ContainersAdminPage.tsx` `'freight'` tab (`containers.api.ts` `STILL MOCKED` — **Stage 4 Decision 3: gate behind feature flag until real `shipping-service` integration**); `rbac.api.ts` (`STILL MOCKED`: `listActivityLog`); `verification.api.ts` (`STILL MOCKED`: session-scoped `commissionOverrides` — **Stage 4 Decision 1: replace with persisted override tier**). |
| **Mobile App** (`mobile/` — Expo 58 / RN 0.88) | Standalone app with `ProductOffersList.tsx`, Buy Box selection in `app/product/[id].tsx`, `cart.offers.test.ts`, `offers.mobile.test.ts`, checkout idempotency + MTN/Airtel/Visa/COD (`app/checkout/`), auth/MFA/social login. | `formatOfferCondition()` in `ProductOffersList.tsx:25` retains legacy `'LIKE_NEW'` case alongside `'USED_LIKE_NEW'`; `checkout/index.tsx:18-21` explicitly omits delivery-method / PUDO selection because `POST /checkout/initiate` lacks it. | No wholesale B2B checkout, no RFQ screens, no auction/bidding screens, no chat Best Offer checkout redemption flow. |

---

### Area 2: API Gateway Routing, Authentication & Authorization

- **Implemented (`backend/api-gateway/`):**
  - `auth.middleware.ts`: `stripClientIdentity` strips forged `x-user-id`, `x-user-roles`, `x-user-email`, `x-internal-call`, and `x-internal-identity`; `optionalAuth`, `requireAuth`, and `requireRole` verify JWTs and mint HMAC-signed `x-internal-identity` assertions. `gateway.ts` fails closed at boot if `INTERNAL_IDENTITY_SECRET` is `<32` chars or a placeholder in production.
  - Stage 3 offer routes mounted cleanly (`customer.routes.ts:124` `pubReadOnly('/offers')`, `seller.routes.ts:16` `/seller/offers`, `admin.routes.ts` `/admin/offers` and `/admin/buybox/recalculate`); `/wholesale` moved from public to `auth('/wholesale')`; `/buyer-protection`, `/advertising`, `/loyalty`, `/pricing`, `/chat` properly split/locked behind `requireAuth`.
  - `auth-service` (`muni_auth`): PostgreSQL/Prisma `User`, `RefreshToken` (with token `family` rotation), `PasswordReset`, `TwoFactorSecret` (TOTP), `OAuthAccount` (Google/Facebook/Apple), `SellerProfile`.
- **Partially Implemented / Architectural Debt:**
  - **Dead/Bypassed Services:** `/search` routes to `product-service` (`customer.routes.ts:123`), leaving `search-service` orphaned in `docker-compose.yml`. `/qa` (`qa-service`) and `/tracking` were deliberately unmounted (`customer.routes.ts:188-223`) due to path prefix mismatches (`/qa/*` vs `/products/:id/questions`, `/tracking` vs `/shipping/track/:trackingNumber`).
  - **Admin Dashboard Fan-Out vs Analytics:** `admin.routes.ts:116` aggregates `/dashboard/stats` across `order`, `auth`, and `product` services, leaving `analytics-service` isolated and unused on real data.
- **Missing:**
  - Persisted admin RBAC activity audit log table and `GET /api/v1/admin/activity-log` in `auth-service`.
  - Gateway route mounts for upcoming Go `auction-service` (HTTP + WebSocket/SSE upgrade handling) and B2B RFQ endpoints.
  - Per-seller/category commission override API (`admin-panel` currently keeps these in memory).

---

### Area 3: Product, Variant, Offer & Buy Box Consistency

- **Implemented & Verified (Stage 3G Closed — `ACCEPT`):**
  - `product-service` (`muni_products`): Hierarchical `Category`, typed `CategoryAttribute`, `Product`, `ProductVariant`, `ProductOffer`, `InventoryReservation`, `ProductQuarantineLog`, `ImportJob`.
  - Live database holds **9 applied migrations**, **34 `ProductOffer` rows** (`8` `ACTIVE` Buy Box winners, `24` `INACTIVE`, `2` `OUT_OF_STOCK`), **17 refreshed `Product` projections**, `Product_status_minOfferPrice_idx`, and `idx_product_offer_single_buybox_winner` partial unique index.
  - Buy Box concurrency controls: in-process variant mutex + PostgreSQL `pg_advisory_xact_lock` + `SELECT ... FOR UPDATE` + transient retry + demote-before-promote transaction order.
  - Public sanitization: `toPublicBuyBoxOffer()` and `toPublicOffer()` strip `sellerSku`, raw `stock`, `reserved`, `score`, `breakdown`, and `sellerTrustScore`. `CONDITION_WEIGHTS` and `ProductCondition` enum (7 values) match across PostgreSQL, `product-service`, and `inventory-service`.
- **Remaining Gaps:**
  - **Internal Service Caller Sanitization Mismatch (`cart-service`, `checkout-service`, `order-service`):** All three internal callers (`cart-service/src/clients/catalog.client.ts:101`, `checkout-service/src/services/pricing.service.ts:222`, `order-service/src/clients/catalog.client.ts:304`) call `GET /api/v1/public/offers/:id` without admin/service role elevation. Because `getOfferById()` strips `stock`, `reserved`, `sellerSku`, and `product`/`variant` joins for public callers, internal callers receive `undefined` stock (`NaN` math) and lose `product.name`/`variant.weightKg` on live requests. A dedicated `GET /api/v1/internal/offers/:id` endpoint guarded by `requireInternalService` is required in Gate 4A.
  - Buy Box scoring (`buybox.service.ts:78-92`) does **not** incorporate shipping cost (landed price), fulfillment ETA, customer ratings from `review-service`, or order defect/cancellation rates.
  - Live `verifySellerEligibility()` fails closed when `user-service`/`marketplace-service` are absent (requiring `SKIP_SELLER_ELIGIBILITY_CHECK=true` in DB-only CLI runs).
  - Pre-existing `TS2556` type error in `inventory-service/src/__tests__/offer-inventory.service.test.ts` lines 298–299 under `tsc --noEmit`.

---

### Area 4: Multi-Vendor Cart, Checkout, Inventory Reservations & Split Orders

- **Implemented:**
  - `cart-service` (Redis): validates `ProductOffer` (`status === 'ACTIVE'`, `moq`, `availableStock`), calculates `wholesaleTiers`, binds authoritative `sellerId`, and quotes coupons via `discount-service`.
  - `checkout-service` (`checkout.saga.ts`): 5-step orchestrated saga with Redis session locks (`acquireLock`), server-side catalogue re-pricing (`priceCart`), deadlock-safe deterministic sorted inventory locking across `offerId`/`variantId`, per-vendor proportional shipping/tax/discount allocation (`allocateProportionally`), idempotent order creation, reverse-order compensation stack (including `offerId` hold release fixed in `checkout.service.ts:211-213`), and pending mobile-money recovery (`confirmPaymentFromSystem`).
  - `order-service` (MongoDB `muni_orders`): creates Master Order + seller-specific `SubOrder`s deduplicated by unique sparse `checkoutSessionId`.
- **Remaining Gaps:**
  - **No PUDO / Delivery Method Parameter in Checkout:** `InitiateCheckoutSchema` accepts `shippingAddress` and `paymentMethod` only; customers cannot choose PUDO stations or express vs standard per vendor.
  - **Dual Messaging Bus:** `order-service`, `inventory-service`, and `payment-service` simultaneously publish/consume on **both Kafka and RabbitMQ** (`order.service.ts:10-12`, `payment-resolution.service.ts:2-4`, `inventory-service/src/consumers/order-rabbitmq.consumer.ts`), creating operational duplication and split-brain failure risk.
  - **Cross-DB Saga Boundary:** No transactional outbox between PostgreSQL (`inventory`/`payment`) and MongoDB (`order`); compensation + reservation expiry sweeps must remain healthy.
  - **Unverified Live Multi-Vendor Offer E2E:** `backend/e2e/checkout.flow.test.ts:104-117` still submits legacy `{ productId, variantId, sellerId }` without `offerId`, so multi-offer split-order checkout has unit/mock coverage only, not full-stack E2E proof.

---

### Area 5: Payment Lifecycle, Seller Balances, Commissions, Escrow, Refunds & Disputes

- **Implemented:**
  - `payment-service` (`muni_payment`): All money models migrated to PostgreSQL `DECIMAL(18,4)` (`PaymentTransaction`, `ProcessedWebhook`, per-(order, vendor) `EscrowHold`, `VendorBalance`, `VendorLedgerEntry`, `PlatformCommissionEntry`, `VendorPayout`).
  - Drivers: Real `mtn-momo.driver.ts`, `airtel-money.driver.ts` (with mandatory `currency-service` UGX conversion), and `visa-card.driver.ts` (SAQ A-EP tokenized + 3DS2); `flutterwave` and `pesapal` honestly fail closed with `503 PaymentMethodUnavailableError`.
  - Per-vendor escrow release (`escrow.service.ts:173-180`), transactional balance reservation on payout request, admin payout approval/rejection (`payout.service.ts`), plus PostgreSQL-backed `dispute-service`, `buyer-protection-service`, and `return-service`.
- **Critical Gaps:**
  - **Hardcoded `12.5%` Commission Disconnect & Unit Mismatch:** `order-service` (`order.service.ts:251`) and `payment-service` (`split.service.ts:26`) default to `0.125`, ignoring `Category.commissionFeePercent` (`product-service`, percentage `0..100`), `Store.commissionRate` (`marketplace-service`, `@default(5)`, percentage), and unpersisted admin overrides (`verification.api.ts`). **Approved Stage 4 Direction (Decision 1):** resolve commission at order/checkout boundary in strict precedence (`Admin seller/category override > Category default > Store default > Platform default`) without creating duplicate rate sources or mutating existing financial records.
  - **Payout Disbursement & Risk-Hold Gating Gaps:** `payout.service.ts:36-37` warns `pending-payment.worker.ts` only polls collections (`processing` B2C payouts lack reconciliation). Furthermore, `VendorPayoutService` and `releaseSubOrderVendorFunds` do not check whether mandatory `fraud-service` risk review remains unresolved (**Decision 2:** prevent payout release while mandatory review is unresolved).
  - **No Milestone Escrow in `payment-service`:** `EscrowHold` supports single hold/release/refund per `(orderId, vendorId)`, not multi-tranche B2B milestone disbursements.
  - **COD Settlement Isolation:** `PaymentMethod.cod` creates a `pending` `PaymentTransaction` that is never settled automatically from `fulfillment-service` COD cash remittance.

---

### Area 6: Delivery, PUDO, COD & Courier Reconciliation

- **Implemented:**
  - `shipping-service` (`muni_shipping`): Prisma models `Shipment`, `ShipmentEvent`, `DeliveryProof`, `PickupStation` (`PUDO-KLA-001`), and `PackageHold` (bcrypt-hashed 6-digit pickup code).
  - `fulfillment-service` (`muni_fulfillment`): Prisma models `Fulfillment`, `CodCollection` (100 UGX tolerance -> `VERIFIED`/`SHORT`/`DISPUTED`), `CashLedgerEntry` (keyed `riderId:date` EAT tracking `totalDue`, `totalCollected`, `totalRemitted`, `variance`, `OPEN`/`RECONCILED`/`FLAGGED`), `Rider`, `DigitalSignature`; gateway routes mounted under `/api/v1/rider`.
- **Missing / Disconnected:**
  - **End-to-End COD Remittance & Payout Gating:** Reconciling a `CashLedgerEntry` in `fulfillment-service` has no bank-statement/MoMo float verification and emits no settlement trigger to `payment-service` to transition COD `PaymentTransaction` -> `completed` and unlock `VendorBalance` for payout. Sellers face payout blockage or unbacked balance risk.
  - **PUDO Selection in Checkout & Storefront:** No PUDO station selection flow in `checkout-service`, `customer-web`, or `mobile`.
  - **Vendor Hub Drop-off Workflow:** Missing Seller Center parcel drop-off manifest / hub check-in QR/barcode workflow.
  - **Freight Container / Customs Domain:** Absent from backend (`admin-panel` `containers.api.ts` is mocked; `container-service` is homepage merchandising).

---

### Area 7: B2B Wholesale, RFQ, Trade Assurance & C2C Auctions / Best Offer

- **Implemented / Partial:**
  - `order-service/src/services/wholesale.service.ts`: Upgraded from in-memory `Map` to MongoDB persistence (`WholesaleRepository`), enforces `offer.moq`, consumes dynamic `offer.wholesaleTiers`, calculates `depositAmount` (`30%` for `DEPOSIT_MILESTONE`), and enforces role-gated transitions (`confirmTradeAssurancePayment`, `releaseTradeAssuranceEscrow`, `disputeTradeAssurance`, `refundTradeAssuranceEscrow`).
  - `chat-service/src/services/offer.service.ts`: Real-time P2P counter-offer workflow emitting HMAC-signed JWT `checkoutToken`s (`OFFER_CHECKOUT_SECRET`).
- **Missing / Broken:**
  - **Trade Assurance Has No Financial Backing:** `wholesale.service.ts:11-16` documents that Trade Assurance is a status state machine only — it does **not** initiate payment, lock milestone escrow, or credit `VendorBalance` in `payment-service`.
  - **`WholesaleCheckoutPage.tsx` Is a Dead Mock** and unrouted; Seller Center has no wholesale tier management UI.
  - **RFQs & Quotations (0%):** No RFQ board, multi-supplier bidding, quote comparison, or quote-to-order conversion.
  - **Incoterms & B2B Trade Docs (0%):** No FOB/CIF/EXW terms, pro-forma PDFs, packing lists, or customs declarations.
  - **eBay Auctions & Proxy Bidding (0%):** Zero auction models, bid sequencing, max proxy bid auto-increments, reserve price, or soft-close anti-sniping extensions anywhere.
  - **Chat Best Offer Disconnection:** `cart-service` and `checkout-service` have **no `checkoutToken` verification or redemption path**, rendering `chat-service`'s accepted offer tokens non-actionable at checkout.
  - **C2C Used Grading Workflows:** No required multi-angle condition verification photos or standardized grading rubric linked to `ProductCondition`.

---

### Area 8: Security, Fraud Prevention, Observability & Reliability

- **Implemented:** Edge identity stripping + HMAC assertions, `pubReadOnly` gateway guards, SAQ A-EP card tokenization, fail-closed `placeholder-secrets.ts`, webhook HMAC + `ProcessedWebhook` deduplication, OpenTelemetry (`telemetry.ts` -> Jaeger), Sentry error hooks, Prometheus client scaffolding, Trivy/OPA/Falco manifests, `security-scan.yml`.
- **Critical Gaps:**
  - **Disconnected & Miscalibrated `fraud-service`:** `fraud.service.ts` persists cases to PostgreSQL (`muni_fraud`), but has **zero Kafka consumers**, is **never called by `checkout-service` or `payment-service`**, and checks USD-era constants (`HIGH_VALUE_THRESHOLD = 500`, `VELOCITY_24H_THRESHOLD = 1000` UGX — roughly $0.13 and $0.27 USD!) which would `REVIEW`/`BLOCK` nearly every legitimate Ugandan order if wired as-is.
  - **No Persisted Admin Audit Log:** `auth-service` lacks an audit log table/endpoint (`admin-panel` mocks activity logs).
  - **Non-Postgres Data Loss Risk (`docs/DISASTER_RECOVERY.md`):** Automated hourly backups (`postgres-backup` container) cover PostgreSQL only; **MongoDB (`muni_orders`, `chat` conversations/offers) and local media/KYC uploads are not backed up**.
  - **Observability Readiness Unverified Live:** While Jaeger/Kibana/Prometheus configs exist, `monitoring/` alerts/dashboards and log shipping have not been verified end-to-end under load.

---

### Area 9: Automated Testing, Integration Testing & E2E Coverage

- **Implemented:** Strong unit test coverage across TypeScript services (e.g., `product-service`: 19 suites / 340 tests; `inventory-service`: 4 suites / 67 tests), Vitest tests in web frontends, Jest-Expo tests in `mobile/`, `pytest` suites in the 4 Python prototypes, `ci.yml` workspace lint/typecheck/test, `e2e.yml` full compose checkout test, `k6` scripts (`backend/tests/load`, `load-tests`).
- **Gaps & Unverified Coverage:**
  - **Stale E2E Money Path:** `backend/e2e/checkout.flow.test.ts` tests single-vendor `variantId` cart items, NOT multi-vendor `ProductOffer` carts, Buy Box selection, split suborders, or multi-vendor escrow release.
  - **CI Exclusion Blind Spots:** `ci.yml` does not test Python services (`pytest`), `mobile/` tests run separately in `mobile-ci.yml`, `inventory-service` retains pre-existing `TS2556` in `offer-inventory.service.test.ts`, and `inventory.scope.test.ts` fails in strict loopback-blocked sandboxes.
  - **Shallow Browser E2E & Load Tests:** `backend/tests/e2e/customer-checkout.spec.ts` checks UI click navigation without asserting order creation; `k6` load scripts target legacy endpoints and have no auction/flash-sale concurrency scenarios.

---

### Area 10: Deployment, Database Ownership & Operational Readiness

- **Implemented:** Consolidated root `docker-compose.yml` launching 34 TS services + `api-gateway` + 3 web apps + `nginx` + `db-migrator` + `postgres-backup` + Postgres 16, Mongo 7, Redis 7, Kafka, RabbitMQ, Elasticsearch 8, MinIO, Jaeger, Kibana. Terraform AWS modules + Helm + Kustomize scaffolds exist in `backend/infrastructure/`.
- **Gaps:**
  - **Shared DB Coupling:** `product-service` and `inventory-service` both connect to `muni_products` (requiring manual Prisma schema mirroring; prevented by design in `01-create-databases.sql`, but a migration lock & scaling bottleneck at higher write throughput).
  - **Missing `container-service` Migrations:** `muni_container` database is provisioned in Postgres init SQL, `schema.prisma` exists, yet `container-service` has zero migrations and is excluded from `backend/migrator/migrate.sh`.
  - **Redundant Runtime Footprint:** `search-service` runs in `docker-compose.yml` despite gateway routing `/search` to `product-service`; running 35+ containers (plus dual Kafka + RabbitMQ) inflates memory/CPU overhead and blast radius.
  - **Python Services Unbuilt in Compose:** `Dockerfile.python` is unreferenced in `docker-compose.yml`, Terraform, Helm, or CI/CD workflows.

---

## 3. Polyglot Architecture Audit (TypeScript / Python / Go)

### 3.1 Investigation of Existing Python Services (Why They Are Not Integrated)

Inspection of all 34 backend services confirms **4 services** contain dual implementations — TypeScript (`src/`, `Dockerfile`) alongside Python/FastAPI (`app/`, `tests/`, `requirements.txt`, `Dockerfile.python`):

| Service | Compose Runtime | Why Python Is Not Integrated | Code & Dependency Reality | Recommended Stage 4 Action |
|---|---|---|---|---|
| `user-service` | Node 20 (`Dockerfile`, port `3001`) | `docker-compose.yml` only builds `Dockerfile` (TS). `user-service` TS has Prisma migrations and active `scorecard` / `sellerTrust` routes wired to `api-gateway`. | Python `app/` (`46` `.py` files) re-implements standard SQLAlchemy/FastAPI CRUD for users, addresses, seller trust. Zero ML/data workloads. | **Decommission Python** in `user-service`. CRUD + auth/RBAC belongs in the active TS service. |
| `currency-service` | Node 20 (`Dockerfile`, port `4013`) | `docker-compose.yml` builds `Dockerfile` (TS). Gateway & `payment-service` call TS instance (`4013`). | Python `app/` (`18` `.py` files) re-implements HTTP rate lookup + Redis caching + Kafka publish. Zero ML/analytics benefit. | **Decommission Python** in `currency-service`. Keep lightweight TS service. |
| `analytics-service` | Node 20 (`Dockerfile`, port `4009`) | `docker-compose.yml` builds `Dockerfile` (TS). Worse: **both** TS (`admin-analytics.service.ts`) and Python (`admin_analytics.py`) return **identical hardcoded mock numbers** (`385,400,000 UGX`, `Kampala Electronics Hub`). | `requirements.txt` contains only `fastapi`, `uvicorn`, `pydantic`, `redis`, `aiokafka`, `pyjwt`, `httpx`, `pytest` — **no `numpy`, `pandas`, or `scikit-learn`**. | **Switch to Python (`Dockerfile.python`)** + build genuine Kafka-fed warehouse/cohort aggregation, demand forecasting & seller BI in Python. |
| `recommendation-service` | Node 20 (`Dockerfile`, port `4008`) | `docker-compose.yml` builds `Dockerfile` (TS). Python (`34` `.py` files) implements the same Redis/in-memory co-view/FBT heuristics as TS without persistent model training. | `requirements.txt` lacks ML libraries (`numpy`, `scipy`, `scikit-learn`, `lightfm`). `event_store.py` uses in-memory lists and static `PRODUCT_CATALOG` fallbacks. | **Switch to Python (`Dockerfile.python`)** + replace heuristics with real collaborative filtering, FBT matrix/embeddings & feature store persisted in Postgres/Redis. |

**Why `Dockerfile.python` stayed disconnected:** All 4 Python services were built as feature-parity FastAPI rewrites mirroring existing TS ports and `x-internal-identity` conventions, while `docker-compose.yml`, `turbo.json`, `ci.yml`, and `backend/Dockerfile` templates remained standardized on the Node.js npm workspace. Additionally, because `user-service` and `currency-service` were pure CRUD duplicates, nobody switched the compose build targets to Python.

### 3.2 Workload Placement Strategy (Genuine Workloads Only — Zero Artificial Rewrites)

- **TypeScript / Node.js (Keep ~85% of Core Marketplace):**
  - Retain `api-gateway`, `auth-service`, `user-service`, `product-service`, `inventory-service`, `cart-service`, `checkout-service`, `order-service`, `payment-service`, `fulfillment-service`, `shipping-service`, `dispute-service`, `buyer-protection-service`, `return-service`, `currency-service`, `tax-service`, `discount-service`, `marketplace-service`, `notification-service`, `chat-service`, `media-service`, `review-service`, `qa-service`, `loyalty-service`, `wishlist-service`, `support-service`, `advertising-service`, `container-service`, `newsletter-service`, `seller-education-service`.
  - Reason: Mature Prisma/Mongoose models, Zod contracts, financial `Decimal` tests, and Stage 3 multi-vendor hardening already exist here. Rewriting CRUD or transactional services into Python/Go would introduce regressions for zero gain.
- **Python (Intelligence, Data & ML Runtime):**
  1. `recommendation-service` (switched to Python runtime in Compose/CI): Co-occurrence / collaborative filtering, embedding/session recommendations, FBT bundle scoring fed by Kafka streams + catalogue sync.
  2. `analytics-service` (switched to Python runtime in Compose/CI): Real ETL/OLAP aggregation replacing hardcoded mocks, seller cohort/GMV/refund trends, demand forecasting, category conversion funnels.
  3. **Fraud Risk Scoring Worker / ML Engine (Python module or sidecar behind `fraud-service`):** Anomaly detection, device/account graph velocity, COD abuse scoring & chargeback prediction paired with TS synchronous UGX-calibrated rules.
  4. **Pricing Intelligence (Python worker feeding `pricing-service`):** Price elasticity estimation, Buy Box win-probability simulation, outlier/predatory price anomaly alerts.
- **Go (High-Concurrency & Sub-Millisecond Sequencing — `go=0` currently):**
  - **New `auction-service` (Go):** eBay-style real-time auctions with proxy auto-bidding require strict deterministic bid serialization, atomic lock-free or sharded per-auction state machines, sub-10ms anti-sniping soft-close window extensions under thundering-herd close traffic, and thousands of concurrent WebSocket/SSE live bid listeners. Go (`net/http` / `gorilla/websocket` or `nhooyr/websocket` + single-writer actor goroutines backed by Redis Lua + PostgreSQL serializable audit ledger) is an authentic, high-value fit.
  - **No Go rewrites of existing services:** Do not rewrite `api-gateway`, `order-service`, or `payment-service` in Go. Optional future Go extraction is limited strictly to proven high-throughput hot paths (e.g., transactional outbox relay or flash-sale lock worker) if `k6` load testing demonstrates Node bottlenecks.

---

## 4. Priority Architectural & Financial Risk Register

| Risk ID | Severity | Domain | Description & Impact |
|---|---|---|---|
| **R-01** | **Critical** | Commissions / Finance | `order-service` and `payment-service` hardcode `12.5%` commission, ignoring `Category.commissionFeePercent` and `Store.commissionRate` (`5%`), causing silent seller over/under-charging. |
| **R-02** | **Critical** | COD Cash & Payouts | `fulfillment-service` `CashLedgerEntry` does not settle `payment-service` COD transactions or gate seller payouts on verified courier remittance — risk of platform paying sellers for unremitted/stolen COD cash. |
| **R-03** | **Critical** | Fraud Bypass | `fraud-service` is disconnected from checkout/payments and uses USD thresholds (`500` UGX = $0.13), leaving orders completely unscored against velocity/account fraud. |
| **R-04** | **High** | B2B Trade Assurance | `order-service` Trade Assurance only changes label fields (`escrowStatus`) with zero real `payment-service` escrow holds or milestone releases. |
| **R-05** | **High** | Payout Reconciliation | B2C MoMo payouts stuck in `processing` have no background status reconciliation worker (`payout.service.ts:36-37`). |
| **R-06** | **High** | Operational Data Loss | `analytics-service` serves hardcoded demo data; MongoDB (`muni_orders`, `chat`) and KYC/media uploads lack automated backups (`DISASTER_RECOVERY.md`). |
| **R-07** | **Medium** | Architecture / Ops | Dual messaging brokers (Kafka + RabbitMQ), orphaned `search-service`, missing `container-service` migrations, and unverified Python runtime in Compose. |
| **R-08** | **Medium** | E2E / Verification | `backend/e2e` tests legacy `variantId` flow only; zero live E2E proof of multi-vendor `ProductOffer` split orders, PUDO checkout, or Buy Box checkout. |
| **R-09** | **Critical** | Internal Offer Read Contract | `cart-service`, `checkout-service`, and `order-service` call `/api/v1/public/offers/:id` without service-level access to `stock`, `reserved`, or `product`/`variant` joins after public sanitization, yielding `NaN` stock calculations on live checkouts. |

---

## 5. Approved Stage 4 Architectural Decisions

1. **Decision 1 — Commission Precedence:** Effective commission resolves in strict precedence: **(1) Admin-approved seller/category override -> (2) Category default (`Category.commissionFeePercent`) -> (3) Store default (`Store.commissionRate`) -> (4) Platform default (`12.5%`)**. Resolved at the order/checkout boundary, normalized to decimal fraction, and stored as an immutable financial snapshot on the order and payment ledger without altering historical orders or duplicating existing category/store commission models.
2. **Decision 2 — Fraud Detection & Payout Gating:** Replace USD-assumed rules with currency-aware risk scoring (UGX primary, converting multi-currency orders to UGX for threshold evaluation); wire fraud assessment into checkout and payment workflows with explicit safe fallback (high-value orders require review/limits when degraded; low-value/safe traffic is not universally blocked); and prevent vendor payout/escrow release while mandatory risk review remains unresolved.
3. **Decision 3 — Freight Containers Feature Flag:** Gate `admin-panel` Freight Containers behind a disabled-by-default feature flag until backed by a real `shipping-service` implementation; do not introduce a duplicate shipment-tracking service.
