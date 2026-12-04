-- CreateTable
CREATE TABLE "seller_commission_overrides" (
    "id" TEXT NOT NULL,
    "seller_id" TEXT NOT NULL,
    "category_id" TEXT,
    "tier" TEXT,
    "commission_rate_percent" DOUBLE PRECISION NOT NULL,
    "reason" TEXT,
    "approved_by" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "effective_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effective_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "seller_commission_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "seller_commission_overrides_seller_id_category_id_is_active_idx" ON "seller_commission_overrides"("seller_id", "category_id", "is_active");

-- CreateIndex
CREATE INDEX "seller_commission_overrides_seller_id_is_active_idx" ON "seller_commission_overrides"("seller_id", "is_active");
