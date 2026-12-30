import { Router, type Request, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  addCartItemRequestSchema,
  applyCouponRequestSchema,
  mergeCartRequestSchema,
  objectIdParamSchema,
  updateCartItemRequestSchema,
  type AddCartItemRequestDto,
  type ApplyCouponRequestDto,
  type MergeCartRequestDto,
  type UpdateCartItemRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { CartActor, CartService } from './cart.service.js';

const itemIdParamsSchema = z.object({ itemId: objectIdParamSchema });

function extractCartActor(req: Request): CartActor {
  if (req.auth?.userId) {
    return { userId: req.auth.userId };
  }
  const headerToken = req.header('x-cart-guest-token');
  const cookieToken =
    typeof req.cookies?.rp_cart_guest === 'string'
      ? req.cookies.rp_cart_guest
      : undefined;
  const guestToken = headerToken?.trim() || cookieToken?.trim();
  return guestToken ? { guestToken } : {};
}

export interface CartRouterDeps {
  cartService: CartService;
  authenticate: RequestHandler;
  optionalAuthenticate?: RequestHandler;
}

export function createCartRouter(deps: CartRouterDeps): Router {
  const router = Router();
  const { cartService, authenticate, optionalAuthenticate } = deps;
  const optAuth: RequestHandler[] = optionalAuthenticate
    ? [optionalAuthenticate]
    : [];

  router.get('/', ...optAuth, async (req, res) => {
    const cart = await cartService.getHydratedCart(extractCartActor(req));
    sendSuccess(res, cart, 200);
  });

  router.post(
    '/items',
    ...optAuth,
    validateRequest({ body: addCartItemRequestSchema }),
    async (req, res) => {
      const cart = await cartService.addItem(
        extractCartActor(req),
        req.body as AddCartItemRequestDto
      );
      sendSuccess(res, cart, 200);
    }
  );

  router.patch(
    '/items/:itemId',
    ...optAuth,
    validateRequest({
      params: itemIdParamsSchema,
      body: updateCartItemRequestSchema,
    }),
    async (req, res) => {
      const cart = await cartService.updateItem(
        extractCartActor(req),
        String(req.params.itemId ?? ''),
        req.body as UpdateCartItemRequestDto
      );
      sendSuccess(res, cart, 200);
    }
  );

  router.delete(
    '/items/:itemId',
    ...optAuth,
    validateRequest({ params: itemIdParamsSchema }),
    async (req, res) => {
      const cart = await cartService.removeItem(
        extractCartActor(req),
        String(req.params.itemId ?? '')
      );
      sendSuccess(res, cart, 200);
    }
  );

  router.post(
    '/merge',
    authenticate,
    validateRequest({ body: mergeCartRequestSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const dto = req.body as MergeCartRequestDto;
      const cart = await cartService.mergeGuestCart(req.auth, dto.guestToken);
      sendSuccess(res, cart, 200);
    }
  );

  router.post(
    '/coupon',
    ...optAuth,
    validateRequest({ body: applyCouponRequestSchema }),
    async (req, res) => {
      const dto = req.body as ApplyCouponRequestDto;
      const cart = await cartService.applyCoupon(
        extractCartActor(req),
        dto.code
      );
      sendSuccess(res, cart, 200);
    }
  );

  router.delete('/coupon', ...optAuth, async (req, res) => {
    const cart = await cartService.removeCoupon(extractCartActor(req));
    sendSuccess(res, cart, 200);
  });

  return router;
}
