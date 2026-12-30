import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AssignableRole,
  type AuthSessionResponseDto,
  type CheckoutPreviewDto,
  type HydratedCartDto,
  type OrderDto,
  type PaymentTransactionDto,
  type Permission,
} from '@robotics-platform/shared';
import { App } from '../App';
import { ROUTES } from '../app/router/routes.constants';
import { createAuthSessionController, type LockManagerLike } from '../auth';
import {
  GUEST_CART_STORAGE_KEY,
  persistGuestCartToken,
} from '../features/commerce/api/commerce.api';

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
      meta: { requestId: 'req-commerce-test' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function createSession(
  roles: AssignableRole[],
  permissions?: Permission[],
): AuthSessionResponseDto {
  const effectivePermissions =
    permissions ??
    Array.from(new Set(roles.flatMap((role) => [...ROLE_PERMISSIONS[role]])));
  return {
    user: {
      id: '507f1f77bcf86cd799439011',
      email: 'buyer@robotics.example',
      firstName: 'Hossam',
      lastName: 'Tarek',
      roles,
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      lastLoginAt: '2026-12-28T10:00:00.000Z',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
    permissions: effectivePermissions,
    token: {
      accessToken: 'jwt-commerce-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  };
}

const DIGITAL_CART: HydratedCartDto = {
  id: '507f1f77bcf86cd799439100',
  guestToken: null,
  items: [
    {
      id: '507f1f77bcf86cd799439101',
      itemType: 'course',
      productId: null,
      variantId: null,
      courseId: '507f1f77bcf86cd799439030',
      slug: 'stm32-bare-metal',
      title: 'STM32 Bare-Metal Mastery',
      titleAr: null,
      sku: null,
      imageUrl: null,
      quantity: 1,
      unitPrice: 120_000,
      lineTotal: 120_000,
      isPhysical: false,
      isDigital: true,
      stockWarning: null,
      availableQuantity: null,
    },
  ],
  couponCode: null,
  hasPhysicalItems: false,
  hasDigitalItems: true,
  currency: 'EGP',
  subtotal: 120_000,
  discountTotal: 0,
  estimatedShippingTotal: 0,
  estimatedTaxTotal: 0,
  estimatedGrandTotal: 120_000,
  couponWarning: null,
};

const DIGITAL_PREVIEW: CheckoutPreviewDto = {
  currency: 'EGP',
  hasPhysicalItems: false,
  hasDigitalItems: true,
  items: DIGITAL_CART.items,
  subtotal: 120_000,
  discountTotal: 0,
  shippingTotal: 0,
  taxTotal: 0,
  grandTotal: 120_000,
  couponCode: null,
  eligiblePaymentMethods: [
    {
      method: 'instapay_manual',
      provider: 'instapay',
      displayLabel: 'InstaPay (Manual Bank Verification)',
      displayLabelAr: 'إنستاباي (تحويل بنكي بمراجعة يدوية)',
      description: 'Transfer via InstaPay and submit your reference.',
      descriptionAr: 'حوّل عبر إنستاباي وأرسل الرقم المرجعي.',
      requiresManualReview: true,
      physicalOnly: false,
      reservationTtlMinutes: 1440,
      instructions: 'Transfer EGP 1,200.00 via InstaPay.',
      instructionsAr: 'حوّل 1,200.00 ج.م عبر إنستاباي.',
    },
  ],
};

const PENDING_MANUAL_ORDER: OrderDto = {
  id: '507f1f77bcf86cd799439200',
  orderNumber: 'ORD-2026-AB12CD',
  userId: '507f1f77bcf86cd799439011',
  hasPhysicalItems: false,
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
      unitPrice: 120_000,
      discountAllocated: 0,
      lineTotal: 120_000,
      fulfillmentStatus: 'unfulfilled',
    },
  ],
  pricing: {
    currency: 'EGP',
    subtotal: 120_000,
    discountTotal: 0,
    shippingTotal: 0,
    taxTotal: 0,
    grandTotal: 120_000,
  },
  couponSnapshot: null,
  shippingAddress: null,
  shippingMethod: null,
  paymentProvider: 'instapay',
  paymentMethod: 'instapay_manual',
  paymentStatus: 'pending',
  fulfillmentStatus: 'unfulfilled',
  refundedTotal: 0,
  reservationExpiresAt: '2026-12-29T10:00:00.000Z',
  statusHistory: [],
  createdAt: '2026-12-28T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

const PENDING_MANUAL_TX: PaymentTransactionDto = {
  id: '507f1f77bcf86cd799439210',
  orderId: PENDING_MANUAL_ORDER.id,
  userId: '507f1f77bcf86cd799439011',
  provider: 'instapay',
  paymentMethod: 'instapay_manual',
  type: 'charge',
  providerIntentId: 'ipm_ORD-2026-AB12CD',
  providerTransactionId: null,
  referenceCode: null,
  referenceExpiresAt: '2026-12-29T10:00:00.000Z',
  amount: 120_000,
  refundedAmount: 0,
  currency: 'EGP',
  status: 'pending',
  verificationSource: null,
  paymentMethodSummary: 'InstaPay Manual Transfer',
  manualReview: {
    required: true,
    reviewStatus: 'awaiting_submission',
    transactionReference: null,
    senderIdentifier: null,
    hasReceipt: false,
    receiptMimeType: null,
    receiptSizeBytes: null,
    submittedAt: null,
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    rejectionReason: null,
  },
  codSettlement: null,
  failureCode: null,
  failureMessage: null,
  paidAt: null,
  createdAt: '2026-12-28T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 4 Unified Cart, Checkout, Manual InstaPay & Admin Payment Operations', () => {
  it('auto-skips shipping for digital-only cart, hides COD, submits checkout with Idempotency-Key, and submits manual InstaPay reference + private receipt', async () => {
    const user = userEvent.setup();
    const session = createSession(['student', 'customer']);
    let checkoutIdempotencyKey: string | null = null;
    let submittedRef: string | null = null;
    let txState: PaymentTransactionDto = PENDING_MANUAL_TX;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      okResponse({ status: 'uploaded' }, 200),
    );

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        const headers = new Headers(init?.headers);

        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(session);
        }
        if (url.endsWith('/api/v1/cart')) {
          return okResponse(DIGITAL_CART);
        }
        if (url.endsWith('/api/v1/users/me/addresses')) {
          return okResponse([]);
        }
        if (method === 'POST' && url.endsWith('/api/v1/checkout/preview')) {
          return okResponse(DIGITAL_PREVIEW);
        }
        if (method === 'POST' && url.endsWith('/api/v1/checkout/session')) {
          checkoutIdempotencyKey = headers.get('idempotency-key');
          return okResponse(
            {
              order: PENDING_MANUAL_ORDER,
              paymentTransaction: txState,
              nextAction: {
                type: 'manual_transfer',
                redirectUrl: null,
                referenceCode: null,
                instructions: 'Transfer EGP 1,200.00 via InstaPay.',
                instructionsAr: 'حوّل 1,200.00 ج.م عبر إنستاباي.',
              },
            },
            201,
          );
        }
        if (url.endsWith(`/api/v1/orders/${PENDING_MANUAL_ORDER.id}`)) {
          return okResponse({
            order: PENDING_MANUAL_ORDER,
            paymentTransaction: txState,
          });
        }
        if (
          method === 'POST' &&
          url.endsWith(
            `/api/v1/payments/${PENDING_MANUAL_TX.id}/manual-receipt-upload-url`,
          )
        ) {
          return okResponse(
            {
              receiptStorageKey: `private/payment-receipts/${PENDING_MANUAL_TX.id}/rec.png`,
              uploadUrl: '/api/v1/storage/local/upload/signed-receipt-token',
              method: 'PUT',
              headers: { 'Content-Type': 'image/png' },
              expiresAt: '2026-12-28T10:10:00.000Z',
            },
            201,
          );
        }
        if (
          method === 'POST' &&
          url.endsWith(
            `/api/v1/payments/${PENDING_MANUAL_TX.id}/manual-submission`,
          )
        ) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            transactionReference: string;
          };
          submittedRef = body.transactionReference;
          txState = {
            ...txState,
            manualReview: {
              ...txState.manualReview!,
              reviewStatus: 'pending_review',
              transactionReference: body.transactionReference,
              hasReceipt: true,
              submittedAt: '2026-12-28T10:05:00.000Z',
            },
          };
          return okResponse(txState, 200);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.CHECKOUT]}
        authController={controller}
      />,
    );

    // Digital-only notice shown, no shipping inputs, no COD radio option
    await waitFor(() => {
      expect(
        screen.getByText(/no shipping address is required/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/Cash on Delivery/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Place Order' }));

    await waitFor(() => {
      expect(screen.getByText(/ORD-2026-AB12CD/)).toBeInTheDocument();
    });
    expect(checkoutIdempotencyKey).toBeTruthy();
    // Course unlock CTA must NOT appear while paymentStatus === 'pending'
    expect(
      screen.queryByRole('link', { name: 'Start Learning' }),
    ).not.toBeInTheDocument();

    // Upload private receipt + submit InstaPay reference
    const receiptFile = new File(['png-bytes'], 'transfer.png', {
      type: 'image/png',
    });
    await user.upload(
      screen.getByLabelText(/Transfer Receipt Screenshot/i),
      receiptFile,
    );
    await waitFor(() => {
      expect(
        screen.getAllByText(/Receipt uploaded securely to private storage/i)
          .length,
      ).toBeGreaterThan(0);
    });

    await user.type(
      screen.getByLabelText(/InstaPay Transaction Reference/i),
      'IPN-2026-774411',
    );
    await user.click(
      screen.getByRole('button', { name: 'Submit Transfer Details' }),
    );

    await waitFor(() => {
      expect(submittedRef).toBe('IPN-2026-774411');
      expect(screen.getByText('Pending Admin Verification')).toBeInTheDocument();
    });
  });

  it('allows Admin with PAYMENTS_MANUAL_VERIFY to approve manual InstaPay with mandatory audit note and enforces RBAC guard', async () => {
    const user = userEvent.setup();
    const pendingReviewTx: PaymentTransactionDto = {
      ...PENDING_MANUAL_TX,
      manualReview: {
        ...PENDING_MANUAL_TX.manualReview!,
        reviewStatus: 'pending_review',
        transactionReference: 'IPN-2026-991122',
        hasReceipt: true,
      },
    };
    let approvedNote: string | null = null;

    const adminSession = createSession(
      ['admin'],
      [PERMISSIONS.PAYMENTS_MANUAL_VERIFY, PERMISSIONS.PAYMENTS_READ_ANY],
    );

    const adminController = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(adminSession);
        }
        if (url.includes('/api/v1/admin/payments/manual-reviews')) {
          return okResponse(
            approvedNote
              ? []
              : [pendingReviewTx],
          );
        }
        if (
          method === 'POST' &&
          url.endsWith(`/api/v1/admin/payments/${pendingReviewTx.id}/verify`)
        ) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            reviewNote: string;
          };
          approvedNote = body.reviewNote;
          return okResponse({
            paymentTransaction: { ...pendingReviewTx, status: 'paid' },
            order: { ...PENDING_MANUAL_ORDER, paymentStatus: 'paid' },
          });
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_PAYMENTS]}
        authController={adminController}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('IPN-2026-991122')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Review & Verify' }));
    await user.type(
      screen.getByLabelText(/Bank Verification Audit Note/i),
      'Verified on NBE corporate bank statement',
    );
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(approvedNote).toBe('Verified on NBE corporate bank statement');
    });
    unmount();

    // Admin with PAYMENTS_READ_ANY only can view queue without Review & Verify or Inspect Receipt buttons
    const auditorAdmin = createSession(['admin'], [PERMISSIONS.PAYMENTS_READ_ANY]);
    const auditorController = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(auditorAdmin);
        }
        if (url.includes('/api/v1/admin/payments/manual-reviews')) {
          return okResponse([pendingReviewTx]);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    const { unmount: unmountAuditor } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_PAYMENTS]}
        authController={auditorController}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('IPN-2026-991122')).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: 'Review & Verify' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Inspect Receipt' }),
    ).not.toBeInTheDocument();
    unmountAuditor();

    // Admin lacking PAYMENTS_MANUAL_VERIFY/PAYMENTS_READ_ANY is blocked -> /forbidden
    const restrictedAdmin = createSession(['admin'], [PERMISSIONS.USERS_READ_ANY]);
    const restrictedController = createAuthSessionController({
      fetchImpl: async (input) => {
        if (String(input).endsWith('/api/v1/auth/refresh')) {
          return okResponse(restrictedAdmin);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_PAYMENTS]}
        authController={restrictedController}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Access denied' }),
      ).toBeInTheDocument();
    });
  });

  it('allows Admin with ORDERS_READ_ANY + PAYMENTS_COD_SETTLE to confirm COD cash collection independently of fulfillment', async () => {
    const user = userEvent.setup();
    const codOrder: OrderDto = {
      ...PENDING_MANUAL_ORDER,
      id: '507f1f77bcf86cd799439300',
      orderNumber: 'ORD-2026-COD001',
      hasPhysicalItems: true,
      hasDigitalItems: false,
      paymentProvider: 'cod',
      paymentMethod: 'cod',
      paymentStatus: 'pending',
      fulfillmentStatus: 'delivered',
    };
    let settledAmount: number | null = null;

    const adminSession = createSession(
      ['admin'],
      [PERMISSIONS.ORDERS_READ_ANY, PERMISSIONS.PAYMENTS_COD_SETTLE],
    );

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(adminSession);
        }
        if (url.includes('/api/v1/admin/orders')) {
          if (method === 'POST' && url.endsWith('/cod-collect')) {
            const body = JSON.parse(String(init?.body ?? '{}')) as {
              collectedAmount: number;
            };
            settledAmount = body.collectedAmount;
            return okResponse({
              order: { ...codOrder, paymentStatus: 'paid' },
              paymentTransaction: {
                ...PENDING_MANUAL_TX,
                paymentMethod: 'cod',
                provider: 'cod',
                status: 'paid',
              },
            });
          }
          return okResponse([
            {
              ...codOrder,
              paymentStatus: settledAmount ? 'paid' : 'pending',
            },
          ]);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_ORDERS]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('ORD-2026-COD001')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Confirm COD Cash' }));
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(settledAmount).toBe(120_000);
    });
  });

  it('merges guest cart token into authenticated user cart upon login and clears localStorage token', async () => {
    const user = userEvent.setup();
    const session = createSession(['student', 'customer']);
    let mergedGuestToken: string | null = null;
    persistGuestCartToken('gst_1234567890abcdef1234567890abcdef');

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/refresh')) {
          return new Response(
            JSON.stringify({
              success: false,
              error: { code: 'UNAUTHORIZED', message: 'Not signed in' },
              meta: { requestId: 'req-unauth' },
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (method === 'POST' && url.endsWith('/api/v1/auth/login')) {
          return okResponse(session);
        }
        if (method === 'POST' && url.endsWith('/api/v1/cart/merge')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            guestToken: string;
          };
          mergedGuestToken = body.guestToken;
          return okResponse(DIGITAL_CART);
        }
        if (url.endsWith('/api/v1/cart')) {
          return okResponse(DIGITAL_CART);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.LOGIN]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/البريد الإلكتروني|Email/i)).toBeInTheDocument();
    });

    await user.type(
      screen.getByLabelText(/البريد الإلكتروني|Email/i),
      'buyer@robotics.example',
    );
    await user.type(
      screen.getByLabelText(/كلمة المرور|Password/i),
      'ValidPass123!',
    );
    await user.click(
      screen.getByRole('button', { name: /تسجيل الدخول|Sign in/i }),
    );

    await waitFor(() => {
      expect(mergedGuestToken).toBe('gst_1234567890abcdef1234567890abcdef');
    });
    expect(window.localStorage.getItem(GUEST_CART_STORAGE_KEY)).toBeNull();
  });
});
