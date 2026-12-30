import { useState } from 'react';
import {
  Award,
  BookOpen,
  ChevronDown,
  Cpu,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Package,
  Shield,
  ShoppingCart,
  User,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS } from '@robotics-platform/shared';
import { useAuth } from '../auth';
import {
  Button,
  DropdownMenu,
  LanguageSwitcher,
  ScrollProgressBar,
  useToast,
  type DropdownMenuItem,
} from '../components/ui';
import { cn } from '../lib/cn';
import { ROUTES } from '../app/router/routes.constants';
import { CartDrawer } from '../features/commerce/components/CartDrawer';
import { useCartQuery } from '../features/commerce/hooks/use-commerce';
import { usePublicSettingsQuery } from '../features/admin/ops/hooks/use-admin-ops';

function navLinkClasses({ isActive }: { isActive: boolean }): string {
  return cn(
    'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors whitespace-nowrap',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600',
    isActive
      ? 'bg-brand-50 text-brand-700'
      : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
  );
}

export function StorefrontLayout() {
  const { t } = useTranslation([
    'common',
    'navigation',
    'auth',
    'commerce',
    'assessments',
  ]);
  const { isAuthenticated, user, hasAnyPermission, logout } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const cartQuery = useCartQuery();
  const publicSettingsQuery = usePublicSettingsQuery();
  const supportEmail = publicSettingsQuery.data?.supportEmail ?? null;

  const cartCount = (cartQuery.data?.items ?? []).reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  const canAccessInstructor =
    isAuthenticated &&
    hasAnyPermission([
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY,
    ]);

  const canAccessAdmin =
    isAuthenticated &&
    hasAnyPermission([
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
    ]);

  const handleLogout = async () => {
    setSigningOut(true);
    try {
      await logout();
      notify({
        variant: 'info',
        title: t('auth:logout.success'),
      });
      setMobileMenuOpen(false);
      navigate(ROUTES.HOME, { replace: true });
    } finally {
      setSigningOut(false);
    }
  };

  const userMenuItems: DropdownMenuItem[] = [
    {
      id: 'account-overview',
      label: t('navigation:account.overview'),
      to: ROUTES.ACCOUNT,
      icon: <LayoutDashboard className="h-4 w-4" />,
    },
    {
      id: 'account-courses',
      label: t('navigation:account.myCourses'),
      to: ROUTES.ACCOUNT_COURSES,
      icon: <BookOpen className="h-4 w-4" />,
    },
    {
      id: 'account-orders',
      label: t('commerce:orders.myOrdersTitle'),
      to: ROUTES.ACCOUNT_ORDERS,
      icon: <Package className="h-4 w-4" />,
    },
    {
      id: 'account-certificates',
      label: t('assessments:certificates.navLabel'),
      to: ROUTES.ACCOUNT_CERTIFICATES,
      icon: <Award className="h-4 w-4" />,
    },
    {
      id: 'account-profile',
      label: t('navigation:account.profile'),
      to: ROUTES.ACCOUNT_PROFILE,
      icon: <User className="h-4 w-4" />,
    },
    ...(canAccessInstructor
      ? [
          {
            id: 'instructor-studio',
            label: t('navigation:main.instructorStudio'),
            to: ROUTES.INSTRUCTOR,
            icon: <GraduationCap className="h-4 w-4" />,
            dividerBefore: true,
          },
        ]
      : []),
    ...(canAccessAdmin
      ? [
          {
            id: 'admin-console',
            label: t('navigation:main.adminConsole'),
            to: ROUTES.ADMIN,
            icon: <Shield className="h-4 w-4" />,
            dividerBefore: !canAccessInstructor,
          },
        ]
      : []),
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

  const primaryLinks = [
    { to: ROUTES.HOME, label: t('navigation:main.home'), end: true },
    { to: ROUTES.COURSES, label: t('navigation:main.courses'), end: false },
    { to: ROUTES.STORE, label: t('navigation:main.store'), end: false },
    { to: ROUTES.TRACKS, label: t('navigation:main.tracks'), end: false },
  ];

  return (
    <div className="flex min-h-dvh flex-col bg-surface text-ink">
      <ScrollProgressBar />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-lg focus:bg-brand-600 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        {t('common:a11y.skipToContent')}
      </a>

      <header className="sticky top-0 z-30 border-b border-border bg-surface-elevated/95 backdrop-blur">
        <div className="rp-container flex h-16 items-center justify-between gap-3">
          <div className="flex items-center gap-5 min-w-0">
            <Link
              to={ROUTES.HOME}
              className="flex items-center gap-2.5 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
            >
              <span
                aria-hidden="true"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-xs"
              >
                <Cpu className="h-5 w-5" />
              </span>
              <div className="min-w-0 text-start">
                <p className="truncate text-base font-extrabold tracking-tight text-ink">
                  {t('common:brand.name')}
                </p>
                <p className="hidden truncate text-[11px] text-ink-muted 2xl:block">
                  {t('common:brand.subtitle')}
                </p>
              </div>
            </Link>

            <nav
              aria-label={t('common:a11y.mainNavigation')}
              className="hidden items-center gap-0.5 xl:flex"
            >
              {primaryLinks.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={navLinkClasses}
                >
                  {item.label}
                </NavLink>
              ))}
              {canAccessInstructor && (
                <NavLink to={ROUTES.INSTRUCTOR} className={navLinkClasses}>
                  <GraduationCap aria-hidden="true" className="h-4 w-4 text-brand-600" />
                  <span>{t('navigation:main.instructorStudio')}</span>
                </NavLink>
              )}
              {canAccessAdmin && (
                <NavLink to={ROUTES.ADMIN} className={navLinkClasses}>
                  <Shield aria-hidden="true" className="h-4 w-4 text-brand-600" />
                  <span>{t('navigation:main.adminConsole')}</span>
                </NavLink>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('commerce:cart.openCart')}
              onClick={() => setCartOpen(true)}
              className="relative"
            >
              <ShoppingCart aria-hidden="true" className="h-4 w-4" />
              {cartCount > 0 && (
                <span className="ms-1 inline-flex min-w-5 items-center justify-center rounded-full bg-brand-500 px-1.5 text-[11px] font-bold text-white">
                  {cartCount}
                </span>
              )}
            </Button>
            <LanguageSwitcher />

            <div className="hidden items-center gap-2 md:flex">
              {isAuthenticated && user ? (
                <DropdownMenu
                  triggerLabel={t('navigation:main.profileMenu')}
                  triggerClassName="border border-border bg-surface-elevated px-2.5 py-1.5 text-sm font-semibold text-ink hover:bg-surface-subtle"
                  trigger={
                    <>
                      <span
                        aria-hidden="true"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700"
                      >
                        {user.firstName.charAt(0)}
                      </span>
                      <span className="max-w-28 truncate">
                        {user.firstName} {user.lastName}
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
                      <p className="truncate text-xs text-ink-muted">
                        {user.email}
                      </p>
                    </div>
                  }
                  items={userMenuItems}
                />
              ) : (
                <>
                  <Link
                    to={ROUTES.LOGIN}
                    className="inline-flex h-9 items-center justify-center rounded-lg px-3 text-sm font-semibold text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink whitespace-nowrap"
                  >
                    {t('navigation:auth.login')}
                  </Link>
                  <Link
                    to={ROUTES.REGISTER}
                    className="inline-flex h-9 items-center justify-center rounded-lg bg-brand-500 px-3.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-brand-600 whitespace-nowrap"
                  >
                    {t('navigation:auth.register')}
                  </Link>
                </>
              )}
            </div>

            <Button
              variant="ghost"
              size="sm"
              className="xl:hidden"
              aria-expanded={mobileMenuOpen}
              aria-controls="storefront-mobile-nav"
              aria-label={
                mobileMenuOpen
                  ? t('navigation:main.closeMenu')
                  : t('navigation:main.openMenu')
              }
              onClick={() => setMobileMenuOpen((prev) => !prev)}
            >
              {mobileMenuOpen ? (
                <X aria-hidden="true" className="h-5 w-5" />
              ) : (
                <Menu aria-hidden="true" className="h-5 w-5" />
              )}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div
            id="storefront-mobile-nav"
            className="border-t border-border bg-surface-elevated px-4 py-4 xl:hidden"
          >
            <nav
              aria-label={t('common:a11y.mainNavigation')}
              className="flex flex-col gap-1"
            >
              {primaryLinks.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={navLinkClasses}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {item.label}
                </NavLink>
              ))}
              {isAuthenticated && (
                <>
                  <NavLink
                    to={ROUTES.ACCOUNT}
                    className={navLinkClasses}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    {t('navigation:main.account')}
                  </NavLink>
                  <NavLink
                    to={ROUTES.ACCOUNT_COURSES}
                    className={navLinkClasses}
                    onClick={() => setMobileMenuOpen(false)}
                  >
                    {t('navigation:account.myCourses')}
                  </NavLink>
                </>
              )}
              {canAccessInstructor && (
                <NavLink
                  to={ROUTES.INSTRUCTOR}
                  className={navLinkClasses}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {t('navigation:main.instructorStudio')}
                </NavLink>
              )}
              {canAccessAdmin && (
                <NavLink
                  to={ROUTES.ADMIN}
                  className={navLinkClasses}
                  onClick={() => setMobileMenuOpen(false)}
                >
                  {t('navigation:main.adminConsole')}
                </NavLink>
              )}
            </nav>

            <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
              {isAuthenticated ? (
                <Button
                  variant="outline"
                  fullWidth
                  loading={signingOut}
                  startIcon={<LogOut className="h-4 w-4" />}
                  onClick={() => void handleLogout()}
                >
                  {t('navigation:auth.logout')}
                </Button>
              ) : (
                <>
                  <Link
                    to={ROUTES.LOGIN}
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex h-10 items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-4 text-sm font-semibold text-ink hover:bg-surface-subtle"
                  >
                    {t('navigation:auth.login')}
                  </Link>
                  <Link
                    to={ROUTES.REGISTER}
                    onClick={() => setMobileMenuOpen(false)}
                    className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-500 px-4 text-sm font-semibold text-white hover:bg-brand-600"
                  >
                    {t('navigation:auth.register')}
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main id="main-content" className="flex-1">
        <div key={location.pathname} className="rp-page-enter">
          <Outlet />
        </div>
      </main>

      <footer className="border-t-2 border-brand-600 bg-surface-dark pt-14 pb-8 text-start text-stone-300">
        <div className="rp-container space-y-10">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {/* Brand column */}
            <div className="space-y-3.5">
              <Link to={ROUTES.HOME} className="inline-flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600 text-white"
                >
                  <Cpu className="h-5 w-5" />
                </span>
                <span className="rp-display text-base font-black text-white">
                  {t('common:brand.name')}
                </span>
              </Link>
              <p className="text-sm leading-relaxed text-stone-400">
                {t('navigation:footer.description')}
              </p>
              <p dir="ltr" className="font-mono text-[11px] font-semibold text-brand-400">
                ARDUINO • ESP32 • IOT • HARDWARE
              </p>
            </div>

            {/* Quick links */}
            <div className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-white">
                {t('navigation:footer.quickLinks')}
              </h2>
              <ul className="space-y-2 text-sm text-stone-400">
                <li>
                  <Link to={ROUTES.COURSES} className="transition-colors hover:text-brand-400">
                    {t('navigation:main.courses')}
                  </Link>
                </li>
                <li>
                  <Link to={ROUTES.STORE} className="transition-colors hover:text-brand-400">
                    {t('navigation:main.store')}
                  </Link>
                </li>
                <li>
                  <Link to={ROUTES.TRACKS} className="transition-colors hover:text-brand-400">
                    {t('navigation:main.tracks')}
                  </Link>
                </li>
                <li>
                  <Link to={ROUTES.ABOUT} className="transition-colors hover:text-brand-400">
                    {t('navigation:main.about')}
                  </Link>
                </li>
                <li>
                  <Link to={ROUTES.CONTACT} className="transition-colors hover:text-brand-400">
                    {t('navigation:main.contact')}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Learning domains */}
            <div className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-white">
                {t('navigation:footer.categories')}
              </h2>
              <ul className="space-y-2 text-sm text-stone-400">
                <li>
                  <Link to={`${ROUTES.COURSES}?domain=electronics`} className="transition-colors hover:text-brand-400">
                    {t('common:landing.categories.items.electronics.title')}
                  </Link>
                </li>
                <li>
                  <Link to={`${ROUTES.COURSES}?domain=embedded`} className="transition-colors hover:text-brand-400">
                    {t('common:landing.categories.items.embedded.title')}
                  </Link>
                </li>
                <li>
                  <Link to={`${ROUTES.COURSES}?domain=iot`} className="transition-colors hover:text-brand-400">
                    {t('common:landing.categories.items.iot.title')}
                  </Link>
                </li>
                <li>
                  <Link to={`${ROUTES.COURSES}?domain=robotics`} className="transition-colors hover:text-brand-400">
                    {t('common:landing.categories.items.robotics.title')}
                  </Link>
                </li>
              </ul>
            </div>

            {/* Contact & Legal */}
            <div className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-white">
                {t('navigation:footer.supportTitle')}
              </h2>
              <ul className="space-y-2 text-sm text-stone-400">
                {supportEmail ? (
                  <li className="flex items-center gap-2">
                    <Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-brand-400" />
                    <a
                      href={`mailto:${supportEmail}`}
                      dir="ltr"
                      className="truncate font-mono text-xs text-stone-200 hover:text-brand-400"
                    >
                      {supportEmail}
                    </a>
                  </li>
                ) : null}
                <li>
                  <Link to={ROUTES.CERTIFICATE_VERIFY} className="transition-colors hover:text-brand-400">
                    {t('assessments:certificates.verifyTitle')}
                  </Link>
                </li>
                <li>
                  <Link to={ROUTES.PRIVACY} className="transition-colors hover:text-brand-400">
                    {t('navigation:footer.privacy')}
                  </Link>
                </li>
                <li>
                  <Link to={ROUTES.TERMS} className="transition-colors hover:text-brand-400">
                    {t('navigation:footer.terms')}
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="flex flex-col items-start justify-between gap-2 border-t border-stone-800 pt-6 text-xs text-stone-500 sm:flex-row sm:items-center">
            <p>{t('navigation:footer.rights')}</p>
            <p>{t('navigation:footer.foundationNote')}</p>
          </div>
        </div>
      </footer>

      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </div>
  );
}
