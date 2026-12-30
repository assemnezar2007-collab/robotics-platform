import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BarChart3,
  BookOpen,
  CreditCard,
  FileBarChart2,
  GraduationCap,
  Package,
  Shield,
  ShoppingBag,
  TrendingUp,
  Users,
  Warehouse,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS } from '@robotics-platform/shared';
import { ROUTES } from '../../../../app/router/routes.constants';
import { useAuth } from '../../../../auth';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Select,
  Skeleton,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui';
import { getCurrentLanguage } from '../../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../../lib/error-messages';
import { formatEgp } from '../../../../lib/formatters';
import { useAdminOrdersQuery } from '../../../commerce/hooks/use-commerce';
import {
  useAdminCommerceAnalyticsQuery,
  useAdminLmsAnalyticsQuery,
  useAdminOverviewAnalyticsQuery,
  useAdminUsersQuery,
} from '../hooks/use-admin-ops';

type DashboardTab = 'overview' | 'commerce' | 'lms';

function KpiCard({
  label,
  value,
  subtext,
  icon,
  href,
  hrefLabel,
  highlight = 'default',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon: React.ReactNode;
  href?: string;
  hrefLabel?: string;
  highlight?: 'default' | 'warning' | 'success';
}) {
  const isHeroDark = highlight === 'success';
  const accentClass = isHeroDark
    ? 'border-stone-800 bg-surface-dark text-white'
    : highlight === 'warning'
      ? 'border-warning-200 bg-warning-50/60'
      : 'border-border bg-surface-elevated';

  return (
    <Card className={`rp-card-lift ${accentClass}`}>
      <CardContent className="flex flex-col gap-2 pt-5">
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-xs font-semibold ${
              isHeroDark ? 'text-stone-300' : 'text-ink-muted'
            }`}
          >
            {label}
          </span>
          <span
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg ${
              isHeroDark
                ? 'bg-brand-600 text-white'
                : 'bg-brand-50 text-brand-600'
            }`}
          >
            {icon}
          </span>
        </div>
        <p
          className={`font-mono text-2xl font-black tracking-tight tabular-nums ${
            isHeroDark ? 'text-white' : 'text-ink'
          }`}
        >
          {value}
        </p>
        {subtext && (
          <p
            className={`text-xs ${
              isHeroDark ? 'text-stone-400' : 'text-ink-secondary'
            }`}
          >
            {subtext}
          </p>
        )}
        {href && hrefLabel && (
          <Link
            to={href}
            className={`mt-1 inline-flex text-xs font-bold hover:underline ${
              isHeroDark ? 'text-brand-400' : 'text-brand-700'
            }`}
          >
            {hrefLabel}
          </Link>
        )}
      </CardContent>
    </Card>
  );
}

function DailyBarChart({
  title,
  points,
  barColorClass,
}: {
  title: string;
  points: Array<{ label: string; value: number; display: string }>;
  barColorClass: string;
}) {
  const maxVal = Math.max(...points.map((p) => p.value), 1);

  return (
    <div className="rounded-xl border border-border bg-surface-subtle/30 p-4 space-y-3">
      <p className="text-xs font-bold text-ink">{title}</p>
      <div
        role="img"
        aria-label={title}
        className="flex h-36 items-end gap-1.5 overflow-x-auto pt-4"
      >
        {points.map((pt) => {
          const heightPct = Math.max(4, Math.round((pt.value / maxVal) * 100));
          return (
            <div
              key={pt.label}
              title={`${pt.label}: ${pt.display}`}
              className="flex min-w-6 flex-1 flex-col items-center gap-1"
            >
              <div className="flex h-24 w-full items-end">
                <div
                  className={`w-full rounded-t-md ${barColorClass}`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>
              <span
                dir="ltr"
                className="font-mono text-[10px] text-ink-muted truncate max-w-10"
              >
                {pt.label.slice(5)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AdminOverviewDashboardPage() {
  const { t } = useTranslation(['adminOps', 'common', 'commerce', 'account']);
  const lang = getCurrentLanguage();
  const { hasPermission, hasAnyPermission } = useAuth();

  const canReadOverview = hasPermission(PERMISSIONS.AUDIT_READ_ANY);
  const canReadCommerce = hasAnyPermission([
    PERMISSIONS.ORDERS_READ_ANY,
    PERMISSIONS.AUDIT_READ_ANY,
  ]);
  const canReadLms = hasAnyPermission([
    PERMISSIONS.COURSES_PUBLISH,
    PERMISSIONS.ENROLLMENTS_READ_ANY,
    PERMISSIONS.AUDIT_READ_ANY,
  ]);
  const canAccessPaymentsQueue = hasAnyPermission([
    PERMISSIONS.PAYMENTS_MANUAL_VERIFY,
    PERMISSIONS.PAYMENTS_READ_ANY,
  ]);
  const canAccessInventory = hasPermission(PERMISSIONS.INVENTORY_READ_ANY);
  const canAccessCourses = hasPermission(PERMISSIONS.COURSES_PUBLISH);
  const canAccessUsers = hasPermission(PERMISSIONS.USERS_READ_ANY);
  const canAccessRoles = hasPermission(PERMISSIONS.ROLES_READ_ANY);
  const canAccessProducts = hasPermission(PERMISSIONS.PRODUCTS_MANAGE_ANY);
  const canAccessOrders = hasPermission(PERMISSIONS.ORDERS_READ_ANY);

  const hasAnyAnalyticsAccess =
    canReadOverview || canReadCommerce || canReadLms;

  const [selectedTab, setSelectedTab] = useState<DashboardTab>('overview');
  const [days, setDays] = useState<number>(30);

  const effectiveTab: DashboardTab =
    selectedTab === 'overview' && canReadOverview
      ? 'overview'
      : selectedTab === 'commerce' && canReadCommerce
        ? 'commerce'
        : selectedTab === 'lms' && canReadLms
          ? 'lms'
          : canReadOverview
            ? 'overview'
            : canReadCommerce
              ? 'commerce'
              : 'lms';

  const overviewQuery = useAdminOverviewAnalyticsQuery(
    days,
    canReadOverview && effectiveTab === 'overview',
  );
  const commerceQuery = useAdminCommerceAnalyticsQuery(
    days,
    canReadCommerce && effectiveTab === 'commerce',
  );
  const lmsQuery = useAdminLmsAnalyticsQuery(
    canReadLms && effectiveTab === 'lms',
  );
  const recentOrdersQuery = useAdminOrdersQuery(
    { page: 1, limit: 5 },
    canAccessOrders && effectiveTab === 'overview',
  );
  const recentUsersQuery = useAdminUsersQuery(
    { page: 1, limit: 5, sort: '-createdAt' },
    canAccessUsers && effectiveTab === 'overview',
  );

  const periodOptions = [
    { value: '7', label: t('adminOps:dashboard.periods.7') },
    { value: '30', label: t('adminOps:dashboard.periods.30') },
    { value: '90', label: t('adminOps:dashboard.periods.90') },
  ];

  const overview = overviewQuery.data;
  const splitTotal = overview
    ? overview.courseRevenuePiasters + overview.hardwareRevenuePiasters
    : 0;
  const coursePct =
    splitTotal > 0 && overview
      ? Math.round((overview.courseRevenuePiasters / splitTotal) * 100)
      : 0;
  const hardwarePct = splitTotal > 0 ? 100 - coursePct : 0;

  const quickActions = [
    canAccessUsers && {
      to: ROUTES.ADMIN_USERS,
      label: t('adminOps:dashboardWidgets.quickActions.manageUsers'),
      icon: Users,
    },
    canAccessRoles && {
      to: ROUTES.ADMIN_ROLES,
      label: t('adminOps:dashboardWidgets.quickActions.manageRoles'),
      icon: Shield,
    },
    canAccessCourses && {
      to: ROUTES.ADMIN_COURSES,
      label: t('adminOps:dashboardWidgets.quickActions.manageCourses'),
      icon: GraduationCap,
    },
    canAccessProducts && {
      to: ROUTES.ADMIN_PRODUCTS,
      label: t('adminOps:dashboardWidgets.quickActions.manageProducts'),
      icon: Package,
    },
    canAccessOrders && {
      to: ROUTES.ADMIN_ORDERS,
      label: t('adminOps:dashboardWidgets.quickActions.manageOrders'),
      icon: ShoppingBag,
    },
    canReadOverview && {
      to: ROUTES.ADMIN_REPORTS,
      label: t('adminOps:dashboardWidgets.quickActions.exportReports'),
      icon: FileBarChart2,
    },
  ].filter(Boolean) as Array<{
    to: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;

  return (
    <div className="flex flex-col gap-6 text-start">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {t('adminOps:dashboard.title')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('adminOps:dashboard.subtitle')}
          </p>
        </div>

        {hasAnyAnalyticsAccess && effectiveTab !== 'lms' && (
          <div className="w-full sm:w-52">
            <label
              htmlFor="dashboard-period-select"
              className="mb-1 block text-xs font-semibold text-ink-muted"
            >
              {t('adminOps:dashboard.periodLabel')}
            </label>
            <Select
              id="dashboard-period-select"
              value={String(days)}
              options={periodOptions}
              onChange={(e) => setDays(Number(e.target.value) || 30)}
            />
          </div>
        )}
      </div>

      {!hasAnyAnalyticsAccess ? (
        <Alert variant="info">
          {t('adminOps:dashboard.noAnalyticsAccess')}
        </Alert>
      ) : (
        <Tabs
          value={effectiveTab}
          onValueChange={(val) => setSelectedTab(val as DashboardTab)}
        >
          <TabList label={t('adminOps:dashboard.tabs.label')}>
            <Tab value="overview" disabled={!canReadOverview}>
              {t('adminOps:dashboard.tabs.overview')}
            </Tab>
            <Tab value="commerce" disabled={!canReadCommerce}>
              {t('adminOps:dashboard.tabs.commerce')}
            </Tab>
            <Tab value="lms" disabled={!canReadLms}>
              {t('adminOps:dashboard.tabs.lms')}
            </Tab>
          </TabList>

          <TabPanel value="overview">
            {!canReadOverview ? (
              <Alert variant="warning">
                {t('adminOps:dashboard.noPermissionOverview')}
              </Alert>
            ) : overviewQuery.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <Skeleton key={i} className="h-28 rounded-xl" />
                ))}
              </div>
            ) : overviewQuery.isError ? (
              <Alert variant="danger">
                {getLocalizedApiErrorMessage(overviewQuery.error, t)}
              </Alert>
            ) : overview ? (
              <div className="flex flex-col gap-6">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.grossRevenue')}
                    value={formatEgp(overview.grossRevenuePiasters, lang)}
                    subtext={`${t('adminOps:dashboard.kpi.refundsTotal')}: ${formatEgp(overview.refundsTotalPiasters, lang)}`}
                    icon={<TrendingUp aria-hidden="true" className="h-4 w-4" />}
                    highlight="success"
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.netRevenue')}
                    value={formatEgp(overview.netRevenuePiasters, lang)}
                    subtext={`${t('adminOps:dashboard.kpi.ordersSummary')}: ${overview.paidOrdersCount} / ${overview.ordersCount}`}
                    icon={<BarChart3 aria-hidden="true" className="h-4 w-4" />}
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.pendingManualPayments')}
                    value={overview.pendingManualPaymentsCount}
                    icon={<CreditCard aria-hidden="true" className="h-4 w-4" />}
                    href={
                      canAccessPaymentsQueue ? ROUTES.ADMIN_PAYMENTS : undefined
                    }
                    hrefLabel={
                      canAccessPaymentsQueue
                        ? t('adminOps:dashboard.alerts.reviewPayments')
                        : undefined
                    }
                    highlight={
                      overview.pendingManualPaymentsCount > 0
                        ? 'warning'
                        : 'default'
                    }
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.lowStockAlerts')}
                    value={overview.lowStockSkuCount}
                    icon={<Warehouse aria-hidden="true" className="h-4 w-4" />}
                    href={
                      canAccessInventory ? ROUTES.ADMIN_INVENTORY : undefined
                    }
                    hrefLabel={
                      canAccessInventory
                        ? t('adminOps:dashboard.alerts.inspectInventory')
                        : undefined
                    }
                    highlight={
                      overview.lowStockSkuCount > 0 ? 'warning' : 'default'
                    }
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.pendingCourses')}
                    value={overview.pendingCourseApprovalsCount}
                    icon={
                      <AlertTriangle aria-hidden="true" className="h-4 w-4" />
                    }
                    href={canAccessCourses ? ROUTES.ADMIN_COURSES : undefined}
                    hrefLabel={
                      canAccessCourses
                        ? t('adminOps:dashboard.alerts.reviewCourses')
                        : undefined
                    }
                    highlight={
                      overview.pendingCourseApprovalsCount > 0
                        ? 'warning'
                        : 'default'
                    }
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.activeEnrollments')}
                    value={overview.activeEnrollmentsCount}
                    icon={
                      <GraduationCap aria-hidden="true" className="h-4 w-4" />
                    }
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.certificatesIssued')}
                    value={overview.certificatesIssuedCount}
                    icon={<Award aria-hidden="true" className="h-4 w-4" />}
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.totalUsers')}
                    value={overview.totalUsersCount}
                    subtext={`${t('adminOps:dashboard.kpi.pendingOrders')}: ${overview.pendingOrdersCount}`}
                    icon={<Users aria-hidden="true" className="h-4 w-4" />}
                    href={canAccessUsers ? ROUTES.ADMIN_USERS : undefined}
                    hrefLabel={
                      canAccessUsers
                        ? t('adminOps:dashboardWidgets.quickActions.manageUsers')
                        : undefined
                    }
                  />
                </div>

                {/* Quick Actions */}
                {quickActions.length > 0 ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-base">
                        {t('adminOps:dashboardWidgets.quickActionsTitle')}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {quickActions.map(({ to, label, icon: Icon }) => (
                        <Link
                          key={to}
                          to={to}
                          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface-subtle/40 px-3.5 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-brand-300 hover:bg-brand-50/50 hover:text-brand-700"
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="h-4 w-4 text-brand-600" />
                            <span>{label}</span>
                          </span>
                          <ArrowLeft
                            aria-hidden="true"
                            className="h-4 w-4 text-ink-muted ltr:rotate-180"
                          />
                        </Link>
                      ))}
                    </CardContent>
                  </Card>
                ) : null}

                {/* Revenue Split */}
                <Card>
                  <CardHeader>
                    <CardTitle>
                      {t('adminOps:dashboard.revenueSplit.title')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {splitTotal === 0 ? (
                      <p className="text-sm text-ink-muted">
                        {t('adminOps:dashboard.revenueSplit.empty')}
                      </p>
                    ) : (
                      <>
                        <div
                          aria-hidden="true"
                          className="flex h-4 w-full overflow-hidden rounded-full bg-surface-subtle"
                        >
                          <div
                            className="bg-brand-500 transition-all"
                            style={{ width: `${coursePct}%` }}
                          />
                          <div
                            className="bg-surface-dark transition-all"
                            style={{ width: `${hardwarePct}%` }}
                          />
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div className="flex items-center justify-between rounded-xl border border-border p-3">
                            <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                              <span className="h-3 w-3 rounded-full bg-brand-500" />
                              {t('adminOps:dashboard.revenueSplit.courses')}
                            </span>
                            <span className="font-mono text-sm font-bold text-ink">
                              {formatEgp(overview.courseRevenuePiasters, lang)} (
                              {coursePct}%)
                            </span>
                          </div>
                          <div className="flex items-center justify-between rounded-xl border border-border p-3">
                            <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                              <span className="h-3 w-3 rounded-full bg-surface-dark" />
                              {t('adminOps:dashboard.revenueSplit.hardware')}
                            </span>
                            <span className="font-mono text-sm font-bold text-ink">
                              {formatEgp(overview.hardwareRevenuePiasters, lang)}{' '}
                              ({hardwarePct}%)
                            </span>
                          </div>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>

                {/* Daily Revenue & Orders Charts + Table */}
                <Card>
                  <CardHeader>
                    <CardTitle>
                      {t('adminOps:dashboard.dailySeries.title')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-5">
                    {overview.dailySeries.length === 0 ? (
                      <EmptyState
                        title={t('adminOps:dashboard.dailySeries.empty')}
                      />
                    ) : (
                      <>
                        <div className="grid gap-4 lg:grid-cols-2">
                          <DailyBarChart
                            title={t(
                              'adminOps:dashboardWidgets.revenueChartTitle',
                            )}
                            barColorClass="bg-brand-500"
                            points={overview.dailySeries.map((pt) => ({
                              label: pt.date,
                              value: pt.grossRevenue,
                              display: formatEgp(pt.grossRevenue, lang),
                            }))}
                          />
                          <DailyBarChart
                            title={t(
                              'adminOps:dashboardWidgets.ordersChartTitle',
                            )}
                            barColorClass="bg-surface-dark"
                            points={overview.dailySeries.map((pt) => ({
                              label: pt.date,
                              value: pt.ordersCount,
                              display: String(pt.ordersCount),
                            }))}
                          />
                        </div>

                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead>
                                  {t('adminOps:dashboard.dailySeries.date')}
                                </TableHead>
                                <TableHead>
                                  {t('adminOps:dashboard.dailySeries.orders')}
                                </TableHead>
                                <TableHead>
                                  {t('adminOps:dashboard.dailySeries.courses')}
                                </TableHead>
                                <TableHead>
                                  {t('adminOps:dashboard.dailySeries.hardware')}
                                </TableHead>
                                <TableHead>
                                  {t('adminOps:dashboard.dailySeries.gross')}
                                </TableHead>
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {overview.dailySeries.map((pt) => (
                                <TableRow key={pt.date}>
                                  <TableCell
                                    dir="ltr"
                                    className="font-mono text-xs"
                                  >
                                    {pt.date}
                                  </TableCell>
                                  <TableCell>{pt.ordersCount}</TableCell>
                                  <TableCell>
                                    {formatEgp(pt.courseRevenue, lang)}
                                  </TableCell>
                                  <TableCell>
                                    {formatEgp(pt.hardwareRevenue, lang)}
                                  </TableCell>
                                  <TableCell className="font-semibold">
                                    {formatEgp(pt.grossRevenue, lang)}
                                  </TableCell>
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>

                {/* Live Recent Orders & Recent Users */}
                {(canAccessOrders || canAccessUsers) && (
                  <div className="grid gap-6 xl:grid-cols-2">
                    {canAccessOrders ? (
                      <Card>
                        <CardHeader className="flex flex-row items-center justify-between gap-2">
                          <CardTitle className="text-base">
                            {t('adminOps:dashboardWidgets.recentOrdersTitle')}
                          </CardTitle>
                          <Link
                            to={ROUTES.ADMIN_ORDERS}
                            className="text-xs font-semibold text-brand-600 hover:underline"
                          >
                            {t('adminOps:dashboardWidgets.recentOrdersViewAll')}
                          </Link>
                        </CardHeader>
                        <CardContent>
                          {recentOrdersQuery.isLoading ? (
                            <Skeleton className="h-32 rounded-xl" />
                          ) : (recentOrdersQuery.data?.items ?? []).length ===
                            0 ? (
                            <p className="text-sm text-ink-muted">
                              {t('adminOps:dashboardWidgets.recentOrdersEmpty')}
                            </p>
                          ) : (
                            <div className="space-y-2.5">
                              {(recentOrdersQuery.data?.items ?? []).map(
                                (order) => (
                                  <div
                                    key={order.id}
                                    className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"
                                  >
                                    <div className="min-w-0">
                                      <p
                                        dir="ltr"
                                        className="font-mono text-xs font-bold text-ink"
                                      >
                                        {order.orderNumber}
                                      </p>
                                      <p className="text-xs text-ink-muted">
                                        {new Date(
                                          order.createdAt,
                                        ).toLocaleDateString(
                                          lang === 'ar' ? 'ar-EG' : 'en-US',
                                        )}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span className="text-xs font-bold text-ink">
                                        {formatEgp(
                                          order.pricing.grandTotal,
                                          lang,
                                        )}
                                      </span>
                                      <Badge
                                        variant={
                                          order.paymentStatus === 'paid'
                                            ? 'success'
                                            : 'warning'
                                        }
                                        size="sm"
                                      >
                                        {t(
                                          `commerce:orders.paymentStatuses.${order.paymentStatus}`,
                                          { defaultValue: order.paymentStatus },
                                        )}
                                      </Badge>
                                    </div>
                                  </div>
                                ),
                              )}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    ) : null}

                    {canAccessUsers ? (
                      <Card>
                        <CardHeader className="flex flex-row items-center justify-between gap-2">
                          <CardTitle className="text-base">
                            {t('adminOps:dashboardWidgets.recentUsersTitle')}
                          </CardTitle>
                          <Link
                            to={ROUTES.ADMIN_USERS}
                            className="text-xs font-semibold text-brand-600 hover:underline"
                          >
                            {t('adminOps:dashboardWidgets.recentUsersViewAll')}
                          </Link>
                        </CardHeader>
                        <CardContent>
                          {recentUsersQuery.isLoading ? (
                            <Skeleton className="h-32 rounded-xl" />
                          ) : (recentUsersQuery.data?.items ?? []).length ===
                            0 ? (
                            <p className="text-sm text-ink-muted">
                              {t('adminOps:dashboardWidgets.recentUsersEmpty')}
                            </p>
                          ) : (
                            <div className="space-y-2.5">
                              {(recentUsersQuery.data?.items ?? []).map((u) => (
                                <div
                                  key={u.id}
                                  className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-semibold text-ink">
                                      {u.firstName} {u.lastName}
                                    </p>
                                    <p
                                      dir="ltr"
                                      className="truncate font-mono text-xs text-ink-muted"
                                    >
                                      {u.email}
                                    </p>
                                  </div>
                                  <div className="flex flex-wrap gap-1 shrink-0">
                                    {u.roles.map((r) => (
                                      <Badge key={r} variant="brand" size="sm">
                                        {t(`account:roles.${r}`)}
                                      </Badge>
                                    ))}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    ) : null}
                  </div>
                )}
              </div>
            ) : null}
          </TabPanel>

          <TabPanel value="commerce">
            {commerceQuery.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-28 rounded-xl" />
                ))}
              </div>
            ) : commerceQuery.isError ? (
              <Alert variant="danger">
                {getLocalizedApiErrorMessage(commerceQuery.error, t)}
              </Alert>
            ) : commerceQuery.data ? (
              <div className="flex flex-col gap-6">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.averageOrderValue')}
                    value={formatEgp(
                      commerceQuery.data.averageOrderValuePiasters,
                      lang,
                    )}
                    icon={<ShoppingBag aria-hidden="true" className="h-4 w-4" />}
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.estimatedMargin')}
                    value={formatEgp(
                      commerceQuery.data.estimatedMarginPiasters,
                      lang,
                    )}
                    icon={<TrendingUp aria-hidden="true" className="h-4 w-4" />}
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.couponRedemptions')}
                    value={commerceQuery.data.couponSummary.totalRedemptions}
                    icon={<BarChart3 aria-hidden="true" className="h-4 w-4" />}
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.couponDiscountGranted')}
                    value={formatEgp(
                      commerceQuery.data.couponSummary
                        .totalDiscountGrantedPiasters,
                      lang,
                    )}
                    icon={<CreditCard aria-hidden="true" className="h-4 w-4" />}
                  />
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle>
                        {t('adminOps:dashboard.commerceTables.byMethodTitle')}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {commerceQuery.data.ordersByPaymentMethod.length === 0 ? (
                        <EmptyState
                          title={t(
                            'adminOps:dashboard.commerceTables.noMethodData',
                          )}
                        />
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>
                                {t('adminOps:dashboard.commerceTables.method')}
                              </TableHead>
                              <TableHead>
                                {t(
                                  'adminOps:dashboard.commerceTables.ordersCount',
                                )}
                              </TableHead>
                              <TableHead>
                                {t('adminOps:dashboard.commerceTables.revenue')}
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {commerceQuery.data.ordersByPaymentMethod.map(
                              (row) => (
                                <TableRow key={row.paymentMethod}>
                                  <TableCell>
                                    <Badge variant="neutral">
                                      {t(
                                        `commerce:orders.paymentMethods.${row.paymentMethod}`,
                                        { defaultValue: row.paymentMethod },
                                      )}
                                    </Badge>
                                  </TableCell>
                                  <TableCell>{row.ordersCount}</TableCell>
                                  <TableCell className="font-semibold">
                                    {formatEgp(row.revenuePiasters, lang)}
                                  </TableCell>
                                </TableRow>
                              ),
                            )}
                          </TableBody>
                        </Table>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>
                        {t(
                          'adminOps:dashboard.commerceTables.topProductsTitle',
                        )}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {commerceQuery.data.topProducts.length === 0 ? (
                        <EmptyState
                          title={t(
                            'adminOps:dashboard.commerceTables.noProductsData',
                          )}
                        />
                      ) : (
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>
                                {t('adminOps:dashboard.commerceTables.product')}
                              </TableHead>
                              <TableHead>
                                {t(
                                  'adminOps:dashboard.commerceTables.unitsSold',
                                )}
                              </TableHead>
                              <TableHead>
                                {t('adminOps:dashboard.commerceTables.revenue')}
                              </TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {commerceQuery.data.topProducts.map((prod) => (
                              <TableRow key={prod.productId}>
                                <TableCell className="font-medium">
                                  {prod.title}
                                </TableCell>
                                <TableCell>{prod.unitsSold}</TableCell>
                                <TableCell className="font-semibold">
                                  {formatEgp(prod.revenuePiasters, lang)}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      )}
                    </CardContent>
                  </Card>
                </div>
              </div>
            ) : null}
          </TabPanel>

          <TabPanel value="lms">
            {lmsQuery.isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-28 rounded-xl" />
                ))}
              </div>
            ) : lmsQuery.isError ? (
              <Alert variant="danger">
                {getLocalizedApiErrorMessage(lmsQuery.error, t)}
              </Alert>
            ) : lmsQuery.data ? (
              <div className="flex flex-col gap-6">
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.publishedCourses')}
                    value={lmsQuery.data.totalPublishedCourses}
                    subtext={`${t('adminOps:dashboard.kpi.pendingCourses')}: ${lmsQuery.data.pendingReviewCourses}`}
                    icon={<BookOpen aria-hidden="true" className="h-4 w-4" />}
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.totalEnrollments')}
                    value={lmsQuery.data.totalEnrollments}
                    icon={
                      <GraduationCap aria-hidden="true" className="h-4 w-4" />
                    }
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.completionRate')}
                    value={`${lmsQuery.data.completionRatePct}%`}
                    subtext={`${t('adminOps:dashboard.kpi.completedEnrollments')}: ${lmsQuery.data.completedEnrollments}`}
                    icon={<TrendingUp aria-hidden="true" className="h-4 w-4" />}
                  />
                  <KpiCard
                    label={t('adminOps:dashboard.kpi.certificatesIssued')}
                    value={lmsQuery.data.certificatesIssued}
                    icon={<Award aria-hidden="true" className="h-4 w-4" />}
                  />
                </div>

                <Card>
                  <CardHeader>
                    <CardTitle>
                      {t('adminOps:dashboard.lmsTables.topCoursesTitle')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {lmsQuery.data.topCourses.length === 0 ? (
                      <EmptyState
                        title={t('adminOps:dashboard.lmsTables.noCoursesData')}
                      />
                    ) : (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>
                              {t('adminOps:dashboard.lmsTables.course')}
                            </TableHead>
                            <TableHead>
                              {t('adminOps:dashboard.lmsTables.enrollments')}
                            </TableHead>
                            <TableHead>
                              {t('adminOps:dashboard.lmsTables.rating')}
                            </TableHead>
                            <TableHead>
                              {t('adminOps:dashboard.lmsTables.reviews')}
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {lmsQuery.data.topCourses.map((course) => (
                            <TableRow key={course.courseId}>
                              <TableCell className="font-medium">
                                {lang === 'ar' && course.titleAr
                                  ? course.titleAr
                                  : course.title}
                              </TableCell>
                              <TableCell>{course.enrollmentsCount}</TableCell>
                              <TableCell>
                                {course.averageRating.toFixed(2)}
                              </TableCell>
                              <TableCell>{course.reviewCount}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    )}
                  </CardContent>
                </Card>
              </div>
            ) : null}
          </TabPanel>
        </Tabs>
      )}
    </div>
  );
}
