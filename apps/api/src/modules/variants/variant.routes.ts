import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  objectIdParamSchema,
  updateVariantRequestSchema,
} from '@robotics-platform/shared';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import type { VariantsController } from './variant.controller.js';

const variantIdParamsSchema = z.object({ variantId: objectIdParamSchema });

export interface VariantsRouterDeps {
  controller: VariantsController;
  authenticate: RequestHandler;
}

export function createVariantsRouter(deps: VariantsRouterDeps): Router {
  const router = Router();
  const { controller, authenticate } = deps;

  router.patch(
    '/:variantId',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({
      params: variantIdParamsSchema,
      body: updateVariantRequestSchema,
    }),
    controller.update
  );

  router.delete(
    '/:variantId',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({ params: variantIdParamsSchema }),
    controller.remove
  );

  return router;
}
