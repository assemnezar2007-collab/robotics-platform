import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  createCouponRequestSchema,
  objectIdParamSchema,
  updateCouponRequestSchema,
  type CreateCouponRequestDto,
  type UpdateCouponRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { CouponsService } from './coupon.service.js';

const couponIdParamsSchema = z.object({ id: objectIdParamSchema });

export interface AdminCouponsRouterDeps {
  couponsService: CouponsService;
  authenticate: RequestHandler;
}

export function createAdminCouponsRouter(
  deps: AdminCouponsRouterDeps
): Router {
  const router = Router();
  const { couponsService, authenticate } = deps;

  router.get(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_UPDATE_ANY),
    async (_req, res) => {
      const items = await couponsService.listCoupons();
      sendSuccess(res, items, 200);
    }
  );

  router.get(
    '/analytics',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_UPDATE_ANY),
    async (_req, res) => {
      const analytics = await couponsService.getCouponAnalytics();
      sendSuccess(res, analytics, 200);
    }
  );

  router.post(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_UPDATE_ANY),
    validateRequest({ body: createCouponRequestSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const created = await couponsService.createCoupon(
        req.auth,
        req.body as CreateCouponRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, created, 201);
    }
  );

  router.patch(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_UPDATE_ANY),
    validateRequest({
      params: couponIdParamsSchema,
      body: updateCouponRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const updated = await couponsService.updateCoupon(
        req.auth,
        String(req.params.id ?? ''),
        req.body as UpdateCouponRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  router.delete(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_UPDATE_ANY),
    validateRequest({ params: couponIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await couponsService.deleteCoupon(
        req.auth,
        String(req.params.id ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, result, 200);
    }
  );

  return router;
}
