import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AuthSessionResponseDto,
  type CouponAnalyticsDto,
  type CouponDto,
  type OrderDto,
  type PaymentTransactionDto,
} from '@robotics-platform/shared';
import { App } from '../App';
import { ROUTES } from '../app/router/routes.constants';
import { createAuthSessionController, type LockManagerLike } from '../auth';
import { setAppLanguage } from '../i18n';

const mockLockManager: LockManagerLike = {
  async request<T>(
    _name: string,
    _options: { mode: 'exclusive' | 'shared' },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> {
    return callback({});
  },
};

function okResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { requestId: 'req-p6-test', timestamp: new Date().toISOString() },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

const ADMIN_SESSION: AuthSessionResponseDto = {
  user: {
    id: '507f1f77bcf86cd799439001',
    email: 'admin@robotics.example',
    firstName: 'Admin',
    lastName: 'Ops',
    roles: ['admin'],
    preferredLanguage: 'en',
    status: 'active',
    isEmailVerified: true,
    lastLoginAt: '2026-12-29T08:00:00.000Z',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-29T08:00:00.000Z',
  },
  permissions: [...ROLE_PERMISSIONS.admin],
  token: {
    accessToken: 'jwt-admin-p6',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const PAID_MIXED_ORDER: OrderDto = {
  id: '507f1f77bcf86cd799439500',
  orderNumber: 'ORD-2026-P6REF1',
  userId: '507f1f77bcf86cd799439011',
  hasPhysicalItems: true,
  hasDigitalItems: true,
  items: [
    {
      itemType: 'course',
      productId: null,
      variantId: null,
      courseId: '507f1f77bcf86cd799439030',
      bundleCourseIds: [],
      title: 'STM32 Bare-Metal Mastery',
      titleAr: null,
      sku: null,
      imageUrl: null,
      quantity: 1,
      unitPrice: 100_000,
      discountAllocated: 0,
      lineTotal: 100_000,
      fulfillmentStatus: 'fulfilled_digital',
    },
  ],
  pricing: {
    currency: 'EGP',
    subtotal: 100_000,
    discountTotal: 0,
    shippingTotal: 0,
    taxTotal: 0,
    grandTotal: 100_000,
  },
  couponSnapshot: null,
  shippingAddress: null,
  shippingMethod: null,
  paymentProvider: 'instapay',
  paymentMethod: 'instapay_manual',
  paymentStatus: 'paid',
  fulfillmentStatus: 'processing',
  refundedTotal: 0,
  reservationExpiresAt: null,
  statusHistory: [],
  createdAt: '2026-12-29T08:00:00.000Z',
  updatedAt: '2026-12-29T08:00:00.000Z',
};

describe('Phase 6 Frontend: Admin Refunds, PDF Invoice Download & Coupons Manager', () => {
  beforeEach(async () => {
    await setAppLanguage('en', { persist: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('preserves Refund Idempotency-Key across failed retries, enforces revocation toggles, and retries 401 on PDF invoice download', async () => {
    const user = userEvent.setup();
    let currentOrder: OrderDto = { ...PAID_MIXED_ORDER };
    const refundCalls: Array<{
      idempotencyKey: string | null;
      body: Record<string, unknown>;
    }> = [];
    let invoiceAttempts = 0;

    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-invoice');
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => undefined);

    const fetchImpl = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.includes('/auth/refresh')) {
          return okResponse(ADMIN_SESSION);
        }
        if (url.includes('/admin/orders') && method === 'GET') {
          return okResponse([currentOrder]);
        }
        if (
          url.includes(`/admin/orders/${PAID_MIXED_ORDER.id}/refund`) &&
          method === 'POST'
        ) {
          const headers = new Headers(init?.headers);
          const body = JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >;
          refundCalls.push({
            idempotencyKey: headers.get('idempotency-key'),
            body,
          });
          // First attempt fails with transient 500 -> retry must reuse the EXACT same Idempotency-Key
          if (refundCalls.length === 1) {
            return new Response(
              JSON.stringify({
                success: false,
                error: { code: 'INTERNAL_SERVER_ERROR', message: 'Retry me' },
              }),
              { status: 500, headers: { 'Content-Type': 'application/json' } },
            );
          }
          currentOrder = {
            ...currentOrder,
            paymentStatus: 'refunded',
            refundedTotal: 100_000,
          };
          const refundTx: PaymentTransactionDto = {
            id: '507f1f77bcf86cd799439599',
            orderId: currentOrder.id,
            userId: currentOrder.userId,
            provider: 'instapay',
            paymentMethod: 'instapay_manual',
            type: 'refund',
            providerIntentId: null,
            providerTransactionId: null,
            referenceCode: null,
            referenceExpiresAt: null,
            amount: 100_000,
            refundedAmount: 100_000,
            currency: 'EGP',
            status: 'refunded',
            verificationSource: 'admin_manual',
            paymentMethodSummary: 'Refund',
            manualReview: null,
            codSettlement: null,
            failureCode: null,
            failureMessage: null,
            paidAt: new Date().toISOString(),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          return okResponse({
            order: currentOrder,
            refundTransaction: refundTx,
            revokedCourseIds: ['507f1f77bcf86cd799439030'],
            revokedCertificatesCount: 1,
          });
        }
        if (url.includes(`/orders/${PAID_MIXED_ORDER.id}/invoice`)) {
          invoiceAttempts += 1;
          // Simulate expired access token on first try -> helper refreshes session and retries
          if (invoiceAttempts === 1) {
            return new Response(null, { status: 401 });
          }
          const headers = new Headers(init?.headers);
          expect(headers.get('authorization')).toBe('Bearer jwt-admin-p6');
          return new Response('%PDF-1.4\n%%EOF\n', {
            status: 200,
            headers: { 'Content-Type': 'application/pdf' },
          });
        }
        return okResponse({});
      },
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchImpl as unknown as typeof fetch,
    );

    const controller = createAuthSessionController({
      lockManager: mockLockManager,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    render(
      <App
        router="memory"
        authController={controller}
        initialEntries={[ROUTES.ADMIN_ORDERS]}
      />,
    );

    expect(await screen.findByText('ORD-2026-P6REF1')).toBeInTheDocument();

    // Download PDF invoice exercises 401 -> refreshSession -> 200 retry
    await user.click(
      screen.getByRole('button', { name: /Download PDF Invoice/i }),
    );
    await waitFor(() => {
      expect(invoiceAttempts).toBe(2);
      expect(createObjectUrlSpy).toHaveBeenCalled();
      expect(revokeObjectUrlSpy).toHaveBeenCalled();
    });

    // Open Refund Modal, submit once (500), retry -> exact same Idempotency-Key
    await user.click(screen.getByRole('button', { name: /^Refund$/i }));
    await user.type(
      screen.getByPlaceholderText(/Describe customer return/i),
      'Customer returned kit within 14-day guarantee window.',
    );
    await user.click(screen.getByRole('button', { name: /Confirm Refund/i }));
    await waitFor(() => expect(refundCalls).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: /Confirm Refund/i }));
    await waitFor(() => {
      expect(refundCalls).toHaveLength(2);
      expect(refundCalls[0]?.idempotencyKey).toBeTruthy();
      expect(refundCalls[1]?.idempotencyKey).toBe(
        refundCalls[0]?.idempotencyKey,
      );
      expect(refundCalls[1]?.body.revokeEnrollments).toBe(true);
      expect(refundCalls[1]?.body.revokeCertificates).toBe(true);
      expect(refundCalls[1]?.body.restockPhysicalItems).toBe(true);
    });
  });

  it('hides Refund CTA when Admin lacks ORDERS_REFUND_ANY and allows customer invoice download on OrderDetailPage', async () => {
    const user = userEvent.setup();
    const readOnlyAdmin: AuthSessionResponseDto = {
      ...ADMIN_SESSION,
      permissions: [PERMISSIONS.ORDERS_READ_ANY, PERMISSIONS.ORDERS_READ_OWN],
    };

    let customerInvoiceDownloaded = false;
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:customer-inv');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/refresh')) return okResponse(readOnlyAdmin);
      if (url.includes('/admin/orders')) return okResponse([PAID_MIXED_ORDER]);
      if (url.endsWith(`/orders/${PAID_MIXED_ORDER.id}`)) {
        return okResponse({
          order: { ...PAID_MIXED_ORDER, refundedTotal: 20_000, paymentStatus: 'partially_refunded' },
          paymentTransaction: null,
        });
      }
      if (url.includes(`/orders/${PAID_MIXED_ORDER.id}/invoice`)) {
        customerInvoiceDownloaded = true;
        return new Response('%PDF-1.4\n%%EOF\n', {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' },
        });
      }
      return okResponse({});
    });

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      fetchImpl as unknown as typeof fetch,
    );

    const controller = createAuthSessionController({
      lockManager: mockLockManager,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const { unmount } = render(
      <App
        router="memory"
        authController={controller}
        initialEntries={[ROUTES.ADMIN_ORDERS]}
      />,
    );

    expect(await screen.findByText('ORD-2026-P6REF1')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Refund$/i }),
    ).not.toBeInTheDocument();
    unmount();

    // Customer OrderDetailPage invoice download & refunded total display
    render(
      <App
        router="memory"
        authController={controller}
        initialEntries={[`/orders/${PAID_MIXED_ORDER.id}`]}
      />,
    );
    expect(await screen.findByText(/ORD-2026-P6REF1/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /Download PDF Invoice/i }),
    );
    await waitFor(() => expect(customerInvoiceDownloaded).toBe(true));
  });

  it('creates, edits, displays analytics for, and deletes coupons on AdminCouponsPage', async () => {
    const user = userEvent.setup();
    let coupons: CouponDto[] = [
      {
        id: '507f1f77bcf86cd799439601',
        code: 'ROBOT15',
        description: 'Robotics launch promo',
        discountType: 'percentage',
        discountValue: 15,
        maxDiscountAmount: 50_000,
        minOrderAmount: 20_000,
        scope: 'all',
        applicableIds: [],
        startsAt: null,
        expiresAt: null,
        maxTotalUses: 100,
        usedCount: 4,
        maxUsesPerUser: 1,
        firstOrderOnly: false,
        isActive: true,
        createdAt: '2026-12-20T08:00:00.000Z',
        updatedAt: '2026-12-29T08:00:00.000Z',
      },
    ];
    const analytics: CouponAnalyticsDto[] = [
      {
        couponId: '507f1f77bcf86cd799439601',
        code: 'ROBOT15',
        discountType: 'percentage',
        isActive: true,
        usedCount: 4,
        maxTotalUses: 100,
        totalDiscountGranted: 85_000,
        uniqueUsers: 4,
      },
    ];

    const fetchImpl = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.includes('/auth/refresh')) {
          return okResponse(ADMIN_SESSION);
        }
        if (url.includes('/admin/coupons/analytics')) {
          return okResponse(analytics);
        }
        if (url.endsWith('/admin/coupons') && method === 'GET') {
          return okResponse(coupons);
        }
        if (url.endsWith('/admin/coupons') && method === 'POST') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            code: string;
            discountType: CouponDto['discountType'];
            discountValue: number;
          };
          const created: CouponDto = {
            ...coupons[0]!,
            id: '507f1f77bcf86cd799439602',
            code: body.code,
            discountType: body.discountType,
            discountValue: body.discountValue,
            usedCount: 0,
          };
          coupons = [created, ...coupons];
          return okResponse(created, 201);
        }
        if (url.includes('/admin/coupons/') && method === 'PATCH') {
          const id = url.split('/').pop()!;
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            description?: string | null;
          };
          coupons = coupons.map((c) =>
            c.id === id
              ? { ...c, description: body.description ?? c.description }
              : c,
          );
          return okResponse(coupons.find((c) => c.id === id)!);
        }
        if (url.includes('/admin/coupons/') && method === 'DELETE') {
          const id = url.split('/').pop()!;
          coupons = coupons.filter((c) => c.id !== id);
          return okResponse({ message: 'Coupon deleted' });
        }
        return okResponse({});
      },
    );

    const controller = createAuthSessionController({
      lockManager: mockLockManager,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    render(
      <App
        router="memory"
        authController={controller}
        initialEntries={[ROUTES.ADMIN_COUPONS]}
      />,
    );

    expect(await screen.findByText('ROBOT15')).toBeInTheDocument();
    expect(screen.getByText(/850/)).toBeInTheDocument();

    // Create
    await user.click(screen.getByRole('button', { name: /Create Coupon/i }));
    await user.type(screen.getByLabelText(/Coupon Code/i), 'LAB20');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(await screen.findByText('LAB20')).toBeInTheDocument();

    // Edit
    const editButtons = screen.getAllByRole('button', { name: /Edit Coupon/i });
    await user.click(editButtons[0]!);
    const descInput = screen.getByLabelText(/Description/i);
    await user.clear(descInput);
    await user.type(descInput, 'Updated robotics discount');
    await user.click(screen.getByRole('button', { name: /^Save$/i }));
    expect(
      await screen.findByText('Updated robotics discount'),
    ).toBeInTheDocument();

    // Delete via ConfirmDialog
    await user.click(
      screen.getByRole('button', { name: /Delete Coupon LAB20/i }),
    );
    await user.click(
      screen.getByRole('button', { name: /^Delete Coupon$/i }),
    );
    await waitFor(() => {
      expect(screen.queryByText('LAB20')).not.toBeInTheDocument();
    });
  });
});
