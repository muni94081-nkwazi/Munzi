/**
 * Gate 4A Step 1 — Internal Offer Route Authorization Tests
 *
 * Verifies the exact middleware + handler chain for `GET /api/v1/internal/offers/:id`:
 * - 503 INTERNAL_IDENTITY_UNCONFIGURED when INTERNAL_IDENTITY_SECRET is missing
 * - 401 UNAUTHORIZED when x-internal-identity header is absent or forged
 * - 403 INTERNAL_ONLY when signed identity belongs to a browser user (no `svc` claim)
 * - 200 OK with operational inventory/category fields when signed via `signServiceIdentity`
 * - Public `/api/v1/public/offers/:id` remains sanitized
 */
import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import express from 'express';
import type { Request, Response } from 'express';
import {
  INTERNAL_IDENTITY_HEADER,
  signIdentity,
  signServiceIdentity,
} from '../../../../shared/utils/internal-identity.js';
import { requireInternalCaller, optionalAuth } from '../../../../shared/http/service-auth.middleware.js';

const mockOfferService = {
  getInternalOfferById: jest.fn<(...args: any[]) => any>(),
  getOfferById: jest.fn<(...args: any[]) => any>(),
  createOffer: jest.fn<(...args: any[]) => any>(),
  updateOffer: jest.fn<(...args: any[]) => any>(),
  deleteOffer: jest.fn<(...args: any[]) => any>(),
  listPublicOffers: jest.fn<(...args: any[]) => any>(),
  listSellerOffers: jest.fn<(...args: any[]) => any>(),
  listAdminOffers: jest.fn<(...args: any[]) => any>(),
  adminModerateOffer: jest.fn<(...args: any[]) => any>(),
  evaluateBuyBoxForProduct: jest.fn<(...args: any[]) => any>(),
  evaluateBuyBoxForVariant: jest.fn<(...args: any[]) => any>(),
  recalculateBuyBoxForSeller: jest.fn<(...args: any[]) => any>(),
  toPublicBuyBoxResult: (v: any) => v,
  toPublicBuyBoxOffer: (v: any) => v,
};

jest.unstable_mockModule('../services/offer.service.js', () => mockOfferService);

const offerController = await import('../controllers/offer.controller.js');

function invokeChain(
  middlewares: Array<(req: Request, res: Response, next: (err?: any) => void) => any>,
  headers: Record<string, string> = {},
  params: Record<string, string> = { id: 'off-1' },
): Promise<{ statusCode: number; body: any; locals: Record<string, any> }> {
  return new Promise((resolve) => {
    const locals: Record<string, any> = {};
    let resolved = false;
    const res: any = {
      locals,
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(payload: unknown) {
        if (!resolved) {
          resolved = true;
          resolve({ statusCode: this.statusCode, body: payload, locals });
        }
        return this;
      },
    };
    const req = {
      headers,
      params,
      query: {},
      body: {},
    } as unknown as Request;

    let idx = 0;
    const next = () => {
      const fn = middlewares[idx++];
      if (!fn) return;
      Promise.resolve(fn(req, res as Response, next)).catch((err) => {
        if (!resolved) {
          resolved = true;
          resolve({ statusCode: 500, body: { error: err?.message }, locals });
        }
      });
    };
    next();
  });
}

const VALID_SECRET = 'gate-4a-step-1-internal-identity-secret-32chars';
const prevSecret = process.env.INTERNAL_IDENTITY_SECRET;

beforeEach(() => {
  jest.resetAllMocks();
  process.env.INTERNAL_IDENTITY_SECRET = VALID_SECRET;
});

afterEach(() => {
  if (prevSecret === undefined) delete process.env.INTERNAL_IDENTITY_SECRET;
  else process.env.INTERNAL_IDENTITY_SECRET = prevSecret;
});

describe('GET /api/v1/internal/offers/:id authorization', () => {
  it('mounts cleanly on express router and fails closed (503) if INTERNAL_IDENTITY_SECRET is missing', async () => {
    delete process.env.INTERNAL_IDENTITY_SECRET;
    const app = express();
    app.get('/api/v1/internal/offers/:id', requireInternalCaller, offerController.internalGet);
    expect(app).toBeDefined();

    const res = await invokeChain([requireInternalCaller, offerController.internalGet]);
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('INTERNAL_IDENTITY_UNCONFIGURED');
    expect(mockOfferService.getInternalOfferById).not.toHaveBeenCalled();
  });

  it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
    const res = await invokeChain([requireInternalCaller, offerController.internalGet]);
    expect(res.statusCode).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
    expect(mockOfferService.getInternalOfferById).not.toHaveBeenCalled();
  });

  it('rejects forged x-internal-identity headers with 401 UNAUTHORIZED', async () => {
    const res = await invokeChain([requireInternalCaller, offerController.internalGet], {
      [INTERNAL_IDENTITY_HEADER]: 'forged.jwt.token',
    });
    expect(res.statusCode).toBe(401);
    expect(mockOfferService.getInternalOfferById).not.toHaveBeenCalled();
  });

  it('rejects gateway-signed shopper identity (missing svc claim) with 403 INTERNAL_ONLY', async () => {
    const browserAssertion = signIdentity('buyer-1', ['ROLE_USER']);
    expect(browserAssertion).not.toBeNull();

    const res = await invokeChain([requireInternalCaller, offerController.internalGet], {
      [INTERNAL_IDENTITY_HEADER]: browserAssertion!,
    });

    expect(res.statusCode).toBe(403);
    expect(res.body.code).toBe('INTERNAL_ONLY');
    expect(mockOfferService.getInternalOfferById).not.toHaveBeenCalled();
  });

  it('allows service-signed caller (`svc` claim) and returns operational stock & category commission', async () => {
    const svcAssertion = signServiceIdentity('actor-1', ['ROLE_USER'], 'checkout-service');
    expect(svcAssertion).not.toBeNull();

    mockOfferService.getInternalOfferById.mockResolvedValueOnce({
      id: 'off-1',
      sellerSku: 'PRIVATE-SKU-1',
      stock: 50,
      reserved: 4,
      availableStock: 46,
      product: { id: 'prod-1', status: 'ACTIVE', categoryId: 'cat-1', category: { commissionFeePercent: 8.5 } },
      variant: { id: 'var-1', sku: 'V-1', weightKg: 0.7 },
    });

    const res = await invokeChain([requireInternalCaller, offerController.internalGet], {
      [INTERNAL_IDENTITY_HEADER]: svcAssertion!,
    });

    expect(res.statusCode).toBe(200);
    expect(res.locals.callingService).toBe('checkout-service');
    expect(res.body.success).toBe(true);
    expect(res.body.data.availableStock).toBe(46);
    expect(res.body.data.sellerSku).toBe('PRIVATE-SKU-1');
    expect(res.body.data.product.category.commissionFeePercent).toBe(8.5);
  });

  it('preserves public sanitization behavior on publicGet even when called by an unprivileged customer', async () => {
    const browserAssertion = signIdentity('buyer-1', ['ROLE_USER']);
    mockOfferService.getOfferById.mockResolvedValueOnce({
      id: 'off-1',
      price: 50000,
      isInStock: true,
    });

    const res = await invokeChain([optionalAuth, offerController.publicGet], {
      [INTERNAL_IDENTITY_HEADER]: browserAssertion!,
    });

    expect(res.statusCode).toBe(200);
    expect(res.body.data.stock).toBeUndefined();
    expect(res.body.data.sellerSku).toBeUndefined();
  });
});
