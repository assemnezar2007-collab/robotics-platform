import { useMemo } from 'react';
import { ArrowLeft, BookOpen, Cpu, PlayCircle } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { CourseDto, EnrollmentStatus } from '@robotics-platform/shared';
import { ROUTES } from '../../../app/router/routes.constants';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
  Skeleton,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import {
  useCoursesQuery,
  useMyEnrollmentsQuery,
} from '../../courses/hooks/use-courses';

function getStatusVariant(
  status: EnrollmentStatus,
): 'success' | 'brand' | 'warning' | 'danger' {
  if (status === 'completed') return 'success';
  if (status === 'active') return 'brand';
  if (status === 'suspended') return 'warning';
  return 'danger';
}

export function MyCoursesPage() {
  const { t } = useTranslation(['account', 'common', 'lms']);
  const lang = getCurrentLanguage();
  const enrollmentsQuery = useMyEnrollmentsQuery();
  const coursesQuery = useCoursesQuery({ limit: 50 });

  const courseById = useMemo(() => {
    const map = new Map<string, CourseDto>();
    for (const course of coursesQuery.data?.items ?? []) {
      map.set(course.id, course);
    }
    return map;
  }, [coursesQuery.data?.items]);

  const enrollments = enrollmentsQuery.data ?? [];

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">
            {t('account:myCourses.title')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('account:myCourses.subtitle')}
          </p>
        </div>
        <Link
          to={ROUTES.COURSES}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-surface-elevated px-3.5 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle shrink-0"
        >
          <BookOpen aria-hidden="true" className="h-4 w-4 text-brand-600" />
          <span>{t('account:myCourses.emptyAction')}</span>
        </Link>
      </div>

      {enrollmentsQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 2 }).map((_, idx) => (
            <Skeleton key={idx} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : enrollmentsQuery.isError ? (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(enrollmentsQuery.error, t)}
        </Alert>
      ) : enrollments.length === 0 ? (
        <Card>
          <CardContent className="py-10">
            <EmptyState
              icon={<BookOpen className="h-6 w-6" />}
              title={t('account:myCourses.emptyTitle')}
              description={t('account:myCourses.emptyDescription')}
              action={
                <Link
                  to={ROUTES.COURSES}
                  className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-500 px-5 text-sm font-semibold text-white hover:bg-brand-600"
                >
                  {t('account:myCourses.emptyAction')}
                </Link>
              }
            />
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {enrollments.map((enrollment) => {
            const course = courseById.get(enrollment.courseId);
            const title = course
              ? lang === 'ar' && course.titleAr
                ? course.titleAr
                : course.title
              : enrollment.courseId;
            const totalLessons = course?.stats.totalLessons ?? 0;
            const safeThumb =
              course?.thumbnailUrl && isSafeAssetUrl(course.thumbnailUrl)
                ? course.thumbnailUrl
                : null;
            const pct = Math.min(100, Math.max(0, Math.round(enrollment.progressPct)));
            const statusKey =
              enrollment.status === 'active' || enrollment.status === 'completed'
                ? enrollment.status
                : 'revoked';

            return (
              <Card
                key={enrollment.id}
                className="flex h-full flex-col overflow-hidden"
              >
                <div className="relative aspect-[16/8] w-full bg-surface-subtle overflow-hidden">
                  {safeThumb ? (
                    <img
                      src={safeThumb}
                      alt={title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-brand-50/70 text-brand-500">
                      <Cpu aria-hidden="true" className="h-10 w-10" />
                    </div>
                  )}
                  <div className="absolute top-3 start-3">
                    <Badge variant={getStatusVariant(enrollment.status)} size="sm">
                      {t(`account:myCourses.statuses.${statusKey}`)}
                    </Badge>
                  </div>
                </div>

                <CardHeader className="flex-1 space-y-2">
                  <CardTitle className="line-clamp-2 text-base">{title}</CardTitle>
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-ink-secondary">
                        {t('account:myCourses.progressLabel')}
                      </span>
                      <span className="font-bold tabular-nums text-brand-700">
                        {pct}%
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t('account:myCourses.progressLabel')}
                      className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle"
                    >
                      <div
                        className="h-full rounded-full bg-brand-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {totalLessons > 0 ? (
                      <p className="text-xs text-ink-muted">
                        {t('account:myCourses.lessonsCompleted', {
                          completed: enrollment.completedLessonsCount,
                          total: totalLessons,
                        })}
                      </p>
                    ) : null}
                  </div>
                </CardHeader>

                <CardFooter className="flex items-center justify-between border-t border-border pt-3">
                  <span className="text-xs text-ink-muted">
                    {new Date(enrollment.enrolledAt).toLocaleDateString(
                      lang === 'ar' ? 'ar-EG' : 'en-US',
                    )}
                  </span>
                  {course ? (
                    <Link
                      to={`/learn/${encodeURIComponent(course.slug)}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-500 px-3.5 text-xs font-bold text-white transition-colors hover:bg-brand-600"
                    >
                      <PlayCircle aria-hidden="true" className="h-4 w-4" />
                      <span>
                        {pct > 0
                          ? t('account:myCourses.continueCta')
                          : t('account:myCourses.startCta')}
                      </span>
                      <ArrowLeft
                        aria-hidden="true"
                        className="h-3.5 w-3.5 ltr:rotate-180"
                      />
                    </Link>
                  ) : null}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
