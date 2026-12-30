import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  adminCodCollectRequestSchema,
  adminRefundOrderRequestSchema,
  adminUpdateFulfillmentRequestSchema,
  checkoutPreviewRequestSchema,
  checkoutSessionRequestSchema,
  idempotencyKeySchema,
  listAdminOrdersQuerySchema,
  objectIdParamSchema,
  type AdminCodCollectRequestDto,
  type AdminRefundOrderRequestDto,
  type AdminUpdateFulfillmentRequestDto,
  type CheckoutPreviewRequestDto,
  type CheckoutSessionRequestDto,
  type ListAdminOrdersQueryDto,
} from '@robotics-platform/shared';
import { UnauthorizedError, ValidationError } from '../../errors/index.js';
import {
  requireAllPermissions,
  requireAnyPermission,
} from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { OrdersService } from './order.service.js';

const orderIdParamsSchema = z.object({ id: objectIdParamSchema });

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

export interface CheckoutRouterDeps {
  ordersService: OrdersService;
  authenticate: RequestHandler;
  checkoutSessionLimiter?: RequestHandler;
}

export function createCheckoutRouter(deps: CheckoutRouterDeps): Router {
  const router = Router();
  const { ordersService, authenticate, checkoutSessionLimiter } = deps;
  const sessionRateLimit: RequestHandler[] = checkoutSessionLimiter
    ? [checkoutSessionLimiter]
    : [];

  router.post(
    '/preview',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_READ_OWN),
    validateRequest({ body: checkoutPreviewRequestSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const preview = await ordersService.previewCheckout(
        req.auth,
        req.body as CheckoutPreviewRequestDto
      );
      sendSuccess(res, preview, 200);
    }
  );

  router.post(
    '/session',
    authenticate,
    ...sessionRateLimit,
    requireAllPermissions(PERMISSIONS.ORDERS_READ_OWN),
    validateRequest({ body: checkoutSessionRequestSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const idempotencyKey = requireIdempotencyKeyHeader(req);
      const result = await ordersService.createCheckoutSession(
        req.auth,
        req.body as CheckoutSessionRequestDto,
        idempotencyKey,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, result, 201);
    }
  );

  return router;
}

export interface OrdersRouterDeps {
  ordersService: OrdersService;
  authenticate: RequestHandler;
  checkoutSessionLimiter?: RequestHandler;
}

export function createOrdersRouter(deps: OrdersRouterDeps): Router {
  const router = Router();
  const { ordersService, authenticate } = deps;

  router.get(
    '/me',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_READ_OWN),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const items = await ordersService.listMyOrders(req.auth);
      sendSuccess(res, items, 200);
    }
  );

  router.get(
    '/:id',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_READ_OWN),
    validateRequest({ params: orderIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const result = await ordersService.getOrderDetail(
        req.auth,
        String(req.params.id ?? '')
      );
      sendSuccess(res, result, 200);
    }
  );

  router.get(
    '/:id/payment-status',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_READ_OWN),
    validateRequest({ params: orderIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const status = await ordersService.getOrderPaymentStatus(
        req.auth,
        String(req.params.id ?? '')
      );
      sendSuccess(res, status, 200);
    }
  );

  router.post(
    '/:id/cancel',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_READ_OWN),
    validateRequest({ params: orderIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const order = await ordersService.cancelOrder(
        req.auth,
        String(req.params.id ?? ''),
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, order, 200);
    }
  );

  router.get(
    '/:id/invoice',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.ORDERS_READ_OWN,
      PERMISSIONS.ORDERS_READ_ANY
    ),
    validateRequest({ params: orderIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const { fileName, pdfBuffer } =
        await ordersService.generateInvoicePdfForOrder(
          req.auth,
          String(req.params.id ?? '')
        );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fileName}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.status(200).send(pdfBuffer);
    }
  );

  return router;
}

export function createAdminOrdersRouter(deps: OrdersRouterDeps): Router {
  const router = Router();
  const { ordersService, authenticate } = deps;

  router.get(
    '/',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_READ_ANY),
    validateRequest({ query: listAdminOrdersQuerySchema }),
    async (req, res) => {
      const query = req.validated?.query as ListAdminOrdersQueryDto;
      const { items, pagination } = await ordersService.listAdminOrders(query);
      sendSuccess(res, items, 200, pagination);
    }
  );

  router.patch(
    '/:id/fulfillment',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_UPDATE_ANY),
    validateRequest({
      params: orderIdParamsSchema,
      body: adminUpdateFulfillmentRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const updated = await ordersService.adminUpdateFulfillment(
        req.auth,
        String(req.params.id ?? ''),
        req.body as AdminUpdateFulfillmentRequestDto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, updated, 200);
    }
  );

  router.post(
    '/:id/cod-collect',
    authenticate,
    requireAllPermissions(PERMISSIONS.PAYMENTS_COD_SETTLE),
    validateRequest({
      params: orderIdParamsSchema,
      body: adminCodCollectRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const idempotencyKey = requireIdempotencyKeyHeader(req);
      const settled = await ordersService.adminSettleCod(
        req.auth,
        String(req.params.id ?? ''),
        req.body as AdminCodCollectRequestDto,
        idempotencyKey,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, settled, 200);
    }
  );

  router.post(
    '/:id/refund',
    authenticate,
    requireAllPermissions(PERMISSIONS.ORDERS_REFUND_ANY),
    validateRequest({
      params: orderIdParamsSchema,
      body: adminRefundOrderRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const idempotencyKey = requireIdempotencyKeyHeader(req);
      const refunded = await ordersService.adminRefundOrder(
        req.auth,
        String(req.params.id ?? ''),
        req.body as AdminRefundOrderRequestDto,
        idempotencyKey,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, refunded, 200);
    }
  );

  return router;
}
