import { useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  ClipboardCheck,
  GraduationCap,
  LogOut,
} from 'lucide-react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth';
import { Badge, Button, LanguageSwitcher, useToast } from '../components/ui';
import { cn } from '../lib/cn';
import { ROUTES } from '../app/router/routes.constants';

export function InstructorLayout() {
  const { t } = useTranslation([
    'common',
    'navigation',
    'auth',
    'assessments',
    'adminOps',
  ]);
  const { user, logout } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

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
            <span
              aria-hidden="true"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-circuit-600 text-white"
            >
              <GraduationCap className="h-5 w-5" />
            </span>
            <div className="min-w-0 text-start">
              <p className="truncate text-base font-extrabold text-ink">
                {t('navigation:shells.instructorTitle')}
              </p>
              {user && (
                <p className="truncate text-xs text-ink-muted">
                  {user.firstName} {user.lastName}
                </p>
              )}
            </div>
            <Badge variant="info" className="hidden sm:inline-flex">
              {t('navigation:main.instructorStudio')}
            </Badge>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to={ROUTES.HOME}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
              <span className="hidden sm:inline">
                {t('navigation:main.backToStorefront')}
              </span>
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
      </header>

      <div className="rp-container flex-1 py-8">
        <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
          <aside>
            <nav
              aria-label={t('navigation:shells.instructorTitle')}
              className="flex flex-col gap-1 rounded-2xl border border-border bg-surface-elevated p-2 shadow-xs"
            >
              <NavLink
                to={ROUTES.INSTRUCTOR}
                end
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
                  )
                }
              >
                <GraduationCap aria-hidden="true" className="h-4 w-4" />
                <span>{t('navigation:shells.instructorTitle')}</span>
              </NavLink>
              <NavLink
                to={ROUTES.INSTRUCTOR_GRADING}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
                  )
                }
              >
                <ClipboardCheck aria-hidden="true" className="h-4 w-4" />
                <span>{t('assessments:grading.navLabel')}</span>
              </NavLink>
              <NavLink
                to={ROUTES.INSTRUCTOR_ANALYTICS}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors',
                    isActive
                      ? 'bg-brand-50 text-brand-700'
                      : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
                  )
                }
              >
                <BarChart3 aria-hidden="true" className="h-4 w-4" />
                <span>{t('adminOps:nav.analytics')}</span>
              </NavLink>
            </nav>
          </aside>

          <main id="main-content" className="min-w-0">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
