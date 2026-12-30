import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CURRENCY_EGP,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AdminCommerceAnalyticsDto,
  type AdminLmsAnalyticsDto,
  type AdminOverviewAnalyticsDto,
  type AllSettingsDto,
  type AuditLogResponseDto,
  type AuthSessionResponseDto,
  type InstructorOverviewAnalyticsDto,
  type ReportExportDto,
  type ReportTableDto,
} from '@robotics-platform/shared';
import { App } from '../App';
import {
  QUERY_KEYS,
  clearAuthenticatedQueryCache,
  createAppQueryClient,
} from '../api';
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

function toUrl(input: RequestInfo | URL): URL {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  return new URL(raw, 'http://localhost');
}

function okResponse(
  data: unknown,
  status = 200,
  pagination?: Record<string, unknown>,
): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: {
        requestId: 'req-p7-test',
        timestamp: new Date().toISOString(),
        ...(pagination ? { pagination } : {}),
      },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

const ADMIN_SESSION: AuthSessionResponseDto = {
  user: {
    id: '507f1f77bcf86cd799439001',
    email: 'admin-p7@robotics.example',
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
    accessToken: 'jwt-admin-p7',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const INSTRUCTOR_SESSION: AuthSessionResponseDto = {
  user: {
    ...ADMIN_SESSION.user,
    id: '507f1f77bcf86cd799439002',
    email: 'instructor-p7@robotics.example',
    firstName: 'Karim',
    lastName: 'Adel',
    roles: ['instructor', 'student', 'customer'],
  },
  permissions: [...ROLE_PERMISSIONS.instructor],
  token: {
    accessToken: 'jwt-instructor-p7',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const STUDENT_SESSION: AuthSessionResponseDto = {
  user: {
    ...ADMIN_SESSION.user,
    id: '507f1f77bcf86cd799439003',
    email: 'student-p7@robotics.example',
    firstName: 'Salma',
    lastName: 'Fathy',
    roles: ['student', 'customer'],
  },
  permissions: [...ROLE_PERMISSIONS.student],
  token: {
    accessToken: 'jwt-student-p7',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const MOCK_OVERVIEW: AdminOverviewAnalyticsDto = {
  currency: CURRENCY_EGP,
  periodDays: 30,
  grossRevenuePiasters: 450_000,
  courseRevenuePiasters: 300_000,
  hardwareRevenuePiasters: 150_000,
  refundsTotalPiasters: 50_000,
  netRevenuePiasters: 400_000,
  ordersCount: 15,
  paidOrdersCount: 12,
  pendingOrdersCount: 3,
  pendingManualPaymentsCount: 2,
  totalUsersCount: 84,
  activeEnrollmentsCount: 41,
  certificatesIssuedCount: 9,
  lowStockSkuCount: 4,
  pendingCourseApprovalsCount: 1,
  dailySeries: [
    {
      date: '2026-12-28',
      grossRevenue: 200_000,
      courseRevenue: 120_000,
      hardwareRevenue: 80_000,
      ordersCount: 5,
    },
  ],
};

const MOCK_COMMERCE: AdminCommerceAnalyticsDto = {
  currency: CURRENCY_EGP,
  periodDays: 30,
  grossRevenuePiasters: 450_000,
  refundsTotalPiasters: 50_000,
  averageOrderValuePiasters: 37_500,
  estimatedMarginPiasters: 280_000,
  ordersByPaymentMethod: [
    { paymentMethod: 'instapay_manual', ordersCount: 8, revenuePiasters: 300_000 },
    { paymentMethod: 'cod', ordersCount: 4, revenuePiasters: 150_000 },
  ],
  topProducts: [
    {
      productId: '507f1f77bcf86cd799439100',
      title: 'STM32F407 Discovery Board',
      unitsSold: 14,
      revenuePiasters: 140_000,
    },
  ],
  couponSummary: {
    totalRedemptions: 6,
    totalDiscountGrantedPiasters: 30_000,
  },
};

const MOCK_LMS: AdminLmsAnalyticsDto = {
  totalPublishedCourses: 8,
  pendingReviewCourses: 1,
  totalEnrollments: 120,
  completedEnrollments: 48,
  completionRatePct: 40,
  certificatesIssued: 32,
  topCourses: [
    {
      courseId: '507f1f77bcf86cd799439200',
      title: 'ROS 2 Mobile Robotics Bootcamp',
      titleAr: 'معسكر روبوتات ROS 2',
      enrollmentsCount: 55,
      averageRating: 4.85,
      reviewCount: 24,
    },
  ],
};

const MOCK_INSTRUCTOR_OVERVIEW: InstructorOverviewAnalyticsDto = {
  coursesCount: 3,
  publishedCoursesCount: 2,
  totalEnrollments: 67,
  completedEnrollments: 21,
  averageCompletionPct: 58.5,
  averageRating: 4.72,
  pendingSubmissionsCount: 4,
  courses: [
    {
      courseId: '507f1f77bcf86cd799439201',
      slug: 'embedded-c-stm32',
      title: 'Embedded C on STM32',
      titleAr: 'برمجة STM32 بلغة C',
      status: 'published',
      enrollmentsCount: 45,
      averageRating: 4.8,
      reviewCount: 15,
    },
  ],
};

const MOCK_SETTINGS: AllSettingsDto = {
  general: {
    siteName: 'Robotics & Electronics Platform',
    siteNameAr: 'منصة الروبوتات والإلكترونيات',
    supportEmail: 'support@robotics.example',
    defaultLanguage: 'ar',
    maintenanceMode: false,
  },
  commerce: {
    currency: CURRENCY_EGP,
    taxRatePct: 0,
    defaultShippingFeePiasters: 5_000,
    freeShippingThresholdPiasters: 150_000,
    codMaxOrderPiasters: 500_000,
    maxPendingPhysicalOrdersPerUser: 3,
  },
  lms: {
    defaultMinVideoWatchPct: 80,
    allowFreeSelfEnrollment: true,
    requireAdminCourseApproval: true,
  },
  payments: {
    methods: {
      instapay_manual: {
        isEnabled: true,
        onboardingStatus: 'live',
        displayLabel: 'InstaPay (Manual)',
        displayLabelAr: 'إنستا باي',
        sortOrder: 1,
        reservationTtlMinutes: 1440,
      },
      cod: {
        isEnabled: true,
        onboardingStatus: 'live',
        displayLabel: 'Cash on Delivery',
        displayLabelAr: 'الدفع عند الاستلام',
        sortOrder: 2,
        reservationTtlMinutes: 1440,
      },
      paymob_card: {
        isEnabled: false,
        onboardingStatus: 'not_configured',
        displayLabel: 'Paymob Card',
        displayLabelAr: 'بطاقة بنكية',
        sortOrder: 3,
        reservationTtlMinutes: 30,
      },
      paymob_vodafone_cash: {
        isEnabled: false,
        onboardingStatus: 'not_configured',
        displayLabel: 'Vodafone Cash',
        displayLabelAr: 'فودافون كاش',
        sortOrder: 4,
        reservationTtlMinutes: 30,
      },
      paymob_mobile_wallet: {
        isEnabled: false,
        onboardingStatus: 'not_configured',
        displayLabel: 'Mobile Wallet',
        displayLabelAr: 'محفظة إلكترونية',
        sortOrder: 5,
        reservationTtlMinutes: 30,
      },
      fawry_reference_code: {
        isEnabled: false,
        onboardingStatus: 'not_configured',
        displayLabel: 'Fawry Reference',
        displayLabelAr: 'كود فوري',
        sortOrder: 6,
        reservationTtlMinutes: 1440,
      },
      mock: {
        isEnabled: true,
        onboardingStatus: 'sandbox',
        displayLabel: 'Mock Gateway',
        displayLabelAr: 'بوابة تجريبية',
        sortOrder: 99,
        reservationTtlMinutes: 60,
      },
    },
    manualInstapayAccountLabel: 'Robotics Lab InstaPay',
    manualInstapayInstructions: 'Transfer exact EGP amount.',
    manualInstapayInstructionsAr: 'حوّل المبلغ المطلوب بالضبط.',
  },
  notifications: {
    sendOrderConfirmationEmail: true,
    sendShippingNotificationEmail: true,
    sendCertificateIssuedEmail: true,
  },
  updatedAt: '2026-12-29T08:00:00.000Z',
};

const MOCK_AUDIT_LOG: AuditLogResponseDto = {
  id: '507f1f77bcf86cd799439900',
  actorId: ADMIN_SESSION.user.id,
  actorRoles: ['admin'],
  action: 'settings.updated',
  resourceType: 'setting',
  resourceId: 'general',
  before: { siteName: 'Old Name' },
  after: { siteName: 'Robotics Lab Academy' },
  ipAddress: '127.0.0.1',
  requestId: 'req-audit-1',
  createdAt: '2026-12-29T08:15:00.000Z',
};

describe('Phase 7 Admin Dashboard, Instructor Analytics, Reports, Settings & Audit Logs UI', () => {
  beforeEach(async () => {
    await setAppLanguage('en', { persist: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Admin Overview Dashboard KPIs, period switcher, Commerce Deep-Dive, and LMS Deep-Dive tabs', async () => {
    const user = userEvent.setup();
    const overviewDaysSeen: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(ADMIN_SESSION);
      }
      if (url.pathname === '/api/v1/cart') {
        return okResponse({ id: null, items: [], coupon: null, totals: { currency: 'EGP', subtotal: 0, discountTotal: 0, shippingTotal: 0, taxTotal: 0, grandTotal: 0 } });
      }
      if (url.pathname === '/api/v1/analytics/admin/overview') {
        overviewDaysSeen.push(url.searchParams.get('days') ?? '');
        return okResponse(MOCK_OVERVIEW);
      }
      if (url.pathname === '/api/v1/analytics/admin/commerce') {
        return okResponse(MOCK_COMMERCE);
      }
      if (url.pathname === '/api/v1/analytics/admin/lms') {
        return okResponse(MOCK_LMS);
      }
      return okResponse({});
    });

    const authController = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN]}
      />,
    );

    expect(
      await screen.findByText('Admin Operations Dashboard'),
    ).toBeInTheDocument();
    expect(await screen.findByText('2026-12-28')).toBeInTheDocument();
    expect(overviewDaysSeen).toContain('30');

    // Switch period to 7 days
    await user.selectOptions(
      screen.getByLabelText('Reporting Period'),
      '7',
    );
    await waitFor(() => {
      expect(overviewDaysSeen).toContain('7');
    });

    // Switch to Commerce Deep-Dive tab
    await user.click(screen.getByRole('tab', { name: 'Commerce Deep-Dive' }));
    expect(
      await screen.findByText('STM32F407 Discovery Board'),
    ).toBeInTheDocument();

    // Switch to LMS Deep-Dive tab
    await user.click(screen.getByRole('tab', { name: 'LMS Deep-Dive' }));
    expect(
      await screen.findByText('ROS 2 Mobile Robotics Bootcamp'),
    ).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();
  });

  it('renders Instructor Analytics academic metrics and blocks non-instructors', async () => {
    const fetchInstructor = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(INSTRUCTOR_SESSION);
      }
      if (url.pathname === '/api/v1/analytics/instructor/overview') {
        return okResponse(MOCK_INSTRUCTOR_OVERVIEW);
      }
      return okResponse({});
    });

    const instructorCtrl = createAuthSessionController({
      fetchImpl: fetchInstructor as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        authController={instructorCtrl}
        router="memory"
        initialEntries={[ROUTES.INSTRUCTOR_ANALYTICS]}
      />,
    );

    expect(
      await screen.findByText('Instructor Course Analytics'),
    ).toBeInTheDocument();
    expect(await screen.findByText('Embedded C on STM32')).toBeInTheDocument();
    expect(screen.getByText('58.5%')).toBeInTheDocument();
    expect(screen.getByText(/outside V1 scope/i)).toBeInTheDocument();
    unmount();

    // Student cannot access /instructor/analytics
    const fetchStudent = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(STUDENT_SESSION);
      }
      return okResponse({});
    });
    const studentCtrl = createAuthSessionController({
      fetchImpl: fetchStudent as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={studentCtrl}
        router="memory"
        initialEntries={[ROUTES.INSTRUCTOR_ANALYTICS]}
      />,
    );

    await waitFor(() => {
      expect(
        screen.queryByText('Instructor Course Analytics'),
      ).not.toBeInTheDocument();
    });
  });

  it('previews reports, creates CSV export (202), and downloads with 401 token refresh retry', async () => {
    const user = userEvent.setup();
    const exportsList: ReportExportDto[] = [];
    let downloadAttempts = 0;

    const salesReport: ReportTableDto = {
      reportType: 'sales',
      generatedAt: '2026-12-29T08:00:00.000Z',
      columns: [
        { key: 'orderNumber', label: 'Order Number' },
        { key: 'grandTotalEgp', label: 'Grand Total (EGP)' },
      ],
      rows: [{ orderNumber: 'ORD-2026-9901', grandTotalEgp: '350.00' }],
      summary: { ordersCount: 1, paidVolumeEgp: '350.00' },
    };

    const inventoryReport: ReportTableDto = {
      reportType: 'inventory',
      generatedAt: '2026-12-29T08:05:00.000Z',
      columns: [
        { key: 'sku', label: 'SKU' },
        { key: 'available', label: 'Available' },
      ],
      rows: [{ sku: 'SKU-ESP32-S3', available: 2 }],
      summary: { skuCount: 1, lowStockCount: 1 },
    };

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = toUrl(input);
        if (url.pathname === '/api/v1/auth/refresh') {
          return okResponse({
            ...ADMIN_SESSION,
            token: {
              ...ADMIN_SESSION.token,
              accessToken:
                downloadAttempts > 0 ? 'jwt-refreshed-p7' : 'jwt-admin-p7',
            },
          });
        }
        if (url.pathname === '/api/v1/reports/sales') {
          return okResponse(salesReport);
        }
        if (url.pathname === '/api/v1/reports/inventory') {
          return okResponse(inventoryReport);
        }
        if (
          url.pathname === '/api/v1/reports/inventory/export' &&
          init?.method === 'POST'
        ) {
          const created: ReportExportDto = {
            id: '507f1f77bcf86cd799439800',
            reportType: 'inventory',
            format: 'csv',
            status: 'completed',
            fileName: 'report-inventory-2026.csv',
            rowCount: 1,
            requestedBy: ADMIN_SESSION.user.id,
            createdAt: '2026-12-29T08:10:00.000Z',
            expiresAt: '2026-12-30T08:10:00.000Z',
          };
          exportsList.unshift(created);
          return okResponse(created, 202);
        }
        if (url.pathname === '/api/v1/reports/exports') {
          return okResponse([...exportsList]);
        }
        return okResponse({});
      },
    );

    // Mock global fetch for binary export download with 401 -> refresh -> 200 retry
    const globalFetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const urlStr = typeof input === 'string' ? input : input.toString();
        if (urlStr.includes('/api/v1/reports/exports/507f1f77bcf86cd799439800/download')) {
          downloadAttempts += 1;
          if (downloadAttempts === 1) {
            return new Response('Unauthorized', { status: 401 });
          }
          const headers = new Headers(init?.headers);
          expect(headers.get('Authorization')).toBe('Bearer jwt-refreshed-p7');
          return new Response('SKU,Available\r\nSKU-ESP32-S3,2\r\n', {
            status: 200,
            headers: { 'Content-Type': 'text/csv; charset=utf-8' },
          });
        }
        return fetchMock(input, init);
      });

    const createObjectUrlSpy = vi
      .spyOn(URL, 'createObjectURL')
      .mockReturnValue('blob:mock-report');
    const revokeObjectUrlSpy = vi
      .spyOn(URL, 'revokeObjectURL')
      .mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {});

    const authController = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_REPORTS]}
      />,
    );

    expect(await screen.findByText('ORD-2026-9901')).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText('Report Type'),
      'inventory',
    );
    expect(await screen.findByText('SKU-ESP32-S3')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Export CSV/i }));
    expect(
      await screen.findByText('report-inventory-2026.csv'),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Download$/i }));
    await waitFor(() => {
      expect(downloadAttempts).toBe(2);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-report');
    });

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    globalFetchSpy.mockRestore();
  });

  it('saves general settings, enforces zero-secret & unconfigured gateway guards on Payments tab, and supports read-only settings mode', async () => {
    const user = userEvent.setup();
    let persistedSettings: AllSettingsDto = structuredClone(MOCK_SETTINGS);
    let patchCalls = 0;

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = toUrl(input);
        if (url.pathname === '/api/v1/auth/refresh') {
          return okResponse(ADMIN_SESSION);
        }
        if (url.pathname === '/api/v1/admin/settings') {
          return okResponse(persistedSettings);
        }
        if (
          url.pathname === '/api/v1/admin/settings/general' &&
          init?.method === 'PATCH'
        ) {
          patchCalls += 1;
          const body = JSON.parse(String(init.body)) as AllSettingsDto['general'];
          persistedSettings = { ...persistedSettings, general: body };
          return okResponse(persistedSettings);
        }
        return okResponse({});
      },
    );

    const authController = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_SETTINGS]}
      />,
    );

    const siteNameInput = await screen.findByLabelText(
      /Platform Name \(English\)/i,
    );
    await user.clear(siteNameInput);
    await user.type(siteNameInput, 'Robotics Lab Academy');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(patchCalls).toBe(1);
    });

    // Switch to Payments tab and verify zero-secret banner + disabled unconfigured checkbox
    await user.click(screen.getByRole('tab', { name: 'Payments' }));
    expect(
      await screen.findByText('Zero-Secret Storage Policy'),
    ).toBeInTheDocument();

    const enabledCheckboxes = screen.getAllByLabelText('Enabled at Checkout');
    // At least one unconfigured gateway (paymob_card) must have its enable checkbox disabled
    expect(
      enabledCheckboxes.some((el) => (el as HTMLInputElement).disabled),
    ).toBe(true);
    unmount();

    // Read-only settings user (SETTINGS_READ_ANY without SETTINGS_UPDATE_ANY)
    const readOnlySession: AuthSessionResponseDto = {
      ...ADMIN_SESSION,
      permissions: [PERMISSIONS.SETTINGS_READ_ANY],
    };
    const readOnlyFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(readOnlySession);
      }
      if (url.pathname === '/api/v1/admin/settings') {
        return okResponse(MOCK_SETTINGS);
      }
      return okResponse({});
    });
    const readOnlyCtrl = createAuthSessionController({
      fetchImpl: readOnlyFetch as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={readOnlyCtrl}
        router="memory"
        initialEntries={[ROUTES.ADMIN_SETTINGS]}
      />,
    );

    expect(await screen.findByText(/read-only access/i)).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /Save Changes/i }),
    ).toBeDisabled();
  });

  it('filters Admin Audit Logs and opens the before/after diff modal', async () => {
    const user = userEvent.setup();
    const seenActions: string[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(ADMIN_SESSION);
      }
      if (url.pathname === '/api/v1/admin/audit-logs') {
        seenActions.push(url.searchParams.get('action') ?? '');
        return okResponse([MOCK_AUDIT_LOG], 200, {
          page: 1,
          limit: 20,
          total: 1,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        });
      }
      return okResponse({});
    });

    const authController = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_AUDIT_LOGS]}
      />,
    );

    expect(
      await screen.findByText('Security & Operations Audit Logs'),
    ).toBeInTheDocument();
    expect(await screen.findByText('settings.updated')).toBeInTheDocument();

    await user.type(
      screen.getByPlaceholderText(/Filter by action/i),
      'settings.updated',
    );
    await user.click(screen.getByRole('button', { name: /Apply Filters/i }));

    await waitFor(() => {
      expect(seenActions).toContain('settings.updated');
    });

    await user.click(screen.getByRole('button', { name: /Inspect/i }));
    expect(await screen.findByText('Audit Event Details')).toBeInTheDocument();
    expect(screen.getByText(/Robotics Lab Academy/)).toBeInTheDocument();
    expect(screen.getByText(/Old Name/)).toBeInTheDocument();
  });

  it('renders localized Arabic RTL labels across dashboard, reports, settings validation, and audit logs with zero raw enum slugs', async () => {
    const user = userEvent.setup();
    await setAppLanguage('ar', { persist: false });

    const arAdminSession: AuthSessionResponseDto = {
      ...ADMIN_SESSION,
      user: { ...ADMIN_SESSION.user, preferredLanguage: 'ar' },
    };

    const inventoryReport: ReportTableDto = {
      reportType: 'inventory',
      generatedAt: '2026-12-29T08:05:00.000Z',
      columns: [
        { key: 'sku', label: 'SKU' },
        { key: 'isLowStock', label: 'Low Stock' },
      ],
      rows: [
        { sku: 'SKU-ARD-01', isLowStock: true },
        { sku: 'SKU-ESP-02', isLowStock: false },
      ],
      summary: { skuCount: 2, lowStockCount: 1 },
    };

    const systemLog: AuditLogResponseDto = {
      ...MOCK_AUDIT_LOG,
      id: '507f1f77bcf86cd799439901',
      actorId: null,
      actorRoles: ['admin'],
      resourceType: 'payment_transaction',
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(arAdminSession);
      }
      if (url.pathname === '/api/v1/analytics/admin/overview') {
        return okResponse(MOCK_OVERVIEW);
      }
      if (url.pathname === '/api/v1/analytics/admin/commerce') {
        return okResponse(MOCK_COMMERCE);
      }
      if (url.pathname === '/api/v1/reports/sales') {
        return okResponse(inventoryReport);
      }
      if (url.pathname === '/api/v1/reports/exports') {
        return okResponse([]);
      }
      if (url.pathname === '/api/v1/admin/settings') {
        return okResponse(MOCK_SETTINGS);
      }
      if (url.pathname === '/api/v1/admin/audit-logs') {
        return okResponse([systemLog], 200, {
          page: 1,
          limit: 20,
          total: 1,
          totalPages: 1,
          hasNext: false,
          hasPrev: false,
        });
      }
      return okResponse({});
    });

    const authController = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    // 1. Commerce tab shows localized Arabic payment methods (not raw `instapay_manual`)
    const view1 = render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN]}
      />,
    );
    await user.click(
      await screen.findByRole('tab', { name: 'تحليلات المتجر والطلبات' }),
    );
    expect(
      await screen.findByText('إنستاباي (مراجعة يدوية)'),
    ).toBeInTheDocument();
    expect(screen.queryByText('instapay_manual')).not.toBeInTheDocument();
    view1.unmount();

    // 2. Reports renders Arabic boolean cells (نعم / لا) and localized column headers
    const view2 = render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_REPORTS]}
      />,
    );
    expect(await screen.findByText('نعم')).toBeInTheDocument();
    expect(screen.getByText('لا')).toBeInTheDocument();
    expect(screen.getByText('مخزون منخفض')).toBeInTheDocument();
    view2.unmount();

    // 3. Settings shows localized Arabic validation error (not English Zod text)
    const view3 = render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_SETTINGS]}
      />,
    );
    const emailInput = await screen.findByLabelText(/بريد الدعم الفني/i);
    await user.clear(emailInput);
    await user.type(emailInput, 'not-an-email');
    await user.click(screen.getByRole('button', { name: /حفظ التغييرات/i }));
    expect(
      await screen.findByText('أدخل بريداً إلكترونياً صالحاً للدعم الفني.'),
    ).toBeInTheDocument();
    view3.unmount();

    // 4. Audit logs localizes system actor, resourceType, and roles in Arabic
    render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_AUDIT_LOGS]}
      />,
    );
    expect(await screen.findByText('النظام')).toBeInTheDocument();
    expect(screen.getAllByText('معاملة دفع').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('مدير')).toBeInTheDocument();
  });

  it('handles narrow-role admin landing, per-report-type RBAC filtering, and audit-logs route guard', async () => {
    const productsOnlySession: AuthSessionResponseDto = {
      ...ADMIN_SESSION,
      permissions: [PERMISSIONS.PRODUCTS_MANAGE_ANY],
    };
    const productsFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(productsOnlySession);
      }
      return okResponse({});
    });
    const productsCtrl = createAuthSessionController({
      fetchImpl: productsFetch as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    // Narrow-role admin landing on /admin gets localized guidance alert (no blank panel)
    const view1 = render(
      <App
        authController={productsCtrl}
        router="memory"
        initialEntries={[ROUTES.ADMIN]}
      />,
    );
    expect(
      await screen.findByText(/does not include analytics permissions/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByLabelText('Reporting Period'),
    ).not.toBeInTheDocument();
    view1.unmount();

    // Admin without AUDIT_READ_ANY is blocked from /admin/audit-logs
    const view2 = render(
      <App
        authController={productsCtrl}
        router="memory"
        initialEntries={[ROUTES.ADMIN_AUDIT_LOGS]}
      />,
    );
    await waitFor(() => {
      expect(
        screen.queryByText('Security & Operations Audit Logs'),
      ).not.toBeInTheDocument();
    });
    view2.unmount();

    // ORDERS_READ_ANY-only admin sees only sales & coupons on /admin/reports
    const ordersOnlySession: AuthSessionResponseDto = {
      ...ADMIN_SESSION,
      permissions: [PERMISSIONS.ORDERS_READ_ANY],
    };
    const ordersFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(ordersOnlySession);
      }
      if (url.pathname === '/api/v1/reports/sales') {
        return okResponse({
          reportType: 'sales',
          generatedAt: '2026-12-29T08:00:00.000Z',
          columns: [{ key: 'orderNumber', label: 'Order Number' }],
          rows: [],
          summary: {},
        });
      }
      if (url.pathname === '/api/v1/reports/exports') {
        return okResponse([]);
      }
      return okResponse({});
    });
    const ordersCtrl = createAuthSessionController({
      fetchImpl: ordersFetch as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={ordersCtrl}
        router="memory"
        initialEntries={[ROUTES.ADMIN_REPORTS]}
      />,
    );
    const select = (await screen.findByLabelText(
      'Report Type',
    )) as HTMLSelectElement;
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toEqual(['sales', 'coupons']);
  });

  it('validates and saves Commerce, LMS, Payments (sortOrder + status downgrade), and Notifications settings', async () => {
    const user = userEvent.setup();
    let persisted = structuredClone(MOCK_SETTINGS);
    const patchPayloads: Array<{ group: string; body: Record<string, unknown> }> =
      [];

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = toUrl(input);
        if (url.pathname === '/api/v1/auth/refresh') {
          return okResponse(ADMIN_SESSION);
        }
        if (url.pathname === '/api/v1/admin/settings') {
          return okResponse(persisted);
        }
        if (
          url.pathname.startsWith('/api/v1/admin/settings/') &&
          init?.method === 'PATCH'
        ) {
          const group = url.pathname.split('/').pop() ?? '';
          const body = JSON.parse(String(init.body)) as Record<string, unknown>;
          patchPayloads.push({ group, body });
          persisted = {
            ...persisted,
            [group]: body,
          } as AllSettingsDto;
          return okResponse(persisted);
        }
        return okResponse({});
      },
    );

    const authController = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_SETTINGS]}
      />,
    );

    // Commerce tab: invalid input rejected, valid EGP -> piasters saved
    await user.click(
      await screen.findByRole('tab', { name: 'Commerce (EGP)' }),
    );
    const shippingInput = await screen.findByLabelText(
      /Default Shipping Fee \(EGP\)/i,
    );
    await user.clear(shippingInput);
    await user.type(shippingInput, '-10');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(
      await screen.findByText(/Enter a valid non-negative number/i),
    ).toBeInTheDocument();

    await user.clear(shippingInput);
    await user.type(shippingInput, '120.50');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => {
      expect(
        patchPayloads.some(
          (p) =>
            p.group === 'commerce' &&
            p.body.defaultShippingFeePiasters === 12050,
        ),
      ).toBe(true);
    });

    // LMS tab: clearing input does not snap to 80; invalid 0 fails; valid 85 saves
    await user.click(screen.getByRole('tab', { name: 'LMS Rules' }));
    const watchInput = await screen.findByLabelText(
      /Default Minimum Video Watch/i,
    );
    await user.clear(watchInput);
    expect((watchInput as HTMLInputElement).value).toBe('');
    await user.type(watchInput, '10');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    expect(
      await screen.findByText(/between 50% and 100%/i),
    ).toBeInTheDocument();

    await user.clear(watchInput);
    await user.type(watchInput, '85');
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => {
      expect(
        patchPayloads.some(
          (p) => p.group === 'lms' && p.body.defaultMinVideoWatchPct === 85,
        ),
      ).toBe(true);
    });

    // Payments tab: sortOrder input exists, downgrading live -> pending_kyc disables isEnabled
    await user.click(screen.getByRole('tab', { name: 'Payments' }));
    const sortInputs = await screen.findAllByLabelText('Sort Order');
    expect(sortInputs.length).toBeGreaterThanOrEqual(2);
    const statusSelects = screen.getAllByLabelText('Onboarding Status');
    const enabledCheckboxes = screen.getAllByLabelText('Enabled at Checkout');
    // First method is paymob_card or instapay_manual; find an enabled one (instapay_manual)
    const instapayIdx = enabledCheckboxes.findIndex(
      (cb) => (cb as HTMLInputElement).checked,
    );
    expect(instapayIdx).toBeGreaterThanOrEqual(0);
    await user.selectOptions(statusSelects[instapayIdx]!, 'pending_kyc');
    expect((enabledCheckboxes[instapayIdx] as HTMLInputElement).checked).toBe(
      false,
    );

    // Notifications tab saves toggle
    await user.click(screen.getByRole('tab', { name: 'Notifications' }));
    const certEmailCb = await screen.findByLabelText(
      /Send Certificate Issued Emails/i,
    );
    await user.click(certEmailCb);
    await user.click(screen.getByRole('button', { name: /Save Changes/i }));
    await waitFor(() => {
      expect(
        patchPayloads.some(
          (p) =>
            p.group === 'notifications' &&
            p.body.sendCertificateIssuedEmail === false,
        ),
      ).toBe(true);
    });
  });

  it('supports PDF export, surfaces download errors without infinite 401 retry, paginates audit logs, and clears adminOps cache on logout', async () => {
    const user = userEvent.setup();
    let failedDownloadCalls = 0;

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = toUrl(input);
        if (url.pathname === '/api/v1/auth/refresh') {
          if (failedDownloadCalls > 0) {
            return new Response(
              JSON.stringify({
                success: false,
                error: { code: 'UNAUTHORIZED', message: 'Expired' },
              }),
              { status: 401, headers: { 'Content-Type': 'application/json' } },
            );
          }
          return okResponse(ADMIN_SESSION);
        }
        if (url.pathname === '/api/v1/reports/sales') {
          return okResponse({
            reportType: 'sales',
            generatedAt: '2026-12-29T08:00:00.000Z',
            columns: [{ key: 'orderNumber', label: 'Order Number' }],
            rows: [{ orderNumber: 'ORD-PDF-1' }],
            summary: { ordersCount: 1 },
          });
        }
        if (
          url.pathname === '/api/v1/reports/sales/export' &&
          init?.method === 'POST'
        ) {
          return okResponse(
            {
              id: '507f1f77bcf86cd799439809',
              reportType: 'sales',
              format: 'pdf',
              status: 'completed',
              fileName: 'report-sales-2026.pdf',
              rowCount: 1,
              requestedBy: ADMIN_SESSION.user.id,
              createdAt: '2026-12-29T08:10:00.000Z',
              expiresAt: '2026-12-30T08:10:00.000Z',
            },
            202,
          );
        }
        if (url.pathname === '/api/v1/reports/exports') {
          return okResponse([
            {
              id: '507f1f77bcf86cd799439809',
              reportType: 'sales',
              format: 'pdf',
              status: 'completed',
              fileName: 'report-sales-2026.pdf',
              rowCount: 1,
              requestedBy: ADMIN_SESSION.user.id,
              createdAt: '2026-12-29T08:10:00.000Z',
              expiresAt: '2026-12-30T08:10:00.000Z',
            },
          ]);
        }
        if (url.pathname === '/api/v1/admin/audit-logs') {
          const pg = Number(url.searchParams.get('page') ?? '1');
          return okResponse(
            [
              {
                ...MOCK_AUDIT_LOG,
                id: `507f1f77bcf86cd79943990${pg}`,
                action: pg === 2 ? 'reports.export_created' : 'settings.updated',
              },
            ],
            200,
            {
              page: pg,
              limit: 20,
              total: 25,
              totalPages: 2,
              hasNext: pg < 2,
              hasPrev: pg > 1,
            },
          );
        }
        return okResponse({});
      },
    );

    const globalFetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const urlStr = typeof input === 'string' ? input : input.toString();
        if (urlStr.includes('/api/v1/reports/exports/507f1f77bcf86cd799439809/download')) {
          failedDownloadCalls += 1;
          return new Response(
            JSON.stringify({
              success: false,
              error: { code: 'UNAUTHORIZED', message: 'Session expired' },
            }),
            { status: 401, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return fetchMock(input, init);
      });

    const authController = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });

    const view1 = render(
      <App
        authController={authController}
        router="memory"
        initialEntries={[ROUTES.ADMIN_REPORTS]}
      />,
    );

    await user.click(await screen.findByRole('button', { name: /Export PDF/i }));
    expect(
      await screen.findByText('report-sales-2026.pdf'),
    ).toBeInTheDocument();

    // Failed 401 refresh must NOT fire a second download attempt
    await user.click(screen.getByRole('button', { name: /^Download$/i }));
    await waitFor(() => {
      expect(
        screen.getByText('Unable to download report export.'),
      ).toBeInTheDocument();
    });
    expect(failedDownloadCalls).toBe(1);
    globalFetchSpy.mockRestore();
    view1.unmount();

    // Reset failedDownloadCalls so refresh succeeds for Audit Logs pagination test
    failedDownloadCalls = 0;
    const auditCtrl = createAuthSessionController({
      fetchImpl: fetchMock as unknown as typeof fetch,
      lockManager: mockLockManager,
    });
    render(
      <App
        authController={auditCtrl}
        router="memory"
        initialEntries={[ROUTES.ADMIN_AUDIT_LOGS]}
      />,
    );
    expect(await screen.findByText('settings.updated')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(
      await screen.findByText('reports.export_created'),
    ).toBeInTheDocument();

    // Verify clearAuthenticatedQueryCache wipes QUERY_KEYS.adminOps.all
    const qc = createAppQueryClient();
    qc.setQueryData(QUERY_KEYS.adminOps.settings(), MOCK_SETTINGS);
    expect(qc.getQueryData(QUERY_KEYS.adminOps.settings())).toBeDefined();
    clearAuthenticatedQueryCache(qc);
    expect(qc.getQueryData(QUERY_KEYS.adminOps.settings())).toBeUndefined();
  });
});
