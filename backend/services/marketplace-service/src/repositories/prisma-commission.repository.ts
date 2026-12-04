import { Prisma } from '../generated/prisma/index.js';
import { prisma } from '../db/prisma.js';
import type { SellerCommissionOverride } from '../models/commission.model.js';
import type {
  CommissionOverrideFilter,
  ICommissionOverrideRepository,
} from '../types/commission-repository.js';

type Row = Prisma.SellerCommissionOverrideGetPayload<Record<string, never>>;

function toDomain(row: Row): SellerCommissionOverride {
  return {
    id:                    row.id,
    sellerId:              row.sellerId,
    categoryId:            row.categoryId,
    tier:                  row.tier,
    commissionRatePercent: row.commissionRatePercent,
    reason:                row.reason,
    approvedBy:            row.approvedBy,
    isActive:              row.isActive,
    effectiveFrom:         row.effectiveFrom.toISOString(),
    effectiveUntil:        row.effectiveUntil ? row.effectiveUntil.toISOString() : null,
    createdAt:             row.createdAt.toISOString(),
    updatedAt:             row.updatedAt.toISOString(),
  };
}

export class PrismaCommissionOverrideRepository implements ICommissionOverrideRepository {
  async findAll(filter: CommissionOverrideFilter = {}): Promise<SellerCommissionOverride[]> {
    const where: Prisma.SellerCommissionOverrideWhereInput = {};
    if (filter.sellerId !== undefined) where.sellerId = filter.sellerId;
    if (filter.categoryId !== undefined) where.categoryId = filter.categoryId;
    if (filter.activeOnly) {
      const now = new Date();
      where.isActive = true;
      where.effectiveFrom = { lte: now };
      where.OR = [{ effectiveUntil: null }, { effectiveUntil: { gte: now } }];
    }

    const rows = await prisma.sellerCommissionOverride.findMany({
      where,
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });
    return rows.map(toDomain);
  }

  async findById(id: string): Promise<SellerCommissionOverride | null> {
    const row = await prisma.sellerCommissionOverride.findUnique({ where: { id } });
    return row ? toDomain(row) : null;
  }

  async findActiveForResolution(
    sellerId: string,
    categoryId: string | null,
    at: Date,
  ): Promise<{
    exactOverride: SellerCommissionOverride | null;
    sellerOverride: SellerCommissionOverride | null;
  }> {
    const scopeFilters: Prisma.SellerCommissionOverrideWhereInput[] = [{ categoryId: null }];
    if (categoryId) scopeFilters.unshift({ categoryId });

    const rows = await prisma.sellerCommissionOverride.findMany({
      where: {
        sellerId,
        isActive: true,
        effectiveFrom: { lte: at },
        AND: [
          { OR: [{ effectiveUntil: null }, { effectiveUntil: { gte: at } }] },
          { OR: scopeFilters },
        ],
      },
      orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    });

    const exactRow = categoryId ? rows.find((r) => r.categoryId === categoryId) : undefined;
    const globalRow = rows.find((r) => r.categoryId === null);

    return {
      exactOverride:  exactRow ? toDomain(exactRow) : null,
      sellerOverride: globalRow ? toDomain(globalRow) : null,
    };
  }

  async createAndSupersedeSameScope(override: SellerCommissionOverride): Promise<SellerCommissionOverride> {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      // Preserve prior overrides as inactive audit history instead of overwriting them in place.
      await tx.sellerCommissionOverride.updateMany({
        where: {
          sellerId:   override.sellerId,
          categoryId: override.categoryId,
          isActive:   true,
        },
        data: {
          isActive:       false,
          effectiveUntil: now,
        },
      });

      const created = await tx.sellerCommissionOverride.create({
        data: {
          id:                    override.id,
          sellerId:              override.sellerId,
          categoryId:            override.categoryId,
          tier:                  override.tier ?? null,
          commissionRatePercent: override.commissionRatePercent,
          reason:                override.reason ?? null,
          approvedBy:            override.approvedBy,
          isActive:              override.isActive,
          effectiveFrom:         new Date(override.effectiveFrom),
          effectiveUntil:        override.effectiveUntil ? new Date(override.effectiveUntil) : null,
        },
      });

      return toDomain(created);
    });
  }

  async update(
    id: string,
    patch: Partial<SellerCommissionOverride>,
  ): Promise<SellerCommissionOverride | null> {
    try {
      const data: Prisma.SellerCommissionOverrideUpdateInput = {};
      if (patch.tier !== undefined) data.tier = patch.tier;
      if (patch.commissionRatePercent !== undefined) data.commissionRatePercent = patch.commissionRatePercent;
      if (patch.reason !== undefined) data.reason = patch.reason;
      if (patch.isActive !== undefined) data.isActive = patch.isActive;
      if (patch.effectiveFrom !== undefined) data.effectiveFrom = new Date(patch.effectiveFrom);
      if (patch.effectiveUntil !== undefined) {
        data.effectiveUntil = patch.effectiveUntil ? new Date(patch.effectiveUntil) : null;
      }

      const updated = await prisma.sellerCommissionOverride.update({
        where: { id },
        data,
      });
      return toDomain(updated);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        return null;
      }
      throw err;
    }
  }
}

export const prismaCommissionOverrideRepository = new PrismaCommissionOverrideRepository();
