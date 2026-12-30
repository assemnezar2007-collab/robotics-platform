import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  categoryTypeSchema,
  createCategoryRequestSchema,
  listCategoriesQuerySchema,
  objectIdParamSchema,
  slugSchema,
  updateCategoryRequestSchema,
} from '@robotics-platform/shared';
import { requireAllPermissions } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import type { CategoriesController } from './category.controller.js';

const idParamsSchema = z.object({ id: objectIdParamSchema });
const slugParamsSchema = z.object({ slug: slugSchema });
const getBySlugQuerySchema = z.object({ type: categoryTypeSchema.optional() });

export interface CategoriesRouterDeps {
  controller: CategoriesController;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
}

export function createCategoriesRouter(deps: CategoriesRouterDeps): Router {
  const router = Router();
  const { controller, authenticate, optionalAuthenticate } = deps;

  const listMiddleware: RequestHandler[] = optionalAuthenticate
    ? [optionalAuthenticate]
    : [];

  router.get(
    '/',
    ...listMiddleware,
    validateRequest({ query: listCategoriesQuerySchema }),
    controller.list
  );

  router.get(
    '/:slug',
    validateRequest({ params: slugParamsSchema, query: getBySlugQuerySchema }),
    controller.getBySlug
  );

  router.post(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({ body: createCategoryRequestSchema }),
    controller.create
  );

  router.patch(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({
      params: idParamsSchema,
      body: updateCategoryRequestSchema,
    }),
    controller.update
  );

  router.delete(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.PRODUCTS_MANAGE_ANY),
    validateRequest({ params: idParamsSchema }),
    controller.remove
  );

  return router;
}
