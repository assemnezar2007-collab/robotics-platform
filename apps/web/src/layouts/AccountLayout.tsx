import { useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Cpu,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  User,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth';
import {
  Badge,
  Breadcrumbs,
  Button,
  LanguageSwitcher,
  useToast,
  type BreadcrumbItem,
} from '../components/ui';
import { cn } from '../lib/cn';
import { ROUTES } from '../app/router/routes.constants';

function sidebarLinkClasses({ isActive }: { isActive: boolean }): string {
  return cn(
    'flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
    isActive
      ? 'bg-brand-50 text-brand-700'
      : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
  );
}

export function AccountLayout() {
  const { t } = useTranslation([
    'common',
    'navigation',
    'account',
    'auth',
    'commerce',
    'assessments',
  ]);
  const { user, logout } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [signingOut, setSigningOut] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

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
    { label: t('navigation:breadcrumbs.account'), to: ROUTES.ACCOUNT },
  ];

  const pathMap: Record<string, string> = {
    [ROUTES.ACCOUNT_COURSES]: t('navigation:breadcrumbs.myCourses'),
    [ROUTES.ACCOUNT_ORDERS]: t('navigation:breadcrumbs.myOrders'),
    [ROUTES.ACCOUNT_CERTIFICATES]: t('navigation:breadcrumbs.myCertificates'),
    [ROUTES.ACCOUNT_PROFILE]: t('navigation:breadcrumbs.profile'),
    [ROUTES.ACCOUNT_ADDRESSES]: t('navigation:breadcrumbs.addresses'),
    [ROUTES.ACCOUNT_SECURITY]: t('navigation:breadcrumbs.security'),
  };
  const currentLeaf = pathMap[location.pathname];
  if (currentLeaf) {
    breadcrumbItems.push({ label: currentLeaf });
  } else {
    breadcrumbItems.push({ label: t('navigation:breadcrumbs.overview') });
  }

  const navContent = (
    <nav
      aria-label={t('navigation:account.sidebarLabel')}
      className="flex flex-col gap-1 rounded-2xl border border-border bg-surface-elevated p-2 shadow-xs"
    >
      <NavLink
        to={ROUTES.ACCOUNT}
        end
        className={sidebarLinkClasses}
        onClick={() => setMobileNavOpen(false)}
      >
        <LayoutDashboard aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('navigation:account.overview')}</span>
      </NavLink>
      <NavLink
        to={ROUTES.ACCOUNT_COURSES}
        className={sidebarLinkClasses}
        onClick={() => setMobileNavOpen(false)}
      >
        <BookOpen aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('navigation:account.myCourses')}</span>
      </NavLink>
      <NavLink
        to={ROUTES.ACCOUNT_ORDERS}
        className={sidebarLinkClasses}
        onClick={() => setMobileNavOpen(false)}
      >
        <Package aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('commerce:orders.myOrdersTitle')}</span>
      </NavLink>
      <NavLink
        to={ROUTES.ACCOUNT_CERTIFICATES}
        className={sidebarLinkClasses}
        onClick={() => setMobileNavOpen(false)}
      >
        <Award aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('assessments:certificates.navLabel')}</span>
      </NavLink>
      <NavLink
        to={ROUTES.ACCOUNT_PROFILE}
        className={sidebarLinkClasses}
        onClick={() => setMobileNavOpen(false)}
      >
        <User aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('navigation:account.profile')}</span>
      </NavLink>
      <NavLink
        to={ROUTES.ACCOUNT_ADDRESSES}
        className={sidebarLinkClasses}
        onClick={() => setMobileNavOpen(false)}
      >
        <MapPin aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('navigation:account.addresses')}</span>
      </NavLink>
      <NavLink
        to={ROUTES.ACCOUNT_SECURITY}
        className={sidebarLinkClasses}
        onClick={() => setMobileNavOpen(false)}
      >
        <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{t('navigation:account.security')}</span>
      </NavLink>
    </nav>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-surface text-ink">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t('common:a11y.skipToContent')}
      </a>

      <header className="sticky top-0 z-30 border-b border-border bg-surface-elevated/95 backdrop-blur">
        <div className="rp-container flex h-16 items-center justify-between gap-4">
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
            <Link
              to={ROUTES.HOME}
              className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              <span
                aria-hidden="true"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white"
              >
                <Cpu className="h-5 w-5" />
              </span>
              <span className="truncate text-base font-extrabold text-ink">
                {t('navigation:main.account')}
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to={ROUTES.HOME}
              className="hidden items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink sm:inline-flex"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
              <span>{t('navigation:main.backToStorefront')}</span>
            </Link>
            <LanguageSwitcher />
            <Button
              variant="outline"
              size="sm"
              loading={signingOut}
              startIcon={<LogOut className="h-4 w-4" />}
              onClick={() => void handleLogout()}
            >
              {t('navigation:auth.logout')}
            </Button>
          </div>
        </div>

        {mobileNavOpen ? (
          <div className="border-t border-border bg-surface-elevated p-4 lg:hidden">
            {navContent}
          </div>
        ) : null}
      </header>

      <div className="rp-container flex-1 py-6 sm:py-8">
        <div className="mb-5">
          <Breadcrumbs
            items={breadcrumbItems}
            ariaLabel={t('navigation:breadcrumbs.label')}
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
          <aside className="hidden space-y-4 lg:block">
            {user && (
              <div className="rounded-2xl border border-border bg-surface-elevated p-4 text-start shadow-xs">
                <p className="truncate text-sm font-bold text-ink">
                  {user.firstName} {user.lastName}
                </p>
                <p dir="ltr" className="truncate text-xs text-ink-muted">
                  {user.email}
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {user.roles.map((role) => (
                    <Badge key={role} variant="brand" size="sm">
                      {t(`account:roles.${role}`)}
                    </Badge>
                  ))}
                </div>
              </div>
            )}

            {navContent}
          </aside>

          <main id="main-content" className="min-w-0">
            <div key={location.pathname} className="rp-page-enter">
              <Outlet />
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
