import {
  checkoutPreviewDtoSchema,
  checkoutSessionResponseDtoSchema,
  couponAnalyticsDtoSchema,
  couponDtoSchema,
  hydratedCartDtoSchema,
  manualReceiptUploadUrlResponseSchema,
  orderDtoSchema,
  paymentTransactionDtoSchema,
  publicPaymentMethodDtoSchema,
  type AddCartItemRequestDto,
  type AdminCodCollectRequestDto,
  type AdminRefundOrderRequestDto,
  type AdminUpdateFulfillmentRequestDto,
  type AdminVerifyManualPaymentRequestDto,
  type CheckoutPreviewDto,
  type CheckoutPreviewRequestDto,
  type CheckoutSessionRequestDto,
  type CheckoutSessionResponseDto,
  type CouponAnalyticsDto,
  type CouponDto,
  type CreateCouponRequestDto,
  type FulfillmentStatus,
  type HydratedCartDto,
  type ManualPaymentSubmissionRequestDto,
  type ManualReceiptUploadUrlRequestDto,
  type ManualReceiptUploadUrlResponseDto,
  type ManualReviewStatus,
  type OrderDto,
  type PaginationMeta,
  type PaymentMethod,
  type PaymentStatus,
  type PaymentTransactionDto,
  type PublicPaymentMethodDto,
  type UpdateCartItemRequestDto,
  type UpdateCouponRequestDto,
} from '@robotics-platform/shared';
import { z } from 'zod';
import {
  MalformedResponseError,
  resolveApiUrl,
  type ApiClient,
} from '../../../api';
import { isSafeAssetUrl } from '../../../lib/safe-url';

export const GUEST_CART_STORAGE_KEY = 'rp_cart_guest_token';

export const COMMERCE_ENDPOINTS = {
  cart: '/api/v1/cart',
  cartItems: '/api/v1/cart/items',
  cartItemById: (id: string) => `/api/v1/cart/items/${encodeURIComponent(id)}`,
  cartMerge: '/api/v1/cart/merge',
  cartCoupon: '/api/v1/cart/coupon',
  checkoutPreview: '/api/v1/checkout/preview',
  checkoutSession: '/api/v1/checkout/session',
  paymentMethods: '/api/v1/payments/methods',
  myOrders: '/api/v1/orders/me',
  orderById: (id: string) => `/api/v1/orders/${encodeURIComponent(id)}`,
  orderPaymentStatus: (id: string) =>
    `/api/v1/orders/${encodeURIComponent(id)}/payment-status`,
  cancelOrder: (id: string) => `/api/v1/orders/${encodeURIComponent(id)}/cancel`,
  orderInvoice: (id: string) =>
    `/api/v1/orders/${encodeURIComponent(id)}/invoice`,
  manualReceiptUploadUrl: (txId: string) =>
    `/api/v1/payments/${encodeURIComponent(txId)}/manual-receipt-upload-url`,
  manualSubmission: (txId: string) =>
    `/api/v1/payments/${encodeURIComponent(txId)}/manual-submission`,
  manualReceiptDownloadUrl: (txId: string) =>
    `/api/v1/payments/${encodeURIComponent(txId)}/manual-receipt-download-url`,
  adminOrders: '/api/v1/admin/orders',
  adminOrderFulfillment: (id: string) =>
    `/api/v1/admin/orders/${encodeURIComponent(id)}/fulfillment`,
  adminOrderCodCollect: (id: string) =>
    `/api/v1/admin/orders/${encodeURIComponent(id)}/cod-collect`,
  adminOrderRefund: (id: string) =>
    `/api/v1/admin/orders/${encodeURIComponent(id)}/refund`,
  adminCoupons: '/api/v1/admin/coupons',
  adminCouponById: (id: string) =>
    `/api/v1/admin/coupons/${encodeURIComponent(id)}`,
  adminCouponAnalytics: '/api/v1/admin/coupons/analytics',
  adminManualReviews: '/api/v1/admin/payments/manual-reviews',
  adminVerifyManualPayment: (txId: string) =>
    `/api/v1/admin/payments/${encodeURIComponent(txId)}/verify`,
} as const;

export function readGuestCartToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(GUEST_CART_STORAGE_KEY);
    return val && val.trim().length >= 16 ? val.trim() : null;
  } catch {
    return null;
  }
}

export function persistGuestCartToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (token && token.trim().length >= 16) {
      window.localStorage.setItem(GUEST_CART_STORAGE_KEY, token.trim());
    } else {
      window.localStorage.removeItem(GUEST_CART_STORAGE_KEY);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

export function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC 4122 v4 fallback
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function buildQueryString(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function parseContract<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  label: string,
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new MalformedResponseError(
      200,
      `Unexpected response shape for ${label}.`,
      undefined,
      parsed.error,
    );
  }
  return parsed.data;
}

const orderListSchema = z.array(orderDtoSchema);
const txListSchema = z.array(paymentTransactionDtoSchema);
const publicPaymentMethodsSchema = z.array(publicPaymentMethodDtoSchema);

const orderDetailResponseSchema = z
  .object({
    order: orderDtoSchema,
    paymentTransaction: paymentTransactionDtoSchema.nullable(),
  })
  .strict();

const orderPaymentStatusResponseSchema = z
  .object({
    orderId: z.string().min(1),
    orderNumber: z.string().min(1),
    paymentStatus: orderDtoSchema.shape.paymentStatus,
    fulfillmentStatus: orderDtoSchema.shape.fulfillmentStatus,
    paymentMethod: orderDtoSchema.shape.paymentMethod,
    paymentTransaction: paymentTransactionDtoSchema.nullable(),
  })
  .strict();

const signedDownloadResponseSchema = z
  .object({
    downloadUrl: z.string().min(1),
    expiresAt: z.string().datetime(),
  })
  .strict();

const verifyManualPaymentResponseSchema = z
  .object({
    paymentTransaction: paymentTransactionDtoSchema,
    order: orderDtoSchema,
  })
  .strict();

export interface AdminOrdersFilterParams {
  page?: number;
  limit?: number;
  paymentStatus?: PaymentStatus;
  paymentMethod?: PaymentMethod;
  fulfillmentStatus?: FulfillmentStatus;
  q?: string;
}

export interface AdminManualReviewsFilterParams {
  page?: number;
  limit?: number;
  reviewStatus?: ManualReviewStatus;
}

export function createCommerceApi(apiClient: ApiClient) {
  function guestHeaders(isAuthenticated: boolean): Record<string, string> | undefined {
    if (isAuthenticated) return undefined;
    const token = readGuestCartToken();
    return token ? { 'X-Cart-Guest-Token': token } : undefined;
  }

  function syncGuestTokenFromCart(
    cart: HydratedCartDto,
    isAuthenticated: boolean,
  ): HydratedCartDto {
    if (!isAuthenticated && cart.guestToken) {
      persistGuestCartToken(cart.guestToken);
    }
    return cart;
  }

  return {
    async getCart(options: {
      isAuthenticated: boolean;
      signal?: AbortSignal;
    }): Promise<HydratedCartDto> {
      const data = await apiClient.get<unknown>(COMMERCE_ENDPOINTS.cart, {
        auth: options.isAuthenticated,
        headers: guestHeaders(options.isAuthenticated),
        signal: options.signal,
      });
      return syncGuestTokenFromCart(
        parseContract(hydratedCartDtoSchema, data, 'GET /api/v1/cart'),
        options.isAuthenticated,
      );
    },

    async addCartItem(
      dto: AddCartItemRequestDto,
      isAuthenticated: boolean,
    ): Promise<HydratedCartDto> {
      const data = await apiClient.post<unknown, AddCartItemRequestDto>(
        COMMERCE_ENDPOINTS.cartItems,
        dto,
        {
          auth: isAuthenticated,
          headers: guestHeaders(isAuthenticated),
        },
      );
      return syncGuestTokenFromCart(
        parseContract(hydratedCartDtoSchema, data, 'POST /api/v1/cart/items'),
        isAuthenticated,
      );
    },

    async updateCartItem(
      itemId: string,
      dto: UpdateCartItemRequestDto,
      isAuthenticated: boolean,
    ): Promise<HydratedCartDto> {
      const data = await apiClient.patch<unknown, UpdateCartItemRequestDto>(
        COMMERCE_ENDPOINTS.cartItemById(itemId),
        dto,
        {
          auth: isAuthenticated,
          headers: guestHeaders(isAuthenticated),
        },
      );
      return syncGuestTokenFromCart(
        parseContract(
          hydratedCartDtoSchema,
          data,
          'PATCH /api/v1/cart/items/:itemId',
        ),
        isAuthenticated,
      );
    },

    async removeCartItem(
      itemId: string,
      isAuthenticated: boolean,
    ): Promise<HydratedCartDto> {
      const data = await apiClient.delete<unknown>(
        COMMERCE_ENDPOINTS.cartItemById(itemId),
        {
          auth: isAuthenticated,
          headers: guestHeaders(isAuthenticated),
        },
      );
      return syncGuestTokenFromCart(
        parseContract(
          hydratedCartDtoSchema,
          data,
          'DELETE /api/v1/cart/items/:itemId',
        ),
        isAuthenticated,
      );
    },

    async mergeGuestCart(guestToken: string): Promise<HydratedCartDto> {
      const data = await apiClient.post<unknown, { guestToken: string }>(
        COMMERCE_ENDPOINTS.cartMerge,
        { guestToken },
        { auth: true },
      );
      persistGuestCartToken(null);
      return parseContract(
        hydratedCartDtoSchema,
        data,
        'POST /api/v1/cart/merge',
      );
    },

    async applyCoupon(
      code: string,
      isAuthenticated: boolean,
    ): Promise<HydratedCartDto> {
      const data = await apiClient.post<unknown, { code: string }>(
        COMMERCE_ENDPOINTS.cartCoupon,
        { code },
        {
          auth: isAuthenticated,
          headers: guestHeaders(isAuthenticated),
        },
      );
      return syncGuestTokenFromCart(
        parseContract(hydratedCartDtoSchema, data, 'POST /api/v1/cart/coupon'),
        isAuthenticated,
      );
    },

    async removeCoupon(isAuthenticated: boolean): Promise<HydratedCartDto> {
      const data = await apiClient.delete<unknown>(
        COMMERCE_ENDPOINTS.cartCoupon,
        {
          auth: isAuthenticated,
          headers: guestHeaders(isAuthenticated),
        },
      );
      return syncGuestTokenFromCart(
        parseContract(
          hydratedCartDtoSchema,
          data,
          'DELETE /api/v1/cart/coupon',
        ),
        isAuthenticated,
      );
    },

    async listPaymentMethods(options?: {
      isAuthenticated?: boolean;
      signal?: AbortSignal;
    }): Promise<PublicPaymentMethodDto[]> {
      const data = await apiClient.get<unknown>(
        COMMERCE_ENDPOINTS.paymentMethods,
        { auth: options?.isAuthenticated ?? false, signal: options?.signal },
      );
      return parseContract(
        publicPaymentMethodsSchema,
        data,
        'GET /api/v1/payments/methods',
      );
    },

    async previewCheckout(
      dto: CheckoutPreviewRequestDto = {},
    ): Promise<CheckoutPreviewDto> {
      const data = await apiClient.post<unknown, CheckoutPreviewRequestDto>(
        COMMERCE_ENDPOINTS.checkoutPreview,
        dto,
        { auth: true },
      );
      return parseContract(
        checkoutPreviewDtoSchema,
        data,
        'POST /api/v1/checkout/preview',
      );
    },

    async createCheckoutSession(
      dto: CheckoutSessionRequestDto,
      idempotencyKey: string,
    ): Promise<CheckoutSessionResponseDto> {
      const data = await apiClient.post<unknown, CheckoutSessionRequestDto>(
        COMMERCE_ENDPOINTS.checkoutSession,
        dto,
        {
          auth: true,
          headers: { 'Idempotency-Key': idempotencyKey },
        },
      );
      return parseContract(
        checkoutSessionResponseDtoSchema,
        data,
        'POST /api/v1/checkout/session',
      );
    },

    async listMyOrders(options?: {
      signal?: AbortSignal;
    }): Promise<OrderDto[]> {
      const data = await apiClient.get<unknown>(COMMERCE_ENDPOINTS.myOrders, {
        auth: true,
        signal: options?.signal,
      });
      return parseContract(orderListSchema, data, 'GET /api/v1/orders/me');
    },

    async getOrderDetail(
      orderId: string,
      options?: { signal?: AbortSignal },
    ): Promise<{
      order: OrderDto;
      paymentTransaction: PaymentTransactionDto | null;
    }> {
      const data = await apiClient.get<unknown>(
        COMMERCE_ENDPOINTS.orderById(orderId),
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        orderDetailResponseSchema,
        data,
        'GET /api/v1/orders/:id',
      );
    },

    async getOrderPaymentStatus(
      orderId: string,
      options?: { signal?: AbortSignal },
    ) {
      const data = await apiClient.get<unknown>(
        COMMERCE_ENDPOINTS.orderPaymentStatus(orderId),
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        orderPaymentStatusResponseSchema,
        data,
        'GET /api/v1/orders/:id/payment-status',
      );
    },

    async cancelOrder(orderId: string): Promise<OrderDto> {
      const data = await apiClient.post<unknown>(
        COMMERCE_ENDPOINTS.cancelOrder(orderId),
        undefined,
        { auth: true },
      );
      return parseContract(
        orderDtoSchema,
        data,
        'POST /api/v1/orders/:id/cancel',
      );
    },

    async requestManualReceiptUploadUrl(
      txId: string,
      dto: ManualReceiptUploadUrlRequestDto,
    ): Promise<ManualReceiptUploadUrlResponseDto> {
      const data = await apiClient.post<
        unknown,
        ManualReceiptUploadUrlRequestDto
      >(COMMERCE_ENDPOINTS.manualReceiptUploadUrl(txId), dto, { auth: true });
      return parseContract(
        manualReceiptUploadUrlResponseSchema,
        data,
        'POST /api/v1/payments/:id/manual-receipt-upload-url',
      );
    },

    async uploadManualReceiptFile(params: {
      txId: string;
      file: File;
      fetchImpl?: typeof fetch;
    }): Promise<{
      receiptStorageKey: string;
      receiptMimeType: ManualReceiptUploadUrlRequestDto['mimeType'];
      receiptSizeBytes: number;
    }> {
      const mimeType = (params.file.type ||
        'image/jpeg') as ManualReceiptUploadUrlRequestDto['mimeType'];
      const intent = await this.requestManualReceiptUploadUrl(params.txId, {
        fileName: params.file.name || 'receipt.jpg',
        mimeType,
        sizeBytes: Math.max(1, params.file.size),
      });

      if (!isSafeAssetUrl(intent.uploadUrl)) {
        throw new Error('Invalid receipt upload URL');
      }
      const targetUrl = intent.uploadUrl.startsWith('/')
        ? resolveApiUrl(intent.uploadUrl)
        : intent.uploadUrl;
      const runFetch = params.fetchImpl ?? globalThis.fetch;
      const res = await runFetch(targetUrl, {
        method: intent.method,
        headers: intent.headers,
        body: params.file,
      });
      if (!res.ok) {
        throw new Error(`Receipt upload failed with HTTP ${res.status}`);
      }

      return {
        receiptStorageKey: intent.receiptStorageKey,
        receiptMimeType: mimeType,
        receiptSizeBytes: params.file.size,
      };
    },

    async submitManualPayment(
      txId: string,
      dto: ManualPaymentSubmissionRequestDto,
      idempotencyKey: string,
    ): Promise<PaymentTransactionDto> {
      const data = await apiClient.post<
        unknown,
        ManualPaymentSubmissionRequestDto
      >(COMMERCE_ENDPOINTS.manualSubmission(txId), dto, {
        auth: true,
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      return parseContract(
        paymentTransactionDtoSchema,
        data,
        'POST /api/v1/payments/:id/manual-submission',
      );
    },

    async getManualReceiptDownloadUrl(txId: string): Promise<{
      downloadUrl: string;
      expiresAt: string;
    }> {
      const data = await apiClient.get<unknown>(
        COMMERCE_ENDPOINTS.manualReceiptDownloadUrl(txId),
        { auth: true },
      );
      return parseContract(
        signedDownloadResponseSchema,
        data,
        'GET /api/v1/payments/:id/manual-receipt-download-url',
      );
    },

    async listAdminOrders(
      params: AdminOrdersFilterParams = {},
      options?: { signal?: AbortSignal },
    ): Promise<{ items: OrderDto[]; pagination: PaginationMeta | undefined }> {
      const qs = buildQueryString(params as Record<string, unknown>);
      const res = await apiClient.request<unknown>(
        `${COMMERCE_ENDPOINTS.adminOrders}${qs}`,
        { method: 'GET', auth: true, signal: options?.signal },
      );
      return {
        items: parseContract(orderListSchema, res.data, 'GET /api/v1/admin/orders'),
        pagination: res.meta.pagination,
      };
    },

    async adminUpdateFulfillment(
      orderId: string,
      dto: AdminUpdateFulfillmentRequestDto,
    ): Promise<OrderDto> {
      const data = await apiClient.patch<
        unknown,
        AdminUpdateFulfillmentRequestDto
      >(COMMERCE_ENDPOINTS.adminOrderFulfillment(orderId), dto, { auth: true });
      return parseContract(
        orderDtoSchema,
        data,
        'PATCH /api/v1/admin/orders/:id/fulfillment',
      );
    },

    async adminSettleCod(
      orderId: string,
      dto: AdminCodCollectRequestDto,
      idempotencyKey: string,
    ): Promise<{ order: OrderDto; paymentTransaction: PaymentTransactionDto }> {
      const data = await apiClient.post<unknown, AdminCodCollectRequestDto>(
        COMMERCE_ENDPOINTS.adminOrderCodCollect(orderId),
        dto,
        {
          auth: true,
          headers: { 'Idempotency-Key': idempotencyKey },
        },
      );
      return parseContract(
        verifyManualPaymentResponseSchema,
        data,
        'POST /api/v1/admin/orders/:id/cod-collect',
      );
    },

    async listAdminManualReviews(
      params: AdminManualReviewsFilterParams = {},
      options?: { signal?: AbortSignal },
    ): Promise<{
      items: PaymentTransactionDto[];
      pagination: PaginationMeta | undefined;
    }> {
      const qs = buildQueryString(params as Record<string, unknown>);
      const res = await apiClient.request<unknown>(
        `${COMMERCE_ENDPOINTS.adminManualReviews}${qs}`,
        { method: 'GET', auth: true, signal: options?.signal },
      );
      return {
        items: parseContract(
          txListSchema,
          res.data,
          'GET /api/v1/admin/payments/manual-reviews',
        ),
        pagination: res.meta.pagination,
      };
    },

    async adminVerifyManualPayment(
      txId: string,
      dto: AdminVerifyManualPaymentRequestDto,
      idempotencyKey: string,
    ): Promise<{ paymentTransaction: PaymentTransactionDto; order: OrderDto }> {
      const data = await apiClient.post<
        unknown,
        AdminVerifyManualPaymentRequestDto
      >(COMMERCE_ENDPOINTS.adminVerifyManualPayment(txId), dto, {
        auth: true,
        headers: { 'Idempotency-Key': idempotencyKey },
      });
      return parseContract(
        verifyManualPaymentResponseSchema,
        data,
        'POST /api/v1/admin/payments/:id/verify',
      );
    },

    async adminRefundOrder(
      orderId: string,
      dto: AdminRefundOrderRequestDto,
      idempotencyKey: string,
    ): Promise<{
      order: OrderDto;
      refundTransaction: PaymentTransactionDto;
      revokedCourseIds: string[];
      revokedCertificatesCount: number;
    }> {
      const data = await apiClient.post<unknown, AdminRefundOrderRequestDto>(
        COMMERCE_ENDPOINTS.adminOrderRefund(orderId),
        dto,
        {
          auth: true,
          headers: { 'Idempotency-Key': idempotencyKey },
        },
      );
      const refundSchema = z
        .object({
          order: orderDtoSchema,
          refundTransaction: paymentTransactionDtoSchema,
          revokedCourseIds: z.array(z.string()),
          revokedCertificatesCount: z.number().int().min(0),
        })
        .strict();
      return parseContract(
        refundSchema,
        data,
        'POST /api/v1/admin/orders/:id/refund',
      );
    },

    async listAdminCoupons(options?: {
      signal?: AbortSignal;
    }): Promise<CouponDto[]> {
      const data = await apiClient.get<unknown>(
        COMMERCE_ENDPOINTS.adminCoupons,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        z.array(couponDtoSchema),
        data,
        'GET /api/v1/admin/coupons',
      );
    },

    async getAdminCouponAnalytics(options?: {
      signal?: AbortSignal;
    }): Promise<CouponAnalyticsDto[]> {
      const data = await apiClient.get<unknown>(
        COMMERCE_ENDPOINTS.adminCouponAnalytics,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        z.array(couponAnalyticsDtoSchema),
        data,
        'GET /api/v1/admin/coupons/analytics',
      );
    },

    async createAdminCoupon(dto: CreateCouponRequestDto): Promise<CouponDto> {
      const data = await apiClient.post<unknown, CreateCouponRequestDto>(
        COMMERCE_ENDPOINTS.adminCoupons,
        dto,
        { auth: true },
      );
      return parseContract(couponDtoSchema, data, 'POST /api/v1/admin/coupons');
    },

    async updateAdminCoupon(
      couponId: string,
      dto: UpdateCouponRequestDto,
    ): Promise<CouponDto> {
      const data = await apiClient.patch<unknown, UpdateCouponRequestDto>(
        COMMERCE_ENDPOINTS.adminCouponById(couponId),
        dto,
        { auth: true },
      );
      return parseContract(
        couponDtoSchema,
        data,
        'PATCH /api/v1/admin/coupons/:id',
      );
    },

    async deleteAdminCoupon(couponId: string): Promise<{ message: string }> {
      return apiClient.delete<{ message: string }>(
        COMMERCE_ENDPOINTS.adminCouponById(couponId),
        { auth: true },
      );
    },
  };
}

/**
 * Authenticated binary PDF invoice download helper.
 * Retries once via `refreshSession` if the in-memory access token has expired.
 */
export async function downloadOrderInvoicePdf(params: {
  orderId: string;
  orderNumber: string;
  getAccessToken: () => string | null;
  refreshSession?: () => Promise<unknown>;
}): Promise<void> {
  const url = resolveApiUrl(COMMERCE_ENDPOINTS.orderInvoice(params.orderId));
  if (!isSafeAssetUrl(url)) {
    throw new Error('Unsafe invoice download URL');
  }

  const doFetch = async (token: string | null) =>
    fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

  let res = await doFetch(params.getAccessToken());
  if (res.status === 401 && params.refreshSession) {
    await params.refreshSession();
    res = await doFetch(params.getAccessToken());
  }
  if (!res.ok) {
    throw new Error(`Invoice download failed (${res.status})`);
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    const safeNum =
      params.orderNumber.replace(/[^A-Za-z0-9-_]/g, '') || 'order';
    link.download = `invoice-${safeNum}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
