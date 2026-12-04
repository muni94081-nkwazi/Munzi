import type { SellerCommissionOverride } from '../models/commission.model.js';

export interface CommissionOverrideFilter {
  sellerId?: string;
  categoryId?: string | null;
  activeOnly?: boolean;
}

export interface ICommissionOverrideRepository {
  findAll(filter?: CommissionOverrideFilter): Promise<SellerCommissionOverride[]>;
  findById(id: string): Promise<SellerCommissionOverride | null>;
  findActiveForResolution(
    sellerId: string,
    categoryId: string | null,
    at: Date,
  ): Promise<{
    exactOverride: SellerCommissionOverride | null;
    sellerOverride: SellerCommissionOverride | null;
  }>;
  createAndSupersedeSameScope(override: SellerCommissionOverride): Promise<SellerCommissionOverride>;
  update(id: string, patch: Partial<SellerCommissionOverride>): Promise<SellerCommissionOverride | null>;
}
