import type { SellerCommissionOverride } from '../models/commission.model.js';
import type {
  CommissionOverrideFilter,
  ICommissionOverrideRepository,
} from '../types/commission-repository.js';

function isEffectiveAt(override: SellerCommissionOverride, atMs: number): boolean {
  if (!override.isActive) return false;
  if (Date.parse(override.effectiveFrom) > atMs) return false;
  if (override.effectiveUntil && Date.parse(override.effectiveUntil) < atMs) return false;
  return true;
}

export class MemoryCommissionOverrideRepository implements ICommissionOverrideRepository {
  private readonly items = new Map<string, SellerCommissionOverride>();

  clear(): void {
    this.items.clear();
  }

  seed(override: SellerCommissionOverride): void {
    this.items.set(override.id, structuredClone(override));
  }

  async findAll(filter: CommissionOverrideFilter = {}): Promise<SellerCommissionOverride[]> {
    const nowMs = Date.now();
    return [...this.items.values()]
      .filter((item) => {
        if (filter.sellerId !== undefined && item.sellerId !== filter.sellerId) return false;
        if (filter.categoryId !== undefined && item.categoryId !== filter.categoryId) return false;
        if (filter.activeOnly && !isEffectiveAt(item, nowMs)) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom) || Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((item) => structuredClone(item));
  }

  async findById(id: string): Promise<SellerCommissionOverride | null> {
    const found = this.items.get(id);
    return found ? structuredClone(found) : null;
  }

  async findActiveForResolution(
    sellerId: string,
    categoryId: string | null,
    at: Date,
  ): Promise<{
    exactOverride: SellerCommissionOverride | null;
    sellerOverride: SellerCommissionOverride | null;
  }> {
    const atMs = at.getTime();
    const candidates = [...this.items.values()]
      .filter((item) => item.sellerId === sellerId && isEffectiveAt(item, atMs))
      .sort((a, b) => Date.parse(b.effectiveFrom) - Date.parse(a.effectiveFrom) || Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const exact = categoryId ? candidates.find((item) => item.categoryId === categoryId) ?? null : null;
    const global = candidates.find((item) => item.categoryId === null) ?? null;

    return {
      exactOverride:  exact ? structuredClone(exact) : null,
      sellerOverride: global ? structuredClone(global) : null,
    };
  }

  async createAndSupersedeSameScope(override: SellerCommissionOverride): Promise<SellerCommissionOverride> {
    const nowIso = new Date().toISOString();
    for (const [id, existing] of this.items.entries()) {
      if (
        existing.sellerId === override.sellerId
        && existing.categoryId === override.categoryId
        && existing.isActive
      ) {
        this.items.set(id, {
          ...existing,
          isActive: false,
          effectiveUntil: nowIso,
          updatedAt: nowIso,
        });
      }
    }

    const stored = structuredClone(override);
    this.items.set(stored.id, stored);
    return structuredClone(stored);
  }

  async update(
    id: string,
    patch: Partial<SellerCommissionOverride>,
  ): Promise<SellerCommissionOverride | null> {
    const existing = this.items.get(id);
    if (!existing) return null;

    const updated: SellerCommissionOverride = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.items.set(id, updated);
    return structuredClone(updated);
  }
}
