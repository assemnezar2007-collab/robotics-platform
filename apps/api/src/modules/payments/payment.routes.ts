import express, { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  adminVerifyManualPaymentRequestSchema,
  idempotencyKeySchema,
  listManualReviewsQuerySchema,
  manualPaymentSubmissionRequestSchema,
  manualReceiptUploadUrlRequestSchema,
  objectIdParamSchema,
  paymentProviderSchema,
  type AdminVerifyManualPaymentRequestDto,
  type ListManualReviewsQueryDto,
  type ManualPaymentSubmissionRequestDto,
  type ManualReceiptUploadUrlRequestDto,
  type PaymentProvider,
} from '@robotics-platform/shared';
import { UnauthorizedError, ValidationError } from '../../errors/index.js';
import {
  requireAllPermissions,
  requireAnyPermission,
} from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { CartService } from '../cart/cart.service.js';
import type { PaymentsService } from './payment.service.js';

const txIdParamsSchema = z.object({ id: objectIdParamSchema });
const providerParamsSchema = z.object({ provider: paymentProviderSchema });
const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

function requireIdempotencyKeyHeader(req: Request): string {
  const raw = req.header('idempotency-key');
  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) {
    throw new ValidationError(
      [
        {
          field: 'Idempotency-Key',
          issue: 'Valid UUID Idempotency-Key header is required',
        },
      ],
      'Valid UUID Idempotency-Key header is required'
    );
  }
  return parsed.data;
}

export interface PaymentsRouterDeps {
  paymentsService: PaymentsService;
  cartService: CartService;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
}

export function createPaymentsRouter(deps: PaymentsRouterDeps): Router {
  const router = Router();
  const { paymentsService, cartService, authenticate, optionalAuthenticate } =
    deps;
  const optAuth: RequestHandler[] = optionalAuthenticate
    ? [optionalAuthenticate]
    : [];

  router.get('/methods', ...optAuth, async (req, res) => {
    if (req.auth?.userId) {
      const cart = await cartService.getHydratedCart({
        userId: req.auth.userId,
      });
      const methods = paymentsService.listPublicMethods({
        hasPhysicalItems: cart.hasPhysicalItems,
        hasDigitalItems: cart.hasDigitalItems,
        grandTotal: cart.estimatedGrandTotal,
      });
      sendSuccess(res, methods, 200);
      return;
    }

    const methods = paymentsService.listPublicMethods({});
    sendSuccess(res, methods, 200);
  });

  router.post(
    '/:id/manual-receipt-upload-url',
    authenticate,
    requireAllPermissions(PERMISSIONS.PAYMENTS_MANUAL_SUBMIT_OWN),
    validateRequest({
      params: txIdParamsSchema,
      body: manualReceiptUploadUrlRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await paymentsService.requestManualReceiptUploadUrl(
        req.auth,
        String(req.params.id ?? ''),
        req.body as ManualReceiptUploadUrlRequestDto
      );
      sendSuccess(res, result, 201);
    }
  );

  router.post(
    '/:id/manual-submission',
    authenticate,
    requireAllPermissions(PERMISSIONS.PAYMENTS_MANUAL_SUBMIT_OWN),
    validateRequest({
      params: txIdParamsSchema,
      body: manualPaymentSubmissionRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const idempotencyKey = requireIdempotencyKeyHeader(req);
      const updated = await paymentsService.submitManualPaymentEvidence(
        req.auth,
        String(req.params.id ?? ''),
        req.body as ManualPaymentSubmissionRequestDto,
        idempotencyKey,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  router.get(
    '/:id/manual-receipt-download-url',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.PAYMENTS_RECEIPT_READ_OWN,
      PERMISSIONS.PAYMENTS_RECEIPT_READ_ANY
    ),
    validateRequest({ params: txIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await paymentsService.requestManualReceiptDownloadUrl(
        req.auth,
        String(req.params.id ?? '')
      );
      sendSuccess(res, result, 200);
    }
  );

  return router;
}

export function createAdminPaymentsRouter(deps: {
  paymentsService: PaymentsService;
  authenticate: RequestHandler;
}): Router {
  const router = Router();
  const { paymentsService, authenticate } = deps;

  router.get(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.PAYMENTS_READ_ANY),
    validateRequest({ query: paginationQuerySchema }),
    async (req, res) => {
      const query = req.validated?.query as { page: number; limit: number };
      const { items, pagination } =
        await paymentsService.listAdminPayments(query);
      sendSuccess(res, items, 200, pagination);
    }
  );

  router.get(
    '/manual-reviews',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.PAYMENTS_MANUAL_VERIFY,
      PERMISSIONS.PAYMENTS_READ_ANY
    ),
    validateRequest({ query: listManualReviewsQuerySchema }),
    async (req, res) => {
      const query = req.validated?.query as ListManualReviewsQueryDto;
      const { items, pagination } =
        await paymentsService.listManualReviews(query);
      sendSuccess(res, items, 200, pagination);
    }
  );

  router.post(
    '/:id/verify',
    authenticate,
    requireAllPermissions(PERMISSIONS.PAYMENTS_MANUAL_VERIFY),
    validateRequest({
      params: txIdParamsSchema,
      body: adminVerifyManualPaymentRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const idempotencyKey = requireIdempotencyKeyHeader(req);
      const result = await paymentsService.adminVerifyManualPayment(
        req.auth,
        String(req.params.id ?? ''),
        req.body as AdminVerifyManualPaymentRequestDto,
        idempotencyKey,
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

export function createPaymentWebhookRouter(
  paymentsService: PaymentsService
): Router {
  const router = Router();

  router.post(
    '/:provider',
    express.raw({ type: '*/*', limit: '1mb' }),
    validateRequest({ params: providerParamsSchema }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body)) {
        throw new ValidationError(
          [{ field: 'body', issue: 'Raw webhook request body is required' }],
          'Raw webhook request body is required'
        );
      }
      const provider = String(req.params.provider ?? '') as PaymentProvider;
      const result = await paymentsService.handleProviderWebhook(provider, {
        rawBody: req.body,
        headers: req.headers,
      });
      sendSuccess(res, result, 200);
    }
  );

  return router;
}
