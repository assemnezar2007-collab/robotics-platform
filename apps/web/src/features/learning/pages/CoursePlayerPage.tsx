import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  MessageSquare,
  PlayCircle,
} from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import { isApiClientError, resolveApiUrl } from '../../../api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  LanguageSwitcher,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import { ROUTES } from '../../../app/router/routes.constants';
import { AssignmentSubmissionPanel } from '../../assessments/components/AssignmentSubmissionPanel';
import { QuizRunnerPanel } from '../../assessments/components/QuizRunnerPanel';
import { CourseCommunityPanel } from '../../community/components/CourseCommunityPanel';
import {
  useCourseDetailQuery,
  useLessonDetailQuery,
  useLessonPlaybackQuery,
  useMyCourseEnrollmentQuery,
  useUpdateLessonProgressMutation,
} from '../../courses/hooks/use-courses';

export function CoursePlayerPage() {
  const { slug } = useParams<{ slug: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t, i18n } = useTranslation(['lms', 'common', 'errors', 'assessments']);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();
  const activeWorkspaceTab: 'lessons' | 'community' =
    searchParams.get('tab') === 'community' ? 'community' : 'lessons';

  const switchWorkspaceTab = (next: 'lessons' | 'community') => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'community') {
      nextParams.set('tab', 'community');
    } else {
      nextParams.delete('tab');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const courseQuery = useCourseDetailQuery(slug);
  const course = courseQuery.data;

  const enrollmentQuery = useMyCourseEnrollmentQuery(course?.id);
  const updateProgress = useUpdateLessonProgressMutation(course?.id);

  const allLessons = useMemo(() => {
    if (!course?.sections) return [];
    return course.sections.flatMap((s) => s.lessons);
  }, [course]);

  const [activeLessonId, setActiveLessonId] = useState<string | undefined>(
    undefined,
  );
  const hasUserSelectedLessonRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastReportedSecRef = useRef<number>(0);
  const hasAppliedResumeRef = useRef<boolean>(false);

  useEffect(() => {
    hasUserSelectedLessonRef.current = false;
    setActiveLessonId(undefined);
  }, [slug]);

  useEffect(() => {
    if (allLessons.length === 0) return;
    if (enrollmentQuery.isLoading) return;
    setActiveLessonId((current) => {
      if (
        hasUserSelectedLessonRef.current &&
        current &&
        allLessons.some((l) => l.id === current)
      ) {
        return current;
      }
      const resumeId = enrollmentQuery.data?.enrollment.lastAccessedLessonId;
      if (resumeId && allLessons.some((l) => l.id === resumeId)) {
        return resumeId;
      }
      if (current && allLessons.some((l) => l.id === current)) {
        return current;
      }
      return allLessons[0]?.id;
    });
  }, [allLessons, enrollmentQuery.isLoading, enrollmentQuery.data]);

  const lessonDetailQuery = useLessonDetailQuery(activeLessonId);
  const activeLessonSummary = allLessons.find((l) => l.id === activeLessonId);
  const playbackQuery = useLessonPlaybackQuery(
    activeLessonId,
    Boolean(activeLessonSummary?.hasVideo),
  );

  const rawPlaybackUrl = playbackQuery.data?.playbackUrl;
  const safePlaybackUrl =
    rawPlaybackUrl && isSafeAssetUrl(rawPlaybackUrl)
      ? rawPlaybackUrl.startsWith('/')
        ? resolveApiUrl(rawPlaybackUrl)
        : rawPlaybackUrl
      : null;

  const resumePositionSec = playbackQuery.data?.resumePositionSec ?? 0;

  const applyResumePosition = () => {
    const el = videoRef.current;
    if (hasAppliedResumeRef.current || !el) return;
    if (resumePositionSec <= 0) {
      hasAppliedResumeRef.current = true;
      return;
    }
    if (el.readyState >= 1) {
      el.currentTime = resumePositionSec;
      hasAppliedResumeRef.current = true;
    }
  };

  // Reset heartbeat throttle & resume guard whenever active lesson or playback URL changes
  useEffect(() => {
    lastReportedSecRef.current = resumePositionSec;
    hasAppliedResumeRef.current = false;
    if (
      videoRef.current &&
      resumePositionSec > 0 &&
      videoRef.current.readyState >= 1
    ) {
      videoRef.current.currentTime = resumePositionSec;
      hasAppliedResumeRef.current = true;
    }
  }, [activeLessonId, safePlaybackUrl, resumePositionSec]);

  const completedLessonIds = useMemo(() => {
    const set = new Set<string>();
    for (const p of enrollmentQuery.data?.lessonsProgress ?? []) {
      if (p.status === 'completed') {
        set.add(p.lessonId);
      }
    }
    return set;
  }, [enrollmentQuery.data]);

  const enrollment = enrollmentQuery.data?.enrollment;
  const hasActiveEnrollment = Boolean(
    enrollment &&
      (enrollment.status === 'active' || enrollment.status === 'completed') &&
      (!enrollment.expiresAt ||
        new Date(enrollment.expiresAt).getTime() > Date.now()),
  );

  const progressPct = enrollmentQuery.data?.enrollment.progressPct ?? 0;

  const handleMarkComplete = async () => {
    if (!activeLessonId || !hasActiveEnrollment) return;
    try {
      await updateProgress.mutateAsync({
        lessonId: activeLessonId,
        dto: {
          lastPositionSec: Math.floor(videoRef.current?.currentTime ?? 0),
          watchedPct: 100,
          markCompleted: true,
        },
      });
      notify({
        variant: 'success',
        title: t('lms:player.progressSaved'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleVideoEnded = () => {
    const el = videoRef.current;
    if (!activeLessonId || !hasActiveEnrollment) return;
    const duration =
      el && Number.isFinite(el.duration) && el.duration > 0
        ? Math.floor(el.duration)
        : Math.floor(el?.currentTime ?? 0);
    lastReportedSecRef.current = duration;
    updateProgress.mutate({
      lessonId: activeLessonId,
      dto: {
        lastPositionSec: duration,
        watchedPct: 100,
      },
    });
  };

  const handleVideoTimeUpdate = () => {
    const el = videoRef.current;
    if (
      !hasActiveEnrollment ||
      !el ||
      !activeLessonId ||
      !Number.isFinite(el.duration) ||
      el.duration <= 0
    ) {
      return;
    }
    const currentSec = Math.floor(el.currentTime);
    if (Math.abs(currentSec - lastReportedSecRef.current) < 15) {
      return;
    }
    lastReportedSecRef.current = currentSec;
    const watchedPct = Math.min(100, Math.round((el.currentTime / el.duration) * 100));
    updateProgress.mutate({
      lessonId: activeLessonId,
      dto: {
        lastPositionSec: currentSec,
        watchedPct,
      },
    });
  };

  if (courseQuery.isLoading) {
    return (
      <div className="rp-container py-10">
        <Skeleton variant="rect" className="h-96 rounded-2xl" />
      </div>
    );
  }

  if (courseQuery.isError || !course) {
    return (
      <div className="rp-container py-10 text-start">
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(courseQuery.error, t)}
        </Alert>
      </div>
    );
  }

  const displayCourseTitle =
    language === 'ar' && course.titleAr ? course.titleAr : course.title;
  const lessonDetail = lessonDetailQuery.data;
  const isActiveLessonCompleted =
    activeLessonId !== undefined && completedLessonIds.has(activeLessonId);
  const isLessonEnrollmentError =
    lessonDetailQuery.isError &&
    isApiClientError(lessonDetailQuery.error) &&
    (lessonDetailQuery.error.code === API_ERROR_CODES.NOT_ENROLLED ||
      lessonDetailQuery.error.status === 403);

  return (
    <div className="flex min-h-dvh flex-col bg-surface text-ink">
      <header className="sticky top-0 z-30 border-b border-border bg-surface-elevated">
        <div className="rp-container flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to={`/courses/${course.slug}`}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-ink-secondary hover:bg-surface-subtle hover:text-ink"
            >
              <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
              <span className="hidden sm:inline">
                {t('lms:player.backToCourse')}
              </span>
            </Link>
            <h1 className="truncate text-sm font-extrabold text-ink sm:text-base">
              {displayCourseTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            {progressPct >= 100 && (
              <Link
                to={ROUTES.ACCOUNT_CERTIFICATES}
                className="inline-flex items-center gap-1.5 rounded-lg bg-success-50 px-2.5 py-1.5 text-xs font-bold text-success-700 hover:bg-success-100"
              >
                <Award aria-hidden="true" className="h-4 w-4" />
                <span>{t('assessments:certificates.claimButton')}</span>
              </Link>
            )}
            <Badge variant="brand" dot>
              {t('lms:player.progressLabel', { pct: progressPct })}
            </Badge>
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      <div className="rp-container flex-1 py-6 space-y-5">
        {/* Workspace Switcher: Lessons vs Private Course Community */}
        <div
          role="tablist"
          aria-label={displayCourseTitle}
          className="inline-flex rounded-xl border border-border bg-surface-elevated p-1 shadow-2xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspaceTab === 'lessons'}
            onClick={() => switchWorkspaceTab('lessons')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors cursor-pointer sm:text-sm ${
              activeWorkspaceTab === 'lessons'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
            }`}
          >
            <BookOpen aria-hidden="true" className="h-4 w-4" />
            <span>{t('lms:community.lessonsTab')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeWorkspaceTab === 'community'}
            onClick={() => switchWorkspaceTab('community')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition-colors cursor-pointer sm:text-sm ${
              activeWorkspaceTab === 'community'
                ? 'bg-brand-600 text-white shadow-xs'
                : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
            }`}
          >
            <MessageSquare aria-hidden="true" className="h-4 w-4" />
            <span>{t('lms:community.communityTab')}</span>
          </button>
        </div>

        {activeWorkspaceTab === 'community' ? (
          <main id="main-content" className="min-w-0">
            <CourseCommunityPanel
              courseId={course.id}
              courseSlug={course.slug}
              courseInstructorId={course.instructorId}
              hasActiveEnrollment={hasActiveEnrollment}
              enrollmentLoading={enrollmentQuery.isLoading}
            />
          </main>
        ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
          <main id="main-content" className="min-w-0 space-y-6 text-start">
            {lessonDetailQuery.isLoading ? (
              <Skeleton variant="rect" className="h-80 rounded-2xl" />
            ) : lessonDetailQuery.isError ? (
              <Alert
                variant="danger"
                title={
                  isLessonEnrollmentError
                    ? t('lms:player.enrollmentRequiredTitle')
                    : undefined
                }
              >
                {getLocalizedApiErrorMessage(lessonDetailQuery.error, t)}
              </Alert>
            ) : !lessonDetail ? (
              <Alert variant="info">{t('lms:player.selectLessonPrompt')}</Alert>
            ) : (
              <>
                {lessonDetail.hasVideo && (
                  <Card className="overflow-hidden">
                    {playbackQuery.isLoading ? (
                      <Skeleton variant="rect" className="aspect-video w-full" />
                    ) : playbackQuery.isError ? (
                      <div className="p-6">
                        <Alert variant="danger">
                          {getLocalizedApiErrorMessage(playbackQuery.error, t)}
                        </Alert>
                      </div>
                    ) : safePlaybackUrl ? (
                      <video
                        ref={videoRef}
                        controls
                        src={safePlaybackUrl}
                        onLoadedMetadata={applyResumePosition}
                        onTimeUpdate={handleVideoTimeUpdate}
                        onEnded={handleVideoEnded}
                        className="aspect-video w-full bg-black"
                      />
                    ) : (
                      <div className="p-6">
                        <Alert variant="info">
                          {t('lms:player.videoUnavailable')}
                        </Alert>
                      </div>
                    )}
                  </Card>
                )}

                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <CardTitle as="h2" className="text-xl">
                        {language === 'ar' && lessonDetail.titleAr
                          ? lessonDetail.titleAr
                          : lessonDetail.title}
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        {isActiveLessonCompleted && (
                          <Badge variant="success" dot>
                            {t('lms:player.completedBadge')}
                          </Badge>
                        )}
                        {hasActiveEnrollment &&
                          (lessonDetail.type === 'article' ||
                            lessonDetail.type === 'resource_pack') && (
                            <Button
                              size="sm"
                              variant={
                                isActiveLessonCompleted ? 'outline' : 'primary'
                              }
                              loading={updateProgress.isPending}
                              onClick={() => void handleMarkComplete()}
                            >
                              {t('lms:player.markComplete')}
                            </Button>
                          )}
                      </div>
                    </div>
                    {hasActiveEnrollment &&
                      lessonDetail.type === 'video' &&
                      !isActiveLessonCompleted && (
                        <p className="mt-2 text-xs text-ink-muted">
                          {t('lms:player.videoAutoCompleteHint')}
                        </p>
                      )}
                  </CardHeader>
                  {lessonDetail.articleContent && (
                    <CardContent>
                      <div className="whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                        {lessonDetail.articleContent}
                      </div>
                    </CardContent>
                  )}
                </Card>

                {lessonDetail.type === 'quiz' && (
                  <QuizRunnerPanel
                    lessonId={lessonDetail.id}
                    courseId={course.id}
                    hasActiveEnrollment={hasActiveEnrollment}
                  />
                )}

                {lessonDetail.type === 'assignment' && (
                  <AssignmentSubmissionPanel
                    lessonId={lessonDetail.id}
                    hasActiveEnrollment={hasActiveEnrollment}
                  />
                )}

                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <FileText aria-hidden="true" className="h-4 w-4 text-brand-600" />
                      <span>{t('lms:player.resourcesTitle')}</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {lessonDetail.resources.length === 0 ? (
                      <p className="text-sm text-ink-muted">
                        {t('lms:player.noResources')}
                      </p>
                    ) : (
                      <ul className="space-y-2">
                        {lessonDetail.resources.map((res, idx) => {
                          if (!isSafeAssetUrl(res.url)) return null;
                          return (
                            <li
                              key={`${res.title}-${idx}`}
                              className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Badge variant="neutral" size="sm">
                                  {t(`lms:player.resourceKinds.${res.kind}`)}
                                </Badge>
                                <span className="truncate font-medium text-ink">
                                  {res.title}
                                </span>
                              </div>
                              <a
                                href={res.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                              >
                                <Download aria-hidden="true" className="h-3.5 w-3.5" />
                                <span>{t('lms:player.downloadResource')}</span>
                              </a>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </main>

          <aside>
            <Card className="sticky top-20 text-start">
              <CardHeader>
                <CardTitle className="text-base">
                  {t('lms:player.syllabusHeading')}
                </CardTitle>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full bg-brand-600 transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {(course.sections ?? []).map((section) => (
                  <div key={section.id} className="space-y-1.5">
                    <p className="text-xs font-bold uppercase tracking-wide text-ink-muted">
                      {language === 'ar' && section.titleAr
                        ? section.titleAr
                        : section.title}
                    </p>
                    <ul className="space-y-1">
                      {section.lessons.map((lesson) => {
                        const isSelected = lesson.id === activeLessonId;
                        const isDone = completedLessonIds.has(lesson.id);
                        return (
                          <li key={lesson.id}>
                            <button
                              type="button"
                              onClick={() => {
                                hasUserSelectedLessonRef.current = true;
                                setActiveLessonId(lesson.id);
                              }}
                              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-brand-50 text-brand-800'
                                  : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                              }`}
                            >
                              {isDone ? (
                                <CheckCircle2
                                  aria-hidden="true"
                                  className="h-4 w-4 shrink-0 text-success-700"
                                />
                              ) : lesson.hasVideo ? (
                                <PlayCircle
                                  aria-hidden="true"
                                  className="h-4 w-4 shrink-0 text-brand-600"
                                />
                              ) : (
                                <Circle
                                  aria-hidden="true"
                                  className="h-4 w-4 shrink-0 text-ink-muted"
                                />
                              )}
                              <span className="truncate">
                                {language === 'ar' && lesson.titleAr
                                  ? lesson.titleAr
                                  : lesson.title}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </CardContent>
            </Card>
          </aside>
        </div>
        )}
      </div>
    </div>
  );
}
