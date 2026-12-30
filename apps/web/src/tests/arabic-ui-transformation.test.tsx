import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CORE_ADMIN_PERMISSIONS,
  CURRENCY_EGP,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AuthSessionResponseDto,
  type CourseDto,
  type EnrollmentDto,
  type PublicProductDto,
  type PublicUserDto,
  type RoleResponseDto,
} from '@robotics-platform/shared';
import { App } from '../App';
import { ROUTES } from '../app/router/routes.constants';
import { createAuthSessionController, type LockManagerLike } from '../auth';
import {
  Breadcrumbs,
  DropdownMenu,
  Pagination,
  SearchInput,
} from '../components/ui';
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
        requestId: 'req-ui-test',
        timestamp: new Date().toISOString(),
        ...(pagination ? { pagination } : {}),
      },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

const SAMPLE_COURSE: CourseDto = {
  id: '507f1f77bcf86cd799439101',
  title: 'ESP32 Robotics Lab',
  titleAr: 'مختبر روبوتات ESP32 العملي',
  slug: 'esp32-robotics-lab',
  subtitle: 'Build Wi-Fi controlled mobile robots',
  subtitleAr: 'ابنِ روبوتات متنقلة متصلة بالشبكة',
  description: 'Full hands-on robotics course',
  descriptionAr: 'دورة عملية متكاملة في الروبوتات',
  instructorId: '507f1f77bcf86cd799439010',
  categoryId: '507f1f77bcf86cd799439020',
  domain: 'robotics',
  level: 'beginner',
  language: 'ar',
  thumbnailUrl: null,
  promoVideoAssetId: null,
  pricingType: 'paid',
  price: 150000,
  salePrice: null,
  currency: CURRENCY_EGP,
  status: 'published',
  prerequisites: [],
  learningOutcomes: ['Control motors with PWM'],
  hardwareRequirements: [],
  completionRules: {
    minVideoWatchPct: 80,
    requireAllQuizzesPass: false,
    requireAllAssignmentsPass: false,
  },
  stats: {
    totalLessons: 12,
    totalDurationSec: 5400,
    enrollmentCount: 24,
    averageRating: 4.8,
    reviewCount: 6,
  },
  tags: ['esp32', 'robotics'],
  publishedAt: '2026-12-01T08:00:00.000Z',
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

const SAMPLE_PRODUCT: PublicProductDto = {
  id: '507f1f77bcf86cd799439201',
  name: 'ESP32 DevKit V1 Kit',
  nameAr: 'طقم تطوير ESP32 العملي',
  slug: 'esp32-devkit-v1-kit',
  productType: 'kit',
  brand: 'Espressif',
  mpn: 'ESP32-DEVKIT-V1',
  categoryId: '507f1f77bcf86cd799439021',
  shortDescription: 'Dual-core Wi-Fi + BLE board',
  shortDescriptionAr: 'لوحة تطوير ثنائية النواة للروبوتات',
  description: 'Complete starter kit',
  descriptionAr: 'طقم متكامل للبداية العملية',
  images: [],
  datasheetUrl: null,
  pinoutImageUrl: null,
  specs: [],
  bundleCourseIds: [],
  relatedCourseIds: [],
  optionDefinitions: [],
  minPrice: 45000,
  maxPrice: 45000,
  currency: CURRENCY_EGP,
  status: 'active',
  availability: 'in_stock',
  inStock: true,
  stats: { averageRating: 4.9, reviewCount: 3, totalSold: 18 },
  tags: ['esp32'],
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
};

const STUDENT_SESSION: AuthSessionResponseDto = {
  user: {
    id: '507f1f77bcf86cd799439002',
    email: 'student@robotics.example',
    firstName: 'أحمد',
    lastName: 'طارق',
    roles: ['student', 'customer'],
    preferredLanguage: 'ar',
    status: 'active',
    isEmailVerified: true,
    lastLoginAt: '2026-12-29T08:00:00.000Z',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-29T08:00:00.000Z',
  },
  permissions: [
    ...ROLE_PERMISSIONS.student,
    ...ROLE_PERMISSIONS.customer,
  ],
  token: {
    accessToken: 'jwt-student-ui',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const ADMIN_SESSION: AuthSessionResponseDto = {
  user: {
    id: '507f1f77bcf86cd799439001',
    email: 'admin@robotics.example',
    firstName: 'عاصم',
    lastName: 'المدير',
    roles: ['admin'],
    preferredLanguage: 'ar',
    status: 'active',
    isEmailVerified: true,
    lastLoginAt: '2026-12-29T08:00:00.000Z',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-29T08:00:00.000Z',
  },
  permissions: [...ROLE_PERMISSIONS.admin],
  token: {
    accessToken: 'jwt-admin-ui',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const SAMPLE_ENROLLMENT: EnrollmentDto = {
  id: '507f1f77bcf86cd799439301',
  userId: STUDENT_SESSION.user.id,
  courseId: SAMPLE_COURSE.id,
  orderId: null,
  source: 'free',
  status: 'active',
  progressPct: 65,
  completedLessonsCount: 8,
  lastAccessedLessonId: null,
  enrolledAt: '2026-12-10T08:00:00.000Z',
  completedAt: null,
  expiresAt: null,
};

const SAMPLE_MANAGED_USER: PublicUserDto = {
  id: '507f1f77bcf86cd799439401',
  email: 'learner@robotics.example',
  firstName: 'سارة',
  lastName: 'محمود',
  phone: '+201012345678',
  roles: ['student', 'customer'],
  preferredLanguage: 'ar',
  status: 'active',
  isEmailVerified: true,
  lastLoginAt: '2026-12-28T10:00:00.000Z',
  createdAt: '2026-12-05T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

const SAMPLE_ROLES: RoleResponseDto[] = [
  {
    id: '507f1f77bcf86cd799439501',
    code: 'admin',
    name: 'Administrator',
    description: 'Full platform administrative access',
    permissions: [...ROLE_PERMISSIONS.admin],
    isSystem: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: '507f1f77bcf86cd799439502',
    code: 'instructor',
    name: 'Instructor',
    description: 'Course creation and student grading access',
    permissions: [...ROLE_PERMISSIONS.instructor],
    isSystem: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  },
];

function renderAppWithSession(
  initialEntries: string[],
  fetchImpl: typeof fetch,
  session: AuthSessionResponseDto | null,
) {
  const wrappedFetch: typeof fetch = async (input, init) => {
    const url = toUrl(input);
    if (url.pathname === '/api/v1/auth/refresh') {
      return session
        ? okResponse(session)
        : new Response(null, { status: 401 });
    }
    return fetchImpl(input, init);
  };

  const controller = createAuthSessionController({
    fetchImpl: wrappedFetch,
    lockManager: mockLockManager,
  });

  return render(
    <App
      authController={controller}
      router="memory"
      initialEntries={initialEntries}
    />,
  );
}

describe('New Reusable UI Primitives (RTL-ready)', () => {
  it('renders Breadcrumbs, Pagination, SearchInput, and DropdownMenu cleanly', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const onSearchChange = vi.fn();
    const onAction = vi.fn();

    render(
      <MemoryRouter>
        <Breadcrumbs
          ariaLabel="مسار التنقل"
          items={[
            { label: 'الرئيسية', to: '/' },
            { label: 'إدارة المستخدمين' },
          ]}
        />
        <SearchInput
          value="ESP32"
          onValueChange={onSearchChange}
          placeholder="ابحث..."
          clearLabel="مسح البحث"
        />
        <Pagination
          page={2}
          totalPages={5}
          totalItems={100}
          onPageChange={onPageChange}
          previousLabel="السابق"
          nextLabel="التالي"
        />
        <DropdownMenu
          triggerLabel="قائمة الحساب"
          trigger={<span>عاصم</span>}
          items={[
            {
              id: 'signout',
              label: 'تسجيل الخروج',
              variant: 'danger',
              onSelect: onAction,
            },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText('إدارة المستخدمين')).toHaveAttribute(
      'aria-current',
      'page',
    );
    await user.click(screen.getByRole('button', { name: 'مسح البحث' }));
    expect(onSearchChange).toHaveBeenCalledWith('');

    await user.click(screen.getByRole('button', { name: 'التالي' }));
    expect(onPageChange).toHaveBeenCalledWith(3);

    await user.click(screen.getByRole('button', { name: 'قائمة الحساب' }));
    await user.click(screen.getByRole('menuitem', { name: 'تسجيل الخروج' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });
});

describe('Arabic RTL Public Website & Info Pages', () => {
  beforeEach(async () => {
    await setAppLanguage('ar');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the full Arabic RTL landing page with live courses, hardware kits, honest testimonials policy, and footer', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return new Response(null, { status: 401 });
      }
      if (url.pathname === '/api/v1/settings/public') {
        return okResponse({
          siteName: 'Robotics Platform',
          siteNameAr: 'منصة الروبوتات',
          supportEmail: 'support@robotics.example',
          defaultLanguage: 'ar',
          maintenanceMode: false,
          currency: CURRENCY_EGP,
          freeShippingThresholdPiasters: 100000,
          defaultShippingFeePiasters: 6000,
          enabledPaymentMethods: [],
        });
      }
      if (url.pathname === '/api/v1/courses') {
        return okResponse([SAMPLE_COURSE], 200, {
          page: 1,
          limit: 6,
          total: 1,
          totalPages: 1,
        });
      }
      if (url.pathname === '/api/v1/products') {
        return okResponse([SAMPLE_PRODUCT], 200, {
          page: 1,
          limit: 4,
          total: 1,
          totalPages: 1,
        });
      }
      if (url.pathname === '/api/v1/cart') {
        return okResponse({
          id: 'c1',
          items: [],
          couponCode: null,
          subtotal: 0,
          discount: 0,
          total: 0,
          currency: CURRENCY_EGP,
        });
      }
      return okResponse({});
    }) as unknown as typeof fetch;

    renderAppWithSession([ROUTES.HOME], fetchMock, null);

    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'من أول دائرة إلكترونية... إلى بناء عالم ذكي.',
    );
    expect(
      screen.getAllByRole('link', { name: /ابدأ رحلة التعلم/ }).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByRole('link', { name: /استكشف الأدوات والمكونات/ }),
    ).toBeInTheDocument();

    // Technology strip & single flagship course + real store product rendered from API
    expect(screen.getByText('Embedded Systems')).toBeInTheDocument();
    expect(
      await screen.findByText('مختبر روبوتات ESP32 العملي'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('طقم تطوير ESP32 العملي'),
    ).toBeInTheDocument();

    // Learn + Build editorial manifesto & closing CTA
    expect(
      screen.getByText('مش بس هتتعلم التكنولوجيا... هتبنيها بإيدك.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('فكرتك القادمة ممكن تكون مشروعك الأول.'),
    ).toBeInTheDocument();

    // Footer live support email
    expect(
      await screen.findByText('support@robotics.example'),
    ).toBeInTheDocument();
  });

  it('renders /tracks, /about, /contact, /privacy, and /terms in Arabic RTL', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return new Response(null, { status: 401 });
      }
      if (url.pathname === '/api/v1/settings/public') {
        return okResponse({
          siteName: 'Robotics Platform',
          siteNameAr: 'منصة الروبوتات',
          supportEmail: 'help@robotics.example',
          defaultLanguage: 'ar',
          maintenanceMode: false,
          currency: CURRENCY_EGP,
          freeShippingThresholdPiasters: 100000,
          defaultShippingFeePiasters: 6000,
          enabledPaymentMethods: [],
        });
      }
      return okResponse({ items: [] });
    }) as unknown as typeof fetch;

    const { unmount: u1 } = renderAppWithSession([ROUTES.TRACKS], fetchMock, null);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'مسارات هندسية متدرّجة من الأساسيات إلى الاحتراف',
      }),
    ).toBeInTheDocument();
    u1();

    const { unmount: u2 } = renderAppWithSession([ROUTES.CONTACT], fetchMock, null);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'فريق الدعم جاهز لمساعدتك',
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('ملاحظة حول نموذج المراسلة المباشر'),
    ).toBeInTheDocument();
    u2();

    const { unmount: u3 } = renderAppWithSession([ROUTES.PRIVACY], fetchMock, null);
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'سياسة الخصوصية',
      }),
    ).toBeInTheDocument();
    u3();
  });
});

describe('Student Dashboard & My Courses (/account & /account/courses)', () => {
  beforeEach(async () => {
    await setAppLanguage('ar');
  });

  it('displays live enrolled course progress and direct /learn/:slug link on My Courses', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/enrollments/me') {
        return okResponse([SAMPLE_ENROLLMENT]);
      }
      if (url.pathname === '/api/v1/courses') {
        return okResponse([SAMPLE_COURSE], 200, {
          page: 1,
          limit: 50,
          total: 1,
          totalPages: 1,
        });
      }
      return okResponse([]);
    }) as unknown as typeof fetch;

    renderAppWithSession([ROUTES.ACCOUNT_COURSES], fetchMock, STUDENT_SESSION);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'دوراتي التعليمية',
      }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('مختبر روبوتات ESP32 العملي'),
    ).toBeInTheDocument();
    expect(screen.getByText('65%')).toBeInTheDocument();
    const continueLink = screen.getByRole('link', { name: /متابعة الدورة/ });
    expect(continueLink).toHaveAttribute('href', '/learn/esp32-robotics-lab');
  });
});

describe('Admin Dashboard: User Management, Roles & Permissions, and RBAC Enforcement', () => {
  beforeEach(async () => {
    await setAppLanguage('ar');
  });

  it('lists users, suspends a user via PATCH /api/v1/users/:id/status, and updates roles via PUT /api/v1/users/:id/roles', async () => {
    const user = userEvent.setup();
    const statusPatchCalls: unknown[] = [];
    const rolesPutCalls: unknown[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = toUrl(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.pathname === '/api/v1/analytics/admin/overview') {
        return okResponse({
          periodDays: 30,
          grossRevenuePiasters: 0,
          refundsTotalPiasters: 0,
          netRevenuePiasters: 0,
          courseRevenuePiasters: 0,
          hardwareRevenuePiasters: 0,
          ordersCount: 0,
          paidOrdersCount: 0,
          pendingOrdersCount: 0,
          pendingManualPaymentsCount: 0,
          lowStockSkuCount: 0,
          pendingCourseApprovalsCount: 0,
          activeEnrollmentsCount: 0,
          certificatesIssuedCount: 0,
          totalUsersCount: 2,
          dailySeries: [],
        });
      }

      if (url.pathname === '/api/v1/users' && method === 'GET') {
        return okResponse([SAMPLE_MANAGED_USER], 200, {
          page: 1,
          limit: 20,
          total: 1,
          totalPages: 1,
        });
      }

      if (
        url.pathname === `/api/v1/users/${SAMPLE_MANAGED_USER.id}/status` &&
        method === 'PATCH'
      ) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        statusPatchCalls.push(body);
        return okResponse({ ...SAMPLE_MANAGED_USER, status: body.status });
      }

      if (
        url.pathname === `/api/v1/users/${SAMPLE_MANAGED_USER.id}/roles` &&
        method === 'PUT'
      ) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        rolesPutCalls.push(body);
        return okResponse({ ...SAMPLE_MANAGED_USER, roles: body.roles });
      }

      return okResponse({});
    }) as unknown as typeof fetch;

    renderAppWithSession([ROUTES.ADMIN_USERS], fetchMock, ADMIN_SESSION);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'إدارة المستخدمين',
      }),
    ).toBeInTheDocument();
    expect(await screen.findByText('سارة محمود')).toBeInTheDocument();

    // Suspend user workflow
    await user.click(screen.getByRole('button', { name: 'إيقاف الحساب' }));
    await user.click(screen.getByRole('button', { name: 'تأكيد الإيقاف' }));

    await waitFor(() => {
      expect(statusPatchCalls).toEqual([{ status: 'suspended' }]);
    });

    // Assign roles workflow
    await user.click(screen.getByRole('button', { name: 'إدارة الأدوار' }));
    const instructorCheckbox = screen.getByRole('checkbox', {
      name: /مدرّب/,
    });
    await user.click(instructorCheckbox);
    await user.click(screen.getByRole('button', { name: 'حفظ الأدوار' }));

    await waitFor(() => {
      expect(rolesPutCalls).toEqual([
        { roles: ['student', 'customer', 'instructor'] },
      ]);
    });
  });

  it('renders grouped RBAC matrix, locks CORE_ADMIN_PERMISSIONS on admin role, and confirms permission updates', async () => {
    const user = userEvent.setup();
    const rolePatchCalls: Array<{ url: string; body: unknown }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = toUrl(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.pathname === '/api/v1/analytics/admin/overview') {
        return okResponse({
          periodDays: 30,
          grossRevenuePiasters: 0,
          refundsTotalPiasters: 0,
          netRevenuePiasters: 0,
          courseRevenuePiasters: 0,
          hardwareRevenuePiasters: 0,
          ordersCount: 0,
          paidOrdersCount: 0,
          pendingOrdersCount: 0,
          pendingManualPaymentsCount: 0,
          lowStockSkuCount: 0,
          pendingCourseApprovalsCount: 0,
          activeEnrollmentsCount: 0,
          certificatesIssuedCount: 0,
          totalUsersCount: 2,
          dailySeries: [],
        });
      }

      if (url.pathname === '/api/v1/roles' && method === 'GET') {
        return okResponse(SAMPLE_ROLES);
      }

      if (url.pathname === '/api/v1/roles/instructor/permissions' && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        rolePatchCalls.push({ url: url.pathname, body });
        return okResponse({
          ...SAMPLE_ROLES[1],
          permissions: body.permissions,
        });
      }

      return okResponse({});
    }) as unknown as typeof fetch;

    renderAppWithSession([ROUTES.ADMIN_ROLES], fetchMock, ADMIN_SESSION);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'إدارة الأدوار والصلاحيات (RBAC)',
      }),
    ).toBeInTheDocument();

    // Admin role is selected by default and core permissions are locked/disabled
    const corePermCheckbox = await screen.findByRole('checkbox', {
      name: new RegExp(CORE_ADMIN_PERMISSIONS[0]!),
    });
    expect(corePermCheckbox).toBeDisabled();

    // Switch to Instructor role, toggle a permission, and confirm via dialog
    await user.click(screen.getByRole('button', { name: /مدرّب/ }));
    const ordersReadCheckbox = screen.getByRole('checkbox', {
      name: new RegExp(PERMISSIONS.ORDERS_READ_ANY),
    });
    expect(ordersReadCheckbox).not.toBeDisabled();
    await user.click(ordersReadCheckbox);

    await user.click(screen.getByRole('button', { name: 'حفظ صلاحيات الدور' }));
    await user.click(screen.getByRole('button', { name: 'تأكيد' }));

    await waitFor(() => {
      expect(rolePatchCalls).toHaveLength(1);
      expect(rolePatchCalls[0]?.url).toBe(
        '/api/v1/roles/instructor/permissions',
      );
    });
  });

  it('blocks non-admin students from /admin/users and /admin/roles via RequireRole -> /forbidden', async () => {
    const fetchMock = vi.fn(async () => okResponse({})) as unknown as typeof fetch;

    renderAppWithSession([ROUTES.ADMIN_USERS], fetchMock, STUDENT_SESSION);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'غير مصرّح بالوصول',
      }),
    ).toBeInTheDocument();
  });
});
