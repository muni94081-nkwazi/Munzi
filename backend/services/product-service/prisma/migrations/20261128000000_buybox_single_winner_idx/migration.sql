-- Partial unique index: at most one Buy Box winner per variant.
-- Complements the runtime mutex + advisory lock + FOR UPDATE protections
-- in buybox.service.ts with a database-level uniqueness constraint.
-- Additive only — no DROP, no TRUNCATE, no data modification.
CREATE UNIQUE INDEX IF NOT EXISTS "idx_product_offer_single_buybox_winner"
  ON "ProductOffer" ("variantId")
  WHERE "isBuyBoxWinner" = true;
