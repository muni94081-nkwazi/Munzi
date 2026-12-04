import crypto from 'crypto';
import {
  CreateCommissionOverrideSchema,
  DEFAULT_PLATFORM_COMMISSION_PERCENT,
  UpdateCommissionOverrideSchema,
  percentToFraction,
  type CommissionResolution,
  type CommissionSource,
  type CreateCommissionOverrideInput,
  type SellerCommissionOverride,
  type UpdateCommissionOverrideInput,
} from '../models/commission.model.js';
import { prismaCommissionOverrideRepository } from '../repositories/prisma-commission.repository.js';
import { prismaStoreRepository } from '../repositories/prisma-marketplace.repository.js';
import type {
  CommissionOverrideFilter,
  ICommissionOverrideRepository,
} from '../types/commission-repository.js';
import type { IStoreRepository } from '../types/repositories.js';

export class CommissionService {
  constructor(
    private readonly overrideRepo: ICommissionOverrideRepository = prismaCommissionOverrideRepository,
    private readonly storeRepo: IStoreRepository = prismaStoreRepository,
  ) {}

  async listOverrides(filter: CommissionOverrideFilter = {}): Promise<SellerCommissionOverride[]> {
    return this.overrideRepo.findAll(filter);
  }

  async getOverride(id: string): Promise<SellerCommissionOverride | null> {
    return this.overrideRepo.findById(id);
  }

  async createOverride(
    input: CreateCommissionOverrideInput,
    approvedBy: string,
  ): Promise<SellerCommissionOverride> {
    if (!approvedBy || !approvedBy.trim()) {
      const err = new Error('Admin identity is required to approve a commission override');
      (err as any).status = 401;
      throw err;
    }

    const parsed = CreateCommissionOverrideSchema.parse(input);
    const now = new Date().toISOString();

    return this.overrideRepo.createAndSupersedeSameScope({
      id:                    crypto.randomUUID(),
      sellerId:              parsed.sellerId,
      categoryId:            parsed.categoryId ?? null,
      tier:                  parsed.tier ?? null,
      commissionRatePercent: parsed.commissionRatePercent,
      reason:                parsed.reason ?? null,
      approvedBy:            approvedBy.trim(),
      isActive:              true,
      effectiveFrom:         parsed.effectiveFrom ?? now,
      effectiveUntil:        parsed.effectiveUntil ?? null,
      createdAt:             now,
      updatedAt:             now,
    });
  }

  async updateOverride(
    id: string,
    input: UpdateCommissionOverrideInput,
  ): Promise<SellerCommissionOverride | null> {
    const parsed = UpdateCommissionOverrideSchema.parse(input);
    return this.overrideRepo.update(id, parsed);
  }

  async deactivateOverride(id: string): Promise<SellerCommissionOverride | null> {
    const now = new Date().toISOString();
    return this.overrideRepo.update(id, {
      isActive:       false,
      effectiveUntil: now,
    });
  }

  /**
   * Resolve effective seller commission following Decision 1 precedence:
   *   1. Admin-approved seller/category override (`(sellerId, categoryId)` > `(sellerId, NULL)`)
   *   2. Category default commission (`product-service` `Category.commissionFeePercent`, > 0)
   *   3. Store default commission (`Store.commissionRate`, > 0)
   *   4. Platform default commission (`12.5%`)
   */
  async resolveCommission(params: {
    sellerId: string;
    categoryId?: string | null;
    categoryCommissionPercent?: number | null;
    at?: Date;
  }): Promise<CommissionResolution> {
    const categoryId = params.categoryId?.trim() || null;
    const at = params.at ?? new Date();

    const [{ exactOverride, sellerOverride }, store] = await Promise.all([
      this.overrideRepo.findActiveForResolution(params.sellerId, categoryId, at),
      this.storeRepo.findBySlugOrId(params.sellerId),
    ]);

    const categoryPercent =
      params.categoryCommissionPercent !== undefined && params.categoryCommissionPercent !== null
        ? Number(params.categoryCommissionPercent)
        : null;

    if (categoryPercent !== null && (!Number.isFinite(categoryPercent) || categoryPercent < 0 || categoryPercent > 100)) {
      throw new RangeError(`categoryCommissionPercent must be between 0 and 100, got ${categoryPercent}`);
    }

    const storePercent = store && Number.isFinite(Number(store.commissionRate))
      ? Number(store.commissionRate)
      : null;

    let effectivePercent: number = DEFAULT_PLATFORM_COMMISSION_PERCENT;
    let source: CommissionSource = 'PLATFORM_DEFAULT';
    let selectedOverride: SellerCommissionOverride | null = null;

    if (exactOverride) {
      effectivePercent = exactOverride.commissionRatePercent;
      source = 'SELLER_CATEGORY_OVERRIDE';
      selectedOverride = exactOverride;
    } else if (sellerOverride) {
      effectivePercent = sellerOverride.commissionRatePercent;
      source = 'SELLER_OVERRIDE';
      selectedOverride = sellerOverride;
    } else if (categoryPercent !== null && categoryPercent > 0) {
      effectivePercent = categoryPercent;
      source = 'CATEGORY_DEFAULT';
    } else if (storePercent !== null && storePercent > 0) {
      effectivePercent = storePercent;
      source = 'STORE_DEFAULT';
    }

    return {
      sellerId:                       params.sellerId,
      categoryId,
      effectiveCommissionRatePercent: effectivePercent,
      effectiveCommissionRate:        percentToFraction(effectivePercent),
      commissionSource:               source,
      override:                       selectedOverride,
      categoryCommissionPercent:      categoryPercent,
      storeCommissionRatePercent:     storePercent,
      platformDefaultPercent:         DEFAULT_PLATFORM_COMMISSION_PERCENT,
      resolvedAt:                     at.toISOString(),
    };
  }
}

export const commissionService = new CommissionService();
