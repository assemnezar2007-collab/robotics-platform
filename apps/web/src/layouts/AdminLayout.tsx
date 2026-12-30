import { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  CreditCard,
  FileBarChart2,
  FolderTree,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  ScrollText,
  Settings,
  Shield,
  ShoppingBag,
  Tag,
  User,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS } from '@robotics-platform/shared';
import { useAuth } from '../auth';
import {
  Breadcrumbs,
  Button,
  DropdownMenu,
  LanguageSwitcher,
  useToast,
  type BreadcrumbItem,
  type DropdownMenuItem,
} from '../components/ui';
import { cn } from '../lib/cn';
import { ROUTES } from '../app/router/routes.constants';
import { useAdminOverviewAnalyticsQuery } from '../features/admin/ops/hooks/use-admin-ops';

function controlCenterNavClasses({ isActive }: { isActive: boolean }): string {
  return cn(
    'flex items-center gap-2.5 rounded-lg border-s-2 px-3 py-2 text-sm font-semibold transition-all',
    isActive
      ? 'border-brand-500 bg-brand-500/15 text-brand-400'
      : 'border-transparent text-stone-300 hover:bg-stone-800/80 hover:text-white',
  );
}

export function AdminLayout() {
  const { t } = useTranslation([
    'common',
    'navigation',
    'auth',
    'catalog',
    'lms',
    'commerce',
    'adminOps',
  ]);
  const { user, logout, hasPermission, hasAnyPermission } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const canReadUsers = hasPermission(PERMISSIONS.USERS_READ_ANY);
  const canReadRoles = hasPermission(PERMISSIONS.ROLES_READ_ANY);
  const canManageCatalog = hasPermission(PERMISSIONS.PRODUCTS_MANAGE_ANY);
  const canReadInventory = hasPermission(PERMISSIONS.INVENTORY_READ_ANY);
  const canPublishCourses = hasPermission(PERMISSIONS.COURSES_PUBLISH);
  const canReadOrders = hasPermission(PERMISSIONS.ORDERS_READ_ANY);
  const canManageCoupons = hasPermission(PERMISSIONS.ORDERS_UPDATE_ANY);
  const canVerifyManualPayments = hasAnyPermission([
    PERMISSIONS.PAYMENTS_MANUAL_VERIFY,
    PERMISSIONS.PAYMENTS_READ_ANY,
  ]);
  const canViewReports = hasAnyPermission([
    PERMISSIONS.AUDIT_READ_ANY,
    PERMISSIONS.ORDERS_READ_ANY,
    PERMISSIONS.INVENTORY_READ_ANY,
    PERMISSIONS.ENROLLMENTS_READ_ANY,
    PERMISSIONS.COURSES_PUBLISH,
  ]);
  const canViewSettings = hasPermission(PERMISSIONS.SETTINGS_READ_ANY);
  const canViewAuditLogs = hasPermission(PERMISSIONS.AUDIT_READ_ANY);

  const alertsQuery = useAdminOverviewAnalyticsQuery(30, canViewAuditLogs);
  const pendingAlertsCount = alertsQuery.data
    ? alertsQuery.data.pendingManualPaymentsCount +
      alertsQuery.data.lowStockSkuCount +
      alertsQuery.data.pendingCourseApprovalsCount
    : 0;

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      notify({
        variant: 'info',
        title: t('auth:logout.success'),
      });
      navigate(ROUTES.HOME, { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const breadcrumbItems: BreadcrumbItem[] = [
    { label: t('navigation:breadcrumbs.admin'), to: ROUTES.ADMIN },
  ];

  const routeLabels: Record<string, string> = {
    [ROUTES.ADMIN_USERS]: t('navigation:breadcrumbs.users'),
    [ROUTES.ADMIN_ROLES]: t('navigation:breadcrumbs.roles'),
    [ROUTES.ADMIN_CATEGORIES]: t('catalog:admin.nav.categories'),
    [ROUTES.ADMIN_PRODUCTS]: t('navigation:breadcrumbs.products'),
    [ROUTES.ADMIN_INVENTORY]: t('navigation:breadcrumbs.inventory'),
    [ROUTES.ADMIN_COURSES]: t('navigation:breadcrumbs.courses'),
    [ROUTES.ADMIN_ORDERS]: t('navigation:breadcrumbs.orders'),
    [ROUTES.ADMIN_PAYMENTS]: t('navigation:breadcrumbs.payments'),
    [ROUTES.ADMIN_COUPONS]: t('navigation:breadcrumbs.coupons'),
    [ROUTES.ADMIN_REPORTS]: t('navigation:breadcrumbs.reports'),
    [ROUTES.ADMIN_SETTINGS]: t('navigation:breadcrumbs.settings'),
    [ROUTES.ADMIN_AUDIT_LOGS]: t('navigation:breadcrumbs.auditLogs'),
  };
  const currentLeaf = routeLabels[location.pathname];
  if (currentLeaf) {
    breadcrumbItems.push({ label: currentLeaf });
  } else {
    breadcrumbItems.push({ label: t('navigation:breadcrumbs.overview') });
  }

  const profileMenuItems: DropdownMenuItem[] = [
    {
      id: 'account-profile',
      label: t('navigation:account.profile'),
      to: ROUTES.ACCOUNT_PROFILE,
      icon: <User className="h-4 w-4" />,
    },
    {
      id: 'account-security',
      label: t('navigation:account.security'),
      to: ROUTES.ACCOUNT_SECURITY,
      icon: <KeyRound className="h-4 w-4" />,
    },
    {
      id: 'back-storefront',
      label: t('navigation:main.backToStorefront'),
      to: ROUTES.HOME,
      icon: <ArrowLeft className="h-4 w-4 rtl:rotate-180" />,
      dividerBefore: true,
    },
    {
      id: 'logout',
      label: t('navigation:auth.logout'),
      icon: <LogOut className="h-4 w-4" />,
      variant: 'danger',
      dividerBefore: true,
      disabled: signingOut,
      onSelect: () => void handleLogout(),
    },
  ];

  const closeMobile = () => setMobileNavOpen(false);

  const sidebarNav = (
    <nav
      aria-label={t('navigation:shells.adminTitle')}
      className="flex flex-col gap-5 text-start"
    >
      {/* Overview */}
      <div className="space-y-1">
        <p className="px-3 font-mono text-[10px] font-bold uppercase tracking-widest text-stone-500">
          {t('adminOps:navGroups.overview')}
        </p>
        <NavLink
          to={ROUTES.ADMIN}
          end
          className={controlCenterNavClasses}
          onClick={closeMobile}
        >
          <LayoutDashboard aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{t('catalog:admin.nav.overview')}</span>
        </NavLink>
      </div>

      {/* Identity & Access */}
      {(canReadUsers || canReadRoles) && (
        <div className="space-y-1 border-t border-stone-800/90 pt-4">
          <p className="px-3 font-mono text-[10px] font-bold uppercase tracking-widest text-stone-500">
            {t('adminOps:navGroups.identity')}
          </p>
          {canReadUsers && (
            <NavLink
              to={ROUTES.ADMIN_USERS}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <Users aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('adminOps:nav.users')}</span>
            </NavLink>
          )}
          {canReadRoles && (
            <NavLink
              to={ROUTES.ADMIN_ROLES}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <Shield aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('adminOps:nav.roles')}</span>
            </NavLink>
          )}
        </div>
      )}

      {/* LMS */}
      {canPublishCourses && (
        <div className="space-y-1 border-t border-stone-800/90 pt-4">
          <p className="px-3 font-mono text-[10px] font-bold uppercase tracking-widest text-stone-500">
            {t('adminOps:navGroups.lms')}
          </p>
          <NavLink
            to={ROUTES.ADMIN_COURSES}
            className={controlCenterNavClasses}
            onClick={closeMobile}
          >
            <GraduationCap aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{t('lms:adminCourses.title')}</span>
          </NavLink>
        </div>
      )}

      {/* Store & Orders */}
      {(canManageCatalog ||
        canReadInventory ||
        canReadOrders ||
        canManageCoupons ||
        canVerifyManualPayments) && (
        <div className="space-y-1 border-t border-stone-800/90 pt-4">
          <p className="px-3 font-mono text-[10px] font-bold uppercase tracking-widest text-stone-500">
            {t('adminOps:navGroups.commerce')}
          </p>
          {canManageCatalog && (
            <>
              <NavLink
                to={ROUTES.ADMIN_CATEGORIES}
                className={controlCenterNavClasses}
                onClick={closeMobile}
              >
                <FolderTree aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>{t('catalog:admin.nav.categories')}</span>
              </NavLink>
              <NavLink
                to={ROUTES.ADMIN_PRODUCTS}
                className={controlCenterNavClasses}
                onClick={closeMobile}
              >
                <Package aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>{t('catalog:admin.nav.products')}</span>
              </NavLink>
            </>
          )}
          {canReadInventory && (
            <NavLink
              to={ROUTES.ADMIN_INVENTORY}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <Warehouse aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('catalog:admin.nav.inventory')}</span>
            </NavLink>
          )}
          {canReadOrders && (
            <NavLink
              to={ROUTES.ADMIN_ORDERS}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <ShoppingBag aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('commerce:admin.ordersNav')}</span>
            </NavLink>
          )}
          {canManageCoupons && (
            <NavLink
              to={ROUTES.ADMIN_COUPONS}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <Tag aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('commerce:admin.couponsNav')}</span>
            </NavLink>
          )}
          {canVerifyManualPayments && (
            <NavLink
              to={ROUTES.ADMIN_PAYMENTS}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <CreditCard aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('commerce:admin.paymentsNav')}</span>
            </NavLink>
          )}
        </div>
      )}

      {/* Operations */}
      {(canViewReports || canViewSettings || canViewAuditLogs) && (
        <div className="space-y-1 border-t border-stone-800/90 pt-4">
          <p className="px-3 font-mono text-[10px] font-bold uppercase tracking-widest text-stone-500">
            {t('adminOps:navGroups.operations')}
          </p>
          {canViewReports && (
            <NavLink
              to={ROUTES.ADMIN_REPORTS}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <FileBarChart2 aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('adminOps:nav.reports')}</span>
            </NavLink>
          )}
          {canViewSettings && (
            <NavLink
              to={ROUTES.ADMIN_SETTINGS}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <Settings aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('adminOps:nav.settings')}</span>
            </NavLink>
          )}
          {canViewAuditLogs && (
            <NavLink
              to={ROUTES.ADMIN_AUDIT_LOGS}
              className={controlCenterNavClasses}
              onClick={closeMobile}
            >
              <ScrollText aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t('adminOps:nav.auditLogs')}</span>
            </NavLink>
          )}
        </div>
      )}
    </nav>
  );

  return (
    <div className="flex min-h-dvh bg-[#F6F5F3] text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t('common:a11y.skipToContent')}
      </a>

      {/* Dark Charcoal Control-Center Sidebar (Desktop Rail) */}
      <aside className="hidden lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-e lg:border-stone-800 bg-surface-dark text-stone-200">
        <div className="flex h-16 items-center gap-3 border-b border-stone-800 px-5">
          <span
            aria-hidden="true"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-600 text-white shadow-sm"
          >
            <Shield className="h-5 w-5" />
          </span>
          <div className="min-w-0 text-start">
            <p className="rp-display truncate text-sm font-black text-white">
              {t('navigation:shells.adminTitle')}
            </p>
            <p
              dir="ltr"
              className="font-mono text-[10px] font-bold uppercase tracking-widest text-brand-400"
            >
              CONTROL CENTER
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-5">{sidebarNav}</div>

        <div className="border-t border-stone-800 p-4">
          <Link
            to={ROUTES.HOME}
            className="flex items-center justify-center gap-2 rounded-xl border border-stone-700 bg-stone-900/70 px-3 py-2 text-xs font-bold text-stone-300 transition-colors hover:border-brand-500/60 hover:text-white"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{t('navigation:main.backToStorefront')}</span>
          </Link>
        </div>
      </aside>

      {/* Main Control-Center Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-surface-elevated/95 backdrop-blur">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <Button
                variant="ghost"
                size="sm"
                className="lg:hidden"
                aria-expanded={mobileNavOpen}
                aria-label={
                  mobileNavOpen
                    ? t('navigation:main.closeMenu')
                    : t('navigation:main.openMenu')
                }
                onClick={() => setMobileNavOpen((prev) => !prev)}
              >
                {mobileNavOpen ? (
                  <X aria-hidden="true" className="h-5 w-5" />
                ) : (
                  <Menu aria-hidden="true" className="h-5 w-5" />
                )}
              </Button>

              <Breadcrumbs
                items={breadcrumbItems}
                ariaLabel={t('navigation:breadcrumbs.label')}
              />
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {canViewAuditLogs ? (
                <Link
                  to={ROUTES.ADMIN}
                  title={
                    pendingAlertsCount > 0
                      ? t('adminOps:alertsBar.pendingSummary', {
                          count: pendingAlertsCount,
                        })
                      : t('adminOps:alertsBar.allClear')
                  }
                  aria-label={t('adminOps:alertsBar.label')}
                  className="relative inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-semibold text-ink-secondary transition-colors hover:border-brand-400 hover:text-ink"
                >
                  <Bell aria-hidden="true" className="h-4 w-4 text-brand-600" />
                  {pendingAlertsCount > 0 ? (
                    <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand-600 px-1.5 font-mono text-[11px] font-bold text-white">
                      {pendingAlertsCount}
                    </span>
                  ) : null}
                </Link>
              ) : null}

              <LanguageSwitcher />

              {user ? (
                <DropdownMenu
                  triggerLabel={t('navigation:main.profileMenu')}
                  triggerClassName="border border-border bg-surface px-2.5 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle"
                  trigger={
                    <>
                      <span
                        aria-hidden="true"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-surface-dark text-xs font-bold text-brand-400"
                      >
                        {user.firstName.charAt(0)}
                      </span>
                      <span className="hidden max-w-28 truncate sm:inline">
                        {user.firstName}
                      </span>
                      <ChevronDown
                        aria-hidden="true"
                        className="h-3.5 w-3.5 text-ink-muted"
                      />
                    </>
                  }
                  header={
                    <div className="text-start">
                      <p className="truncate text-sm font-bold text-ink">
                        {user.firstName} {user.lastName}
                      </p>
                      <p dir="ltr" className="truncate text-xs text-ink-muted">
                        {user.email}
                      </p>
                    </div>
                  }
                  items={profileMenuItems}
                />
              ) : null}
            </div>
          </div>

          {/* Mobile Dark Control-Center Drawer */}
          {mobileNavOpen ? (
            <div className="border-t border-stone-800 bg-surface-dark p-4 text-stone-200 lg:hidden">
              {sidebarNav}
            </div>
          ) : null}
        </header>

        <main id="main-content" className="flex-1 p-4 sm:p-6 lg:p-8">
          <div key={location.pathname} className="rp-page-enter mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
