import { z } from 'zod';

export const DEFAULT_PLATFORM_COMMISSION_PERCENT = 12.5;

export type CommissionSource =
  | 'SELLER_CATEGORY_OVERRIDE'
  | 'SELLER_OVERRIDE'
  | 'CATEGORY_DEFAULT'
  | 'STORE_DEFAULT'
  | 'PLATFORM_DEFAULT';

export interface SellerCommissionOverride {
  id: string;
  sellerId: string;
  categoryId: string | null;
  tier?: string | null;
  commissionRatePercent: number;
  reason?: string | null;
  approvedBy: string;
  isActive: boolean;
  effectiveFrom: string;
  effectiveUntil?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CommissionResolution {
  sellerId: string;
  categoryId: string | null;
  effectiveCommissionRatePercent: number;
  effectiveCommissionRate: number;
  commissionSource: CommissionSource;
  override: SellerCommissionOverride | null;
  categoryCommissionPercent: number | null;
  storeCommissionRatePercent: number | null;
  platformDefaultPercent: number;
  resolvedAt: string;
}

/**
 * Normalize a commission percentage (0..100) into a 4-decimal fraction (0..1)
 * matching Decimal(6,4) ledger persistence.
 */
export function percentToFraction(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError(`Commission percentage must be between 0 and 100, got ${percent}`);
  }
  return Number((percent / 100).toFixed(4));
}

export const CreateCommissionOverrideSchema = z.object({
  sellerId:              z.string().trim().min(1, 'sellerId is required'),
  categoryId:            z.string().trim().min(1).nullable().optional().transform((v) => v ?? null),
  tier:                  z.enum(['bronze', 'silver', 'gold', 'platinum']).nullable().optional().transform((v) => v ?? null),
  commissionRatePercent: z.number().finite().min(0, 'Commission cannot be negative').max(100, 'Commission cannot exceed 100%'),
  reason:                z.string().trim().max(500).nullable().optional().transform((v) => v ?? null),
  effectiveFrom:         z.string().datetime({ offset: true }).optional().or(z.string().datetime().optional()),
  effectiveUntil:        z.string().datetime({ offset: true }).nullable().optional().or(z.string().datetime().nullable().optional()),
}).refine(
  (data) => {
    if (data.effectiveFrom && data.effectiveUntil) {
      return Date.parse(data.effectiveUntil) > Date.parse(data.effectiveFrom);
    }
    return true;
  },
  {
    message: 'effectiveUntil must be strictly after effectiveFrom',
    path:    ['effectiveUntil'],
  },
);

export const UpdateCommissionOverrideSchema = z.object({
  tier:                  z.enum(['bronze', 'silver', 'gold', 'platinum']).nullable().optional(),
  commissionRatePercent: z.number().finite().min(0).max(100).optional(),
  reason:                z.string().trim().max(500).nullable().optional(),
  isActive:              z.boolean().optional(),
  effectiveFrom:         z.string().datetime({ offset: true }).optional().or(z.string().datetime().optional()),
  effectiveUntil:        z.string().datetime({ offset: true }).nullable().optional().or(z.string().datetime().nullable().optional()),
}).refine(
  (data) => {
    if (data.effectiveFrom && data.effectiveUntil) {
      return Date.parse(data.effectiveUntil) > Date.parse(data.effectiveFrom);
    }
    return true;
  },
  {
    message: 'effectiveUntil must be strictly after effectiveFrom',
    path:    ['effectiveUntil'],
  },
);

export const ResolveCommissionQuerySchema = z.object({
  sellerId:                  z.string().trim().min(1, 'sellerId is required'),
  categoryId:                z.string().trim().min(1).optional(),
  categoryCommissionPercent: z.preprocess(
    (v) => (v === undefined || v === '' ? undefined : Number(v)),
    z.number().finite().min(0).max(100).optional(),
  ),
});

export type CreateCommissionOverrideInput = z.input<typeof CreateCommissionOverrideSchema>;
export type UpdateCommissionOverrideInput = z.input<typeof UpdateCommissionOverrideSchema>;
