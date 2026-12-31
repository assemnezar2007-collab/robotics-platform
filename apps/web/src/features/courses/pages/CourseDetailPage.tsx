import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Lock,
  MessageSquare,
  PlayCircle,
  ShoppingCart,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS } from '@robotics-platform/shared';
import { resolveApiUrl } from '../../../api';
import { useAuth } from '../../../auth';
import { useAddCartItemMutation } from '../../commerce/hooks/use-commerce';
import { ReviewsSection } from '../../assessments/components/ReviewsSection';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Modal,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import { ROUTES } from '../../../app/router/routes.constants';
import {
  useCourseDetailQuery,
  useEnrollFreeCourseMutation,
  useLessonPlaybackQuery,
  useMyEnrollmentsQuery,
} from '../hooks/use-courses';

export function CourseDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { t, i18n } = useTranslation(['lms', 'commerce', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { isAuthenticated, user, hasAnyPermission } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();

  const courseQuery = useCourseDetailQuery(slug);
  const enrollmentsQuery = useMyEnrollmentsQuery();
  const enrollMutation = useEnrollFreeCourseMutation();
  const addCartItem = useAddCartItemMutation();

  const [previewLessonId, setPreviewLessonId] = useState<string | null>(null);
  const previewPlayback = useLessonPlaybackQuery(
    previewLessonId ?? undefined,
    previewLessonId !== null,
  );

  const course = courseQuery.data;

  if (courseQuery.isLoading) {
    return (
      <section className="rp-container space-y-6 py-10">
        <Skeleton variant="rect" className="h-44 rounded-2xl" />
        <Skeleton variant="rect" className="h-64 rounded-2xl" />
      </section>
    );
  }

  if (courseQuery.isError || !course) {
    return (
      <section className="rp-container space-y-4 py-12 text-start">
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(courseQuery.error, t)}
        </Alert>
        <Link
          to={ROUTES.COURSES}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
          <span>{t('lms:detail.backToCourses')}</span>
        </Link>
      </section>
    );
  }

  const existingEnrollment = (enrollmentsQuery.data ?? []).find(
    (e) =>
      e.courseId === course.id &&
      (e.status === 'active' || e.status === 'completed') &&
      (!e.expiresAt || new Date(e.expiresAt).getTime() > Date.now()),
  );

  const displayTitle =
    language === 'ar' && course.titleAr ? course.titleAr : course.title;
  const displaySubtitle =
    language === 'ar' && course.subtitleAr
      ? course.subtitleAr
      : course.subtitle;
  const displayDescription =
    language === 'ar' && course.descriptionAr
      ? course.descriptionAr
      : course.description;

  const handleEnrollFree = async () => {
    try {
      await enrollMutation.mutateAsync(course.id);
      notify({
        variant: 'success',
        title: t('lms:detail.enrolledSuccess'),
      });
      navigate(`/learn/${course.slug}`);
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const canEnterCourseCommunity = Boolean(
    existingEnrollment ||
      (user &&
        (user.id === course.instructorId ||
          hasAnyPermission([
            PERMISSIONS.COURSES_UPDATE_ANY,
            PERMISSIONS.ENROLLMENTS_READ_ANY,
          ]))),
  );

  const rawPreviewUrl = previewPlayback.data?.playbackUrl;
  const safePreviewUrl =
    rawPreviewUrl && isSafeAssetUrl(rawPreviewUrl)
      ? rawPreviewUrl.startsWith('/')
        ? resolveApiUrl(rawPreviewUrl)
        : rawPreviewUrl
      : null;

  return (
    <div className="space-y-8 pb-14 text-start">
      <section className="border-b border-border bg-gradient-to-b from-surface-subtle to-surface py-10">
        <div className="rp-container space-y-5">
          <Link
            to={ROUTES.COURSES}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
          >
            <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
            <span>{t('lms:detail.backToCourses')}</span>
          </Link>

          <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <Badge variant="brand">
                  {t(`lms:catalog.domains.${course.domain}`)}
                </Badge>
                <Badge variant="neutral">
                  {t(`lms:catalog.levels.${course.level}`)}
                </Badge>
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight text-ink">
                {displayTitle}
              </h1>
              <p className="text-base text-ink-secondary">{displaySubtitle}</p>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                {displayDescription}
              </p>
            </div>

            <Card className="h-fit">
              <CardHeader>
                <CardTitle className="text-2xl font-extrabold">
                  {course.pricingType === 'free'
                    ? t('lms:catalog.freeBadge')
                    : formatEgp(course.salePrice ?? course.price, language)}
                </CardTitle>
                <CardDescription>
                  {t('lms:catalog.lessonsCount', {
                    count: course.stats.totalLessons,
                  })}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {existingEnrollment ? (
                  <>
                    <Link
                      to={`/learn/${course.slug}`}
                      className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
                    >
                      {existingEnrollment.progressPct > 0
                        ? t('lms:detail.resumeLearning')
                        : t('lms:detail.startLearning')}
                    </Link>
                    <Link
                      to={`/learn/${course.slug}?tab=community`}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-4 text-sm font-semibold text-brand-800 transition-colors hover:bg-brand-100"
                    >
                      <MessageSquare aria-hidden="true" className="h-4 w-4" />
                      <span>{t('lms:community.openCommunityCta')}</span>
                    </Link>
                  </>
                ) : course.pricingType === 'free' ? (
                  isAuthenticated ? (
                    <Button
                      fullWidth
                      loading={enrollMutation.isPending}
                      onClick={() => void handleEnrollFree()}
                    >
                      {t('lms:detail.enrollFree')}
                    </Button>
                  ) : (
                    <Link
                      to={ROUTES.LOGIN}
                      state={{ from: `/courses/${course.slug}` }}
                      className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
                    >
                      {t('lms:detail.signInToEnroll')}
                    </Link>
                  )
                ) : (
                  <Button
                    fullWidth
                    startIcon={<ShoppingCart className="h-4 w-4" />}
                    loading={addCartItem.isPending}
                    onClick={async () => {
                      try {
                        await addCartItem.mutateAsync({
                          itemType: 'course',
                          courseId: course.id,
                          quantity: 1,
                        });
                        notify({
                          variant: 'success',
                          title: t('commerce:cart.addedToCart'),
                        });
                        navigate(ROUTES.CART);
                      } catch (error) {
                        notify({
                          variant: 'danger',
                          title: getLocalizedApiErrorMessage(error, t),
                        });
                      }
                    }}
                  >
                    {t('commerce:cart.addCourseToCart')}
                  </Button>
                )}

                {canEnterCourseCommunity && !existingEnrollment ? (
                  <Link
                    to={`/learn/${course.slug}?tab=community`}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-brand-300 bg-brand-50 px-4 text-sm font-semibold text-brand-800 transition-colors hover:bg-brand-100"
                  >
                    <MessageSquare aria-hidden="true" className="h-4 w-4" />
                    <span>{t('lms:community.openCommunityCta')}</span>
                  </Link>
                ) : !canEnterCourseCommunity ? (
                  <p className="flex items-start gap-2 rounded-lg border border-border bg-surface-subtle/60 p-2.5 text-xs leading-relaxed text-ink-secondary">
                    <MessageSquare
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-brand-600"
                    />
                    <span>{t('lms:community.lockedCourseHint')}</span>
                  </p>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      <section className="rp-container grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>{t('lms:detail.syllabusTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!course.sections || course.sections.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  {t('lms:detail.noLessonsYet')}
                </p>
              ) : (
                course.sections.map((section) => (
                  <div
                    key={section.id}
                    className="rounded-xl border border-border bg-surface-subtle/50 p-4"
                  >
                    <h3 className="text-sm font-bold text-ink">
                      {language === 'ar' && section.titleAr
                        ? section.titleAr
                        : section.title}
                    </h3>
                    <ul className="mt-3 space-y-2">
                      {section.lessons.map((lesson) => (
                        <li
                          key={lesson.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-sm"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {lesson.isFreePreview ? (
                              <PlayCircle
                                aria-hidden="true"
                                className="h-4 w-4 shrink-0 text-brand-600"
                              />
                            ) : (
                              <Lock
                                aria-hidden="true"
                                className="h-4 w-4 shrink-0 text-ink-muted"
                              />
                            )}
                            <span className="truncate font-medium text-ink">
                              {language === 'ar' && lesson.titleAr
                                ? lesson.titleAr
                                : lesson.title}
                            </span>
                          </div>
                          {lesson.isFreePreview ? (
                            lesson.hasVideo ? (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => setPreviewLessonId(lesson.id)}
                              >
                                {t('lms:detail.watchPreview')}
                              </Button>
                            ) : (
                              <Badge variant="success" size="sm">
                                {t('lms:detail.freePreviewBadge')}
                              </Badge>
                            )
                          ) : (
                            <Badge variant="neutral" size="sm">
                              {t('lms:detail.lockedBadge')}
                            </Badge>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {course.learningOutcomes.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t('lms:detail.outcomesTitle')}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {course.learningOutcomes.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-sm">
                      <CheckCircle2
                        aria-hidden="true"
                        className="mt-0.5 h-4 w-4 shrink-0 text-success-700"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {course.prerequisites.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>{t('lms:detail.prerequisitesTitle')}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-1.5 ps-5 text-sm text-ink-secondary">
                  {course.prerequisites.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {course.hardwareRequirements.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Cpu aria-hidden="true" className="h-5 w-5 text-brand-600" />
                  <span>{t('lms:detail.hardwareKitTitle')}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {course.hardwareRequirements.map((req, idx) => (
                  <div
                    key={`${req.productId}-${idx}`}
                    className="rounded-lg border border-border p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge
                        variant={req.isRequired ? 'warning' : 'neutral'}
                        size="sm"
                      >
                        {req.isRequired
                          ? t('lms:detail.hardwareRequired')
                          : t('lms:detail.hardwareRecommended')}
                      </Badge>
                      <span className="font-mono text-xs text-ink-muted">
                        {t('lms:detail.quantityLabel', { count: req.quantity })}
                      </span>
                    </div>
                    {req.note && (
                      <p className="mt-1.5 text-xs text-ink-secondary">
                        {req.note}
                      </p>
                    )}
                  </div>
                ))}
                <Link
                  to={ROUTES.STORE}
                  className="inline-flex h-9 w-full items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-3 text-xs font-semibold text-ink hover:bg-surface-subtle"
                >
                  {t('lms:detail.browseStoreKits')}
                </Link>
              </CardContent>
            </Card>
          )}
        </div>
      </section>

      <section className="rp-container pb-8">
        <ReviewsSection
          targetType="course"
          targetId={course.id}
          targetSlug={course.slug}
          averageRating={course.stats.averageRating}
          reviewCount={course.stats.reviewCount}
        />
      </section>

      <Modal
        open={previewLessonId !== null}
        onClose={() => setPreviewLessonId(null)}
        title={t('lms:detail.previewModalTitle')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        size="lg"
      >
        {previewPlayback.isLoading ? (
          <Skeleton variant="rect" className="h-64 rounded-lg" />
        ) : previewPlayback.isError ? (
          <Alert variant="danger">
            {getLocalizedApiErrorMessage(previewPlayback.error, t)}
          </Alert>
        ) : safePreviewUrl ? (
          <video
            controls
            src={safePreviewUrl}
            className="aspect-video w-full rounded-lg bg-black"
          />
        ) : (
          <Alert variant="info">{t('lms:player.videoUnavailable')}</Alert>
        )}
      </Modal>
    </div>
  );
}
