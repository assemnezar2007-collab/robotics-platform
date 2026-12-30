import { useMemo } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  KeyRound,
  MapPin,
  Package,
  PlayCircle,
  ShieldCheck,
  TrendingUp,
  User,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { CourseDto } from '@robotics-platform/shared';
import { useAuth } from '../../../auth';
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
} from '../../../components/ui';
import { ROUTES } from '../../../app/router/routes.constants';
import { getCurrentLanguage } from '../../../i18n';
import { formatEgp } from '../../../lib/formatters';
import {
  useCoursesQuery,
  useMyEnrollmentsQuery,
} from '../../courses/hooks/use-courses';
import { useMyOrdersQuery } from '../../commerce/hooks/use-commerce';
import { useMyCertificatesQuery } from '../../assessments/hooks/use-assessments';

export function AccountOverviewPage() {
  const { t } = useTranslation(['navigation', 'account', 'common', 'commerce']);
  const lang = getCurrentLanguage();
  const { user } = useAuth();

  const enrollmentsQuery = useMyEnrollmentsQuery();
  const coursesQuery = useCoursesQuery({ limit: 50 });
  const ordersQuery = useMyOrdersQuery();
  const certificatesQuery = useMyCertificatesQuery();

  const courseById = useMemo(() => {
    const map = new Map<string, CourseDto>();
    for (const c of coursesQuery.data?.items ?? []) {
      map.set(c.id, c);
    }
    return map;
  }, [coursesQuery.data?.items]);

  if (!user) {
    return null;
  }

  const enrollments = enrollmentsQuery.data ?? [];
  const orders = ordersQuery.data ?? [];
  const certificates = certificatesQuery.data ?? [];

  const avgProgress =
    enrollments.length > 0
      ? Math.round(
          enrollments.reduce((sum, item) => sum + item.progressPct, 0) /
            enrollments.length,
        )
      : 0;

  const languageSummary =
    user.preferredLanguage === 'ar'
      ? `${t('common:language.arabic')} — ${t('common:language.directionRtl')}`
      : `${t('common:language.english')} — ${t('common:language.directionLtr')}`;

  return (
    <div className="space-y-6 text-start">
      {/* Header & Identity Summary */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-brand-600">
                {t('account:overview.welcome', { name: user.firstName })}
              </p>
              <CardTitle as="h1" className="mt-1 text-2xl">
                {t('navigation:shells.accountOverviewTitle')}
              </CardTitle>
              <CardDescription>
                {t('navigation:shells.accountOverviewDescription')}
              </CardDescription>
            </div>
            <Badge
              variant={user.isEmailVerified ? 'success' : 'warning'}
              dot
            >
              {user.isEmailVerified
                ? t('account:profile.emailVerified')
                : t('account:profile.emailUnverified')}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-surface-subtle/60 p-4">
            <p className="text-xs font-medium text-ink-muted">
              {t('account:profile.emailLabel')}
            </p>
            <p dir="ltr" className="mt-1 font-mono text-sm font-semibold text-ink">
              {user.email}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-surface-subtle/60 p-4">
            <p className="text-xs font-medium text-ink-muted">
              {t('account:profile.preferredLanguageLabel')}
            </p>
            <p className="mt-1 text-sm font-semibold text-ink">
              {languageSummary}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Live Student KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="rp-card-lift border-t-2 border-t-brand-500">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>{t('account:overview.kpiEnrolled')}</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-500">
                <BookOpen aria-hidden="true" className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-ink">
              {enrollmentsQuery.isLoading ? '—' : enrollments.length}
            </p>
          </CardContent>
        </Card>

        <Card className="rp-card-lift border-t-2 border-t-brand-400">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>{t('account:overview.kpiProgress')}</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-500">
                <TrendingUp aria-hidden="true" className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-ink">
              {enrollmentsQuery.isLoading ? '—' : `${avgProgress}%`}
            </p>
          </CardContent>
        </Card>

        <Card className="rp-card-lift border-t-2 border-t-stone-800">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>{t('account:overview.kpiOrders')}</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-surface-subtle text-ink">
                <Package aria-hidden="true" className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-ink">
              {ordersQuery.isLoading ? '—' : orders.length}
            </p>
          </CardContent>
        </Card>

        <Card className="rp-card-lift border-t-2 border-t-success-600">
          <CardContent className="pt-5">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
              <span>{t('account:overview.kpiCertificates')}</span>
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-success-50 text-success-600">
                <Award aria-hidden="true" className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 text-2xl font-extrabold tabular-nums text-ink">
              {certificatesQuery.isLoading ? '—' : certificates.length}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Continue Learning & Recent Orders */}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">
              {t('account:overview.continueLearningTitle')}
            </CardTitle>
            <Link
              to={ROUTES.ACCOUNT_COURSES}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
            >
              <span>{t('account:overview.viewAllCourses')}</span>
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5 ltr:rotate-180" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {enrollmentsQuery.isLoading ? (
              <Skeleton className="h-24 rounded-xl" />
            ) : enrollments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-5 text-center space-y-3">
                <p className="text-sm text-ink-secondary">
                  {t('account:overview.continueLearningEmpty')}
                </p>
                <Link
                  to={ROUTES.COURSES}
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-brand-500 px-4 text-xs font-semibold text-white hover:bg-brand-600"
                >
                  {t('account:overview.browseCoursesCta')}
                </Link>
              </div>
            ) : (
              enrollments.slice(0, 3).map((enrollment) => {
                const course = courseById.get(enrollment.courseId);
                const title = course
                  ? lang === 'ar' && course.titleAr
                    ? course.titleAr
                    : course.title
                  : enrollment.courseId;
                const pct = Math.round(enrollment.progressPct);
                return (
                  <div
                    key={enrollment.id}
                    className="flex flex-col gap-2 rounded-xl border border-border bg-surface-subtle/40 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold text-ink">{title}</p>
                      <span className="text-xs font-bold tabular-nums text-brand-700">
                        {pct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                      <div
                        className="h-full rounded-full bg-brand-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {course ? (
                      <div className="pt-1">
                        <Link
                          to={`/learn/${encodeURIComponent(course.slug)}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
                        >
                          <PlayCircle aria-hidden="true" className="h-3.5 w-3.5" />
                          <span>{t('account:overview.continueLearningCta')}</span>
                        </Link>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">
              {t('account:overview.recentOrdersTitle')}
            </CardTitle>
            <Link
              to={ROUTES.ACCOUNT_ORDERS}
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
            >
              <span>{t('account:overview.viewAllOrders')}</span>
              <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5 ltr:rotate-180" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {ordersQuery.isLoading ? (
              <Skeleton className="h-24 rounded-xl" />
            ) : orders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-5 text-center">
                <p className="text-sm text-ink-secondary">
                  {t('account:overview.recentOrdersEmpty')}
                </p>
              </div>
            ) : (
              orders.slice(0, 3).map((order) => (
                <Link
                  key={order.id}
                  to={`/orders/${encodeURIComponent(order.id)}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle/40 p-3.5 transition-colors hover:border-brand-300"
                >
                  <div className="min-w-0">
                    <p dir="ltr" className="font-mono text-xs font-bold text-ink">
                      {order.orderNumber}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {new Date(order.createdAt).toLocaleDateString(
                        lang === 'ar' ? 'ar-EG' : 'en-US',
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold text-ink">
                      {formatEgp(order.pricing.grandTotal, lang)}
                    </span>
                    <Badge
                      variant={
                        order.paymentStatus === 'paid' ? 'success' : 'warning'
                      }
                      size="sm"
                    >
                      {t(`commerce:orders.paymentStatuses.${order.paymentStatus}`, {
                        defaultValue: order.paymentStatus,
                      })}
                    </Badge>
                  </div>
                </Link>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Quick Account Shortcuts */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Link to={ROUTES.ACCOUNT_PROFILE} className="block">
          <Card interactive className="h-full">
            <CardHeader>
              <div
                aria-hidden="true"
                className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700"
              >
                <User className="h-5 w-5" />
              </div>
              <CardTitle>{t('account:profile.title')}</CardTitle>
              <CardDescription>{t('account:profile.subtitle')}</CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link to={ROUTES.ACCOUNT_ADDRESSES} className="block">
          <Card interactive className="h-full">
            <CardHeader>
              <div
                aria-hidden="true"
                className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-circuit-50 text-circuit-700"
              >
                <MapPin className="h-5 w-5" />
              </div>
              <CardTitle>{t('account:addresses.title')}</CardTitle>
              <CardDescription>{t('account:addresses.subtitle')}</CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link to={ROUTES.ACCOUNT_SECURITY} className="block">
          <Card interactive className="h-full">
            <CardHeader>
              <div
                aria-hidden="true"
                className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-success-50 text-success-700"
              >
                <KeyRound className="h-5 w-5" />
              </div>
              <CardTitle>{t('account:security.title')}</CardTitle>
              <CardDescription>{t('account:security.subtitle')}</CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>

      <Card>
        <CardContent className="flex items-center gap-3 pt-6">
          <ShieldCheck aria-hidden="true" className="h-5 w-5 shrink-0 text-success-700" />
          <div className="flex flex-wrap items-center gap-2">
            {user.roles.map((role) => (
              <Badge key={role} variant="brand">
                {t(`account:roles.${role}`)}
              </Badge>
            ))}
            <Badge variant="neutral">
              {t(`account:statuses.${user.status}`)}
            </Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
