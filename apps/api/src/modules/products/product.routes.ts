import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  createProductRequestSchema,
  createVariantRequestSchema,
  listProductsQuerySchema,
  objectIdParamSchema,
  slugSchema,
  updateProductRequestSchema,
} from '@robotics-platform/shared';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import type { VariantsController } from '../variants/variant.controller.js';
import type { ProductsController } from './product.controller.js';

const productIdParamsSchema = z.object({ id: objectIdParamSchema });
const nestedProductIdParamsSchema = z.object({ productId: objectIdParamSchema });
const slugParamsSchema = z.object({ slug: slugSchema });

export interface ProductsRouterDeps {
  controller: ProductsController;
  variantsController: VariantsController;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
}

export function createProductsRouter(deps: ProductsRouterDeps): Router {
  const router = Router();
  const {
    controller,
    variantsController,
    authenticate,
    optionalAuthenticate,
  } = deps;

  const listMiddleware: RequestHandler[] = optionalAuthenticate
    ? [optionalAuthenticate]
    : [];

  router.get(
    '/',
    ...listMiddleware,
    validateRequest({ query: listProductsQuerySchema }),
    controller.list
  );

  // Admin inspection by ObjectId (exposes costPrice & exact inventory counts)
  router.get(
    '/admin/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({ params: productIdParamsSchema }),
    controller.adminGetById
  );

  router.get(
    '/:slug',
    validateRequest({ params: slugParamsSchema }),
    controller.getBySlug
  );

  router.post(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({ body: createProductRequestSchema }),
    controller.create
  );

  router.patch(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({
      params: productIdParamsSchema,
      body: updateProductRequestSchema,
    }),
    controller.update
  );

  router.delete(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({ params: productIdParamsSchema }),
    controller.remove
  );

  // Nested SKU variant creation: POST /api/v1/products/:productId/variants
  router.post(
    '/:productId/variants',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({
      params: nestedProductIdParamsSchema,
      body: createVariantRequestSchema,
    }),
    variantsController.create
  );

  return router;
}
