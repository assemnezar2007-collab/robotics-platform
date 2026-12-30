import { Suspense, lazy } from 'react';
import { Route, Routes } from 'react-router';
import { PERMISSIONS } from '@robotics-platform/shared';
import { Spinner } from '../../components/ui';
import {
  AccountLayout,
  AdminLayout,
  InstructorLayout,
  StorefrontLayout,
} from '../../layouts';
import { ForbiddenPage } from '../../features/storefront/pages/ForbiddenPage';
import { HomePage } from '../../features/storefront/pages/HomePage';
import { NotFoundPage } from '../../features/storefront/pages/NotFoundPage';
import { GuestOnly, RequireAuth, RequireRole } from './guards';
import { ROUTES } from './routes.constants';

// Route-level code splitting for optimal storefront TTI and Lighthouse Performance
const LearningTracksPage = lazy(() =>
  import('../../features/storefront/pages/LearningTracksPage').then((m) => ({
    default: m.LearningTracksPage,
  })),
);
const AboutPage = lazy(() =>
  import('../../features/storefront/pages/AboutPage').then((m) => ({
    default: m.AboutPage,
  })),
);
const ContactPage = lazy(() =>
  import('../../features/storefront/pages/ContactPage').then((m) => ({
    default: m.ContactPage,
  })),
);
const LegalPage = lazy(() =>
  import('../../features/storefront/pages/LegalPage').then((m) => ({
    default: m.LegalPage,
  })),
);
const CourseCatalogPage = lazy(() =>
  import('../../features/courses/pages/CourseCatalogPage').then((m) => ({
    default: m.CourseCatalogPage,
  })),
);
const CourseDetailPage = lazy(() =>
  import('../../features/courses/pages/CourseDetailPage').then((m) => ({
    default: m.CourseDetailPage,
  })),
);
const HardwareStorePage = lazy(() =>
  import('../../features/catalog/pages/HardwareStorePage').then((m) => ({
    default: m.HardwareStorePage,
  })),
);
const ProductDetailPage = lazy(() =>
  import('../../features/catalog/pages/ProductDetailPage').then((m) => ({
    default: m.ProductDetailPage,
  })),
);
const CartPage = lazy(() =>
  import('../../features/commerce/pages/CartPage').then((m) => ({
    default: m.CartPage,
  })),
);
const CheckoutPage = lazy(() =>
  import('../../features/commerce/pages/CheckoutPage').then((m) => ({
    default: m.CheckoutPage,
  })),
);
const OrderDetailPage = lazy(() =>
  import('../../features/commerce/pages/OrderDetailPage').then((m) => ({
    default: m.OrderDetailPage,
  })),
);
const OrdersListPage = lazy(() =>
  import('../../features/commerce/pages/OrdersListPage').then((m) => ({
    default: m.OrdersListPage,
  })),
);
const CertificateVerifyPage = lazy(() =>
  import('../../features/assessments/pages/CertificateVerifyPage').then((m) => ({
    default: m.CertificateVerifyPage,
  })),
);
const MyCertificatesPage = lazy(() =>
  import('../../features/assessments/pages/MyCertificatesPage').then((m) => ({
    default: m.MyCertificatesPage,
  })),
);
const LoginPage = lazy(() =>
  import('../../features/auth/pages/LoginPage').then((m) => ({
    default: m.LoginPage,
  })),
);
const RegisterPage = lazy(() =>
  import('../../features/auth/pages/RegisterPage').then((m) => ({
    default: m.RegisterPage,
  })),
);
const ForgotPasswordPage = lazy(() =>
  import('../../features/auth/pages/ForgotPasswordPage').then((m) => ({
    default: m.ForgotPasswordPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import('../../features/auth/pages/ResetPasswordPage').then((m) => ({
    default: m.ResetPasswordPage,
  })),
);
const VerifyEmailPage = lazy(() =>
  import('../../features/auth/pages/VerifyEmailPage').then((m) => ({
    default: m.VerifyEmailPage,
  })),
);
const CoursePlayerPage = lazy(() =>
  import('../../features/learning/pages/CoursePlayerPage').then((m) => ({
    default: m.CoursePlayerPage,
  })),
);
const AccountOverviewPage = lazy(() =>
  import('../../features/profile/pages/AccountOverviewPage').then((m) => ({
    default: m.AccountOverviewPage,
  })),
);
const MyCoursesPage = lazy(() =>
  import('../../features/profile/pages/MyCoursesPage').then((m) => ({
    default: m.MyCoursesPage,
  })),
);
const ProfilePage = lazy(() =>
  import('../../features/profile/pages/ProfilePage').then((m) => ({
    default: m.ProfilePage,
  })),
);
const AddressesPage = lazy(() =>
  import('../../features/profile/pages/AddressesPage').then((m) => ({
    default: m.AddressesPage,
  })),
);
const SecurityPage = lazy(() =>
  import('../../features/profile/pages/SecurityPage').then((m) => ({
    default: m.SecurityPage,
  })),
);
const InstructorStudioPage = lazy(() =>
  import('../../features/instructor/pages/InstructorStudioPage').then((m) => ({
    default: m.InstructorStudioPage,
  })),
);
const InstructorGradingPage = lazy(() =>
  import('../../features/assessments/pages/InstructorGradingPage').then((m) => ({
    default: m.InstructorGradingPage,
  })),
);
const InstructorAnalyticsPage = lazy(() =>
  import('../../features/instructor/pages/InstructorAnalyticsPage').then((m) => ({
    default: m.InstructorAnalyticsPage,
  })),
);
const AdminOverviewDashboardPage = lazy(() =>
  import('../../features/admin/ops/pages/AdminOverviewDashboardPage').then(
    (m) => ({ default: m.AdminOverviewDashboardPage }),
  ),
);
const AdminUsersPage = lazy(() =>
  import('../../features/admin/ops/pages/AdminUsersPage').then((m) => ({
    default: m.AdminUsersPage,
  })),
);
const AdminRolesPage = lazy(() =>
  import('../../features/admin/ops/pages/AdminRolesPage').then((m) => ({
    default: m.AdminRolesPage,
  })),
);
const AdminCategoriesPage = lazy(() =>
  import('../../features/admin/catalog/pages/AdminCategoriesPage').then((m) => ({
    default: m.AdminCategoriesPage,
  })),
);
const AdminProductsPage = lazy(() =>
  import('../../features/admin/catalog/pages/AdminProductsPage').then((m) => ({
    default: m.AdminProductsPage,
  })),
);
const AdminInventoryPage = lazy(() =>
  import('../../features/admin/inventory/pages/AdminInventoryPage').then((m) => ({
    default: m.AdminInventoryPage,
  })),
);
const AdminCoursesPage = lazy(() =>
  import('../../features/admin/courses/pages/AdminCoursesPage').then((m) => ({
    default: m.AdminCoursesPage,
  })),
);
const AdminOrdersPage = lazy(() =>
  import('../../features/admin/commerce/pages/AdminOrdersPage').then((m) => ({
    default: m.AdminOrdersPage,
  })),
);
const AdminCouponsPage = lazy(() =>
  import('../../features/admin/commerce/pages/AdminCouponsPage').then((m) => ({
    default: m.AdminCouponsPage,
  })),
);
const AdminPaymentsPage = lazy(() =>
  import('../../features/admin/commerce/pages/AdminPaymentsPage').then((m) => ({
    default: m.AdminPaymentsPage,
  })),
);
const AdminReportsPage = lazy(() =>
  import('../../features/admin/ops/pages/AdminReportsPage').then((m) => ({
    default: m.AdminReportsPage,
  })),
);
const AdminSettingsPage = lazy(() =>
  import('../../features/admin/ops/pages/AdminSettingsPage').then((m) => ({
    default: m.AdminSettingsPage,
  })),
);
const AdminAuditLogsPage = lazy(() =>
  import('../../features/admin/ops/pages/AdminAuditLogsPage').then((m) => ({
    default: m.AdminAuditLogsPage,
  })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center p-8">
      <Spinner size="lg" />
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoadingFallback />}>
      <Routes>
        {/* Public Storefront Surface */}
        <Route element={<StorefrontLayout />}>
          <Route path={ROUTES.HOME} element={<HomePage />} />
          <Route path={ROUTES.TRACKS} element={<LearningTracksPage />} />
          <Route path={ROUTES.ABOUT} element={<AboutPage />} />
          <Route path={ROUTES.CONTACT} element={<ContactPage />} />
          <Route path={ROUTES.PRIVACY} element={<LegalPage kind="privacy" />} />
          <Route path={ROUTES.TERMS} element={<LegalPage kind="terms" />} />
          <Route path={ROUTES.COURSES} element={<CourseCatalogPage />} />
          <Route path={ROUTES.COURSE_DETAIL} element={<CourseDetailPage />} />
          <Route path={ROUTES.STORE} element={<HardwareStorePage />} />
          <Route path={ROUTES.STORE_PRODUCT} element={<ProductDetailPage />} />
          <Route path={ROUTES.CART} element={<CartPage />} />
          <Route
            path={ROUTES.CERTIFICATE_VERIFY}
            element={<CertificateVerifyPage />}
          />
          <Route
            path={ROUTES.CERTIFICATE_VERIFY_CODE}
            element={<CertificateVerifyPage />}
          />

          {/* Authenticated storefront checkout & order detail */}
          <Route element={<RequireAuth />}>
            <Route path={ROUTES.CHECKOUT} element={<CheckoutPage />} />
            <Route path={ROUTES.ORDER_DETAIL} element={<OrderDetailPage />} />
          </Route>

          {/* Guest-Only Authentication Pages */}
          <Route element={<GuestOnly />}>
            <Route path={ROUTES.LOGIN} element={<LoginPage />} />
            <Route path={ROUTES.REGISTER} element={<RegisterPage />} />
            <Route
              path={ROUTES.FORGOT_PASSWORD}
              element={<ForgotPasswordPage />}
            />
            <Route
              path={ROUTES.RESET_PASSWORD}
              element={<ResetPasswordPage />}
            />
          </Route>

          {/* Email verification works for both guest and authenticated browsers */}
          <Route path={ROUTES.VERIFY_EMAIL} element={<VerifyEmailPage />} />

          {/* System Status Routes */}
          <Route path={ROUTES.FORBIDDEN} element={<ForbiddenPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        {/* Authenticated Account Portal & Student Course Player */}
        <Route element={<RequireAuth />}>
          <Route path={ROUTES.LEARN_COURSE} element={<CoursePlayerPage />} />
          <Route path={ROUTES.ACCOUNT} element={<AccountLayout />}>
            <Route index element={<AccountOverviewPage />} />
            <Route path="courses" element={<MyCoursesPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="addresses" element={<AddressesPage />} />
            <Route path="orders" element={<OrdersListPage />} />
            <Route path="certificates" element={<MyCertificatesPage />} />
            <Route path="security" element={<SecurityPage />} />
          </Route>
        </Route>

        {/* Instructor Studio (UX Permission Guard) */}
        <Route
          element={
            <RequireRole
              requiredPermissions={[
                PERMISSIONS.COURSES_CREATE,
                PERMISSIONS.COURSES_UPDATE_OWN,
                PERMISSIONS.COURSES_UPDATE_ANY,
              ]}
            />
          }
        >
          <Route path={ROUTES.INSTRUCTOR} element={<InstructorLayout />}>
            <Route index element={<InstructorStudioPage />} />
            <Route path="grading" element={<InstructorGradingPage />} />
            <Route path="analytics" element={<InstructorAnalyticsPage />} />
          </Route>
        </Route>

        {/* Unified Admin Console (UX Permission Guard) */}
        <Route
          element={
            <RequireRole
              requiredPermissions={[
                PERMISSIONS.USERS_READ_ANY,
                PERMISSIONS.ROLES_READ_ANY,
                PERMISSIONS.AUDIT_READ_ANY,
                PERMISSIONS.SETTINGS_READ_ANY,
                PERMISSIONS.PRODUCTS_MANAGE_ANY,
                PERMISSIONS.INVENTORY_READ_ANY,
                PERMISSIONS.COURSES_PUBLISH,
                PERMISSIONS.ENROLLMENTS_READ_ANY,
                PERMISSIONS.ORDERS_READ_ANY,
                PERMISSIONS.ORDERS_UPDATE_ANY,
                PERMISSIONS.PAYMENTS_MANUAL_VERIFY,
                PERMISSIONS.PAYMENTS_READ_ANY,
              ]}
            />
          }
        >
          <Route path={ROUTES.ADMIN} element={<AdminLayout />}>
            <Route index element={<AdminOverviewDashboardPage />} />
            <Route
              element={
                <RequireRole requiredPermissions={[PERMISSIONS.USERS_READ_ANY]} />
              }
            >
              <Route path="users" element={<AdminUsersPage />} />
            </Route>
            <Route
              element={
                <RequireRole requiredPermissions={[PERMISSIONS.ROLES_READ_ANY]} />
              }
            >
              <Route path="roles" element={<AdminRolesPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[PERMISSIONS.PRODUCTS_MANAGE_ANY]}
                />
              }
            >
              <Route path="categories" element={<AdminCategoriesPage />} />
              <Route path="products" element={<AdminProductsPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[PERMISSIONS.INVENTORY_READ_ANY]}
                />
              }
            >
              <Route path="inventory" element={<AdminInventoryPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[PERMISSIONS.COURSES_PUBLISH]}
                />
              }
            >
              <Route path="courses" element={<AdminCoursesPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[PERMISSIONS.ORDERS_READ_ANY]}
                />
              }
            >
              <Route path="orders" element={<AdminOrdersPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[PERMISSIONS.ORDERS_UPDATE_ANY]}
                />
              }
            >
              <Route path="coupons" element={<AdminCouponsPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[
                    PERMISSIONS.PAYMENTS_MANUAL_VERIFY,
                    PERMISSIONS.PAYMENTS_READ_ANY,
                  ]}
                />
              }
            >
              <Route path="payments" element={<AdminPaymentsPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[
                    PERMISSIONS.AUDIT_READ_ANY,
                    PERMISSIONS.ORDERS_READ_ANY,
                    PERMISSIONS.INVENTORY_READ_ANY,
                    PERMISSIONS.ENROLLMENTS_READ_ANY,
                    PERMISSIONS.COURSES_PUBLISH,
                  ]}
                />
              }
            >
              <Route path="reports" element={<AdminReportsPage />} />
            </Route>
            <Route
              element={
                <RequireRole
                  requiredPermissions={[PERMISSIONS.SETTINGS_READ_ANY]}
                />
              }
            >
              <Route path="settings" element={<AdminSettingsPage />} />
            </Route>
            <Route
              element={
                <RequireRole requiredPermissions={[PERMISSIONS.AUDIT_READ_ANY]} />
              }
            >
              <Route path="audit-logs" element={<AdminAuditLogsPage />} />
            </Route>
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
