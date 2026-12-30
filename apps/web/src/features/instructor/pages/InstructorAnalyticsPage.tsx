import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  GraduationCap,
  Star,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ROUTES } from '../../../app/router/routes.constants';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { useInstructorOverviewAnalyticsQuery } from '../../admin/ops/hooks/use-admin-ops';

export function InstructorAnalyticsPage() {
  const { t } = useTranslation(['adminOps', 'lms', 'common']);
  const lang = getCurrentLanguage();
  const query = useInstructorOverviewAnalyticsQuery();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">
          {t('adminOps:instructorAnalytics.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('adminOps:instructorAnalytics.subtitle')}
        </p>
      </div>

      <Alert variant="info">{t('adminOps:instructorAnalytics.v1Note')}</Alert>

      {query.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      ) : query.isError ? (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(query.error, t)}
        </Alert>
      ) : query.data ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Card>
              <CardContent className="flex flex-col gap-2 pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-muted">
                    {t('adminOps:instructorAnalytics.kpi.courses')}
                  </span>
                  <BookOpen aria-hidden="true" className="h-4 w-4 text-brand-600" />
                </div>
                <p className="text-2xl font-extrabold text-ink">
                  {query.data.publishedCoursesCount} / {query.data.coursesCount}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-col gap-2 pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-muted">
                    {t('adminOps:instructorAnalytics.kpi.enrollments')}
                  </span>
                  <GraduationCap
                    aria-hidden="true"
                    className="h-4 w-4 text-brand-600"
                  />
                </div>
                <p className="text-2xl font-extrabold text-ink">
                  {query.data.totalEnrollments}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-col gap-2 pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-muted">
                    {t('adminOps:instructorAnalytics.kpi.completed')}
                  </span>
                  <CheckCircle2
                    aria-hidden="true"
                    className="h-4 w-4 text-emerald-600"
                  />
                </div>
                <p className="text-2xl font-extrabold text-ink">
                  {query.data.completedEnrollments}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-col gap-2 pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-muted">
                    {t('adminOps:instructorAnalytics.kpi.avgCompletion')}
                  </span>
                  <TrendingUp
                    aria-hidden="true"
                    className="h-4 w-4 text-brand-600"
                  />
                </div>
                <p className="text-2xl font-extrabold text-ink">
                  {query.data.averageCompletionPct}%
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-col gap-2 pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-muted">
                    {t('adminOps:instructorAnalytics.kpi.avgRating')}
                  </span>
                  <Star aria-hidden="true" className="h-4 w-4 text-amber-500" />
                </div>
                <p className="text-2xl font-extrabold text-ink">
                  {query.data.averageRating.toFixed(2)} / 5
                </p>
              </CardContent>
            </Card>

            <Card
              className={
                query.data.pendingSubmissionsCount > 0
                  ? 'border-amber-200 bg-amber-50/40'
                  : undefined
              }
            >
              <CardContent className="flex flex-col gap-2 pt-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink-muted">
                    {t('adminOps:instructorAnalytics.kpi.pendingGrading')}
                  </span>
                  <ClipboardCheck
                    aria-hidden="true"
                    className="h-4 w-4 text-brand-600"
                  />
                </div>
                <p className="text-2xl font-extrabold text-ink">
                  {query.data.pendingSubmissionsCount}
                </p>
                <Link
                  to={ROUTES.INSTRUCTOR_GRADING}
                  className="text-xs font-semibold text-brand-700 hover:underline"
                >
                  {t('adminOps:instructorAnalytics.openGradingQueue')}
                </Link>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>
                {t('adminOps:instructorAnalytics.tableTitle')}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {query.data.courses.length === 0 ? (
                <EmptyState title={t('adminOps:instructorAnalytics.empty')} />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>
                          {t('adminOps:instructorAnalytics.columns.course')}
                        </TableHead>
                        <TableHead>
                          {t('adminOps:instructorAnalytics.columns.status')}
                        </TableHead>
                        <TableHead>
                          {t(
                            'adminOps:instructorAnalytics.columns.enrollments',
                          )}
                        </TableHead>
                        <TableHead>
                          {t('adminOps:instructorAnalytics.columns.rating')}
                        </TableHead>
                        <TableHead>
                          {t('adminOps:instructorAnalytics.columns.reviews')}
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {query.data.courses.map((course) => (
                        <TableRow key={course.courseId}>
                          <TableCell className="font-medium">
                            {lang === 'ar' && course.titleAr
                              ? course.titleAr
                              : course.title}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                course.status === 'published'
                                  ? 'success'
                                  : course.status === 'pending_review'
                                    ? 'warning'
                                    : 'neutral'
                              }
                            >
                              {t(`lms:studio.statuses.${course.status}`, {
                                defaultValue: course.status,
                              })}
                            </Badge>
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
                </div>
              )}
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
