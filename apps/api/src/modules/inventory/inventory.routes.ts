import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  adjustInventoryRequestSchema,
  listInventoryMovementsQuerySchema,
  listInventoryQuerySchema,
  objectIdParamSchema,
} from '@robotics-platform/shared';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import type { InventoryController } from './inventory.controller.js';

const variantIdParamsSchema = z.object({ variantId: objectIdParamSchema });

export interface InventoryRouterDeps {
  controller: InventoryController;
  authenticate: RequestHandler;
}

export function createInventoryRouter(deps: InventoryRouterDeps): Router {
  const router = Router();
  const { controller, authenticate } = deps;

  router.get(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.INVENTORY_READ_ANY),
    validateRequest({ query: listInventoryQuerySchema }),
    controller.list
  );

  router.post(
    '/:variantId/adjust',
    authenticate,
    requireAllPermissions(PERMISSIONS.INVENTORY_ADJUST),
    validateRequest({
      params: variantIdParamsSchema,
      body: adjustInventoryRequestSchema,
    }),
    controller.adjust
  );

  router.get(
    '/:variantId/movements',
    authenticate,
    requireAllPermissions(PERMISSIONS.INVENTORY_READ_ANY),
    validateRequest({
      params: variantIdParamsSchema,
      query: listInventoryMovementsQuerySchema,
    }),
    controller.listMovements
  );

  return router;
}
