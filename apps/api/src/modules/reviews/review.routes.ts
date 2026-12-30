import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  createReviewRequestSchema,
  objectIdParamSchema,
  type CreateReviewRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { ReviewsService } from './review.service.js';

const courseIdParamsSchema = z.object({ courseId: objectIdParamSchema });
const productIdParamsSchema = z.object({ productId: objectIdParamSchema });
const listReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export interface ReviewsRouterDeps {
  reviewsService: ReviewsService;
  authenticate: RequestHandler;
}

export function createCourseReviewsRouter(deps: ReviewsRouterDeps): Router {
  const router = Router();
  const { reviewsService, authenticate } = deps;

  router.get(
    '/:courseId/reviews',
    validateRequest({
      params: courseIdParamsSchema,
      query: listReviewsQuerySchema,
    }),
    async (req, res) => {
      const query = req.validated?.query as { page: number; limit: number };
      const { items, pagination } = await reviewsService.listReviews(
        'course',
        String(req.params.courseId ?? ''),
        query.page,
        query.limit
      );
      sendSuccess(res, items, 200, pagination);
    }
  );

  router.post(
    '/:courseId/reviews',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ENROLLMENTS_READ_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({
      params: courseIdParamsSchema,
      body: createReviewRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const created = await reviewsService.createCourseReview(
        req.auth,
        String(req.params.courseId ?? ''),
        req.body as CreateReviewRequestDto
      );
      sendSuccess(res, created, 201);
    }
  );

  return router;
}

export function createProductReviewsRouter(deps: ReviewsRouterDeps): Router {
  const router = Router();
  const { reviewsService, authenticate } = deps;

  router.get(
    '/:productId/reviews',
    validateRequest({
      params: productIdParamsSchema,
      query: listReviewsQuerySchema,
    }),
    async (req, res) => {
      const query = req.validated?.query as { page: number; limit: number };
      const { items, pagination } = await reviewsService.listReviews(
        'product',
        String(req.params.productId ?? ''),
        query.page,
        query.limit
      );
      sendSuccess(res, items, 200, pagination);
    }
  );

  router.post(
    '/:productId/reviews',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ORDERS_READ_OWN,
      PERMISSIONS.PRODUCTS_MANAGE_ANY
    ),
    validateRequest({
      params: productIdParamsSchema,
      body: createReviewRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const created = await reviewsService.createProductReview(
        req.auth,
        String(req.params.productId ?? ''),
        req.body as CreateReviewRequestDto
      );
      sendSuccess(res, created, 201);
    }
  );

  return router;
}
