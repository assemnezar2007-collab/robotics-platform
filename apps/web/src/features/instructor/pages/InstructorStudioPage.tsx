import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  FileText,
  Film,
  GraduationCap,
  Layers,
  Plus,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  COURSE_DOMAINS,
  COURSE_LEVELS,
  LESSON_RESOURCE_KINDS,
  createCourseRequestSchema,
  createLessonRequestSchema,
  createSectionRequestSchema,
  egpToPiasters,
  toSlug,
  type CourseDomain,
  type CourseDto,
  type CourseLevel,
  type CoursePricingType,
  type LessonResourceKind,
  type SectionWithLessonsDto,
  type VideoAssetDto,
} from '@robotics-platform/shared';
import { isApiClientError } from '../../../api';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  Modal,
  Select,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import {
  AssignmentBuilderModal,
  QuizBuilderModal,
} from '../../assessments/components/LessonAssessmentBuilderModals';
import { useCategoriesQuery } from '../../catalog/hooks/use-catalog';
import {
  useCourseDetailQuery,
  useCreateCourseMutation,
  useCreateLessonMutation,
  useCreateSectionMutation,
  useDeleteLessonMutation,
  useDeleteSectionMutation,
  useInstructorCoursesQuery,
  useReorderLessonsMutation,
  useReorderSectionsMutation,
  useSubmitCourseReviewMutation,
  useUploadVideoMutation,
} from '../../courses/hooks/use-courses';

const STRICT_EGP_REGEX = /^\d{1,8}(?:\.\d{1,2})?$/;

type EditableLessonType =
  | 'video'
  | 'article'
  | 'quiz'
  | 'assignment'
  | 'resource_pack';

interface DraftResourceRow {
  title: string;
  kind: LessonResourceKind;
  url: string;
}

export function InstructorStudioPage() {
  const { t, i18n } = useTranslation([
    'lms',
    'common',
    'validation',
    'errors',
    'assessments',
  ]);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();

  const [quizBuilderTarget, setQuizBuilderTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  const [assignmentBuilderTarget, setAssignmentBuilderTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const coursesQuery = useInstructorCoursesQuery();
  const categoriesQuery = useCategoriesQuery({ type: 'course' });
  const createCourse = useCreateCourseMutation();
  const submitReview = useSubmitCourseReviewMutation();
  const createSection = useCreateSectionMutation();
  const deleteSection = useDeleteSectionMutation();
  const reorderSections = useReorderSectionsMutation();
  const createLesson = useCreateLessonMutation();
  const deleteLesson = useDeleteLessonMutation();
  const reorderLessons = useReorderLessonsMutation();
  const uploadVideo = useUploadVideoMutation();

  const [selectedSlug, setSelectedSlug] = useState<string | undefined>(
    undefined,
  );
  const selectedCourseQuery = useCourseDetailQuery(selectedSlug);

  // Create Course modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [titleAr, setTitleAr] = useState('');
  const [slug, setSlug] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [domain, setDomain] = useState<CourseDomain>('embedded');
  const [level, setLevel] = useState<CourseLevel>('beginner');
  const [pricingType, setPricingType] = useState<CoursePricingType>('free');
  const [priceEgp, setPriceEgp] = useState('0');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Add Section modal state
  const [sectionTarget, setSectionTarget] = useState<CourseDto | null>(null);
  const [sectionTitle, setSectionTitle] = useState('');
  const [sectionError, setSectionError] = useState<string | null>(null);

  // Add Lesson modal state
  const [lessonTarget, setLessonTarget] = useState<{
    courseId: string;
    section: SectionWithLessonsDto;
  } | null>(null);
  const [lessonTitle, setLessonTitle] = useState('');
  const [lessonSlug, setLessonSlug] = useState('');
  const [lessonType, setLessonType] = useState<EditableLessonType>('video');
  const [lessonFreePreview, setLessonFreePreview] = useState(false);
  const [lessonArticle, setLessonArticle] = useState('');
  const [uploadedAsset, setUploadedAsset] = useState<VideoAssetDto | null>(
    null,
  );
  const [lessonResources, setLessonResources] = useState<DraftResourceRow[]>(
    [],
  );
  const [lessonFieldErrors, setLessonFieldErrors] = useState<
    Record<string, string>
  >({});
  const [lessonFormError, setLessonFormError] = useState<string | null>(null);

  const categories = categoriesQuery.data ?? [];
  const courses = coursesQuery.data ?? [];

  useEffect(() => {
    if (createOpen && !categoryId && categories[0]) {
      setCategoryId(categories[0].id);
    }
  }, [createOpen, categoryId, categories]);

  const openCreateModal = () => {
    setTitle('');
    setTitleAr('');
    setSlug('');
    setSubtitle('');
    setDescription('');
    setCategoryId(categories[0]?.id ?? '');
    setDomain('embedded');
    setLevel('beginner');
    setPricingType('free');
    setPriceEgp('0');
    setFieldErrors({});
    setFormError(null);
    setCreateOpen(true);
  };

  const openLessonModal = (
    courseId: string,
    section: SectionWithLessonsDto,
  ) => {
    setLessonTarget({ courseId, section });
    setLessonTitle('');
    setLessonSlug('');
    setLessonType('video');
    setLessonFreePreview(false);
    setLessonArticle('');
    setUploadedAsset(null);
    setLessonResources([]);
    setLessonFieldErrors({});
    setLessonFormError(null);
  };

  const handleCreateCourse = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    let pricePiasters = 0;
    if (pricingType === 'paid') {
      const trimmedPrice = priceEgp.trim();
      const parsedNumber = STRICT_EGP_REGEX.test(trimmedPrice)
        ? Number(trimmedPrice)
        : Number.NaN;
      pricePiasters = Number.isFinite(parsedNumber)
        ? egpToPiasters(parsedNumber)
        : -1;
    }

    const parsed = createCourseRequestSchema.safeParse({
      title,
      ...(titleAr.trim() ? { titleAr: titleAr.trim() } : {}),
      slug: slug.trim() || toSlug(title),
      subtitle,
      description,
      categoryId,
      domain,
      level,
      language,
      pricingType,
      price: pricePiasters,
    });

    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    try {
      const created = await createCourse.mutateAsync(parsed.data);
      notify({
        variant: 'success',
        title: t('lms:studio.courseCreated'),
      });
      setCreateOpen(false);
      setSelectedSlug(created.slug);
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) setFieldErrors(apiFields);
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleAddSection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!sectionTarget) return;
    setSectionError(null);

    const parsed = createSectionRequestSchema.safeParse({
      title: sectionTitle,
    });
    if (!parsed.success) {
      const mapped = mapZodErrorsToFields(parsed.error, t);
      setSectionError(mapped.title ?? t('validation:required'));
      return;
    }

    try {
      await createSection.mutateAsync({
        courseId: sectionTarget.id,
        dto: parsed.data,
      });
      notify({
        variant: 'success',
        title: t('lms:studio.sectionCreated'),
      });
      setSectionTarget(null);
      setSectionTitle('');
    } catch (error) {
      setSectionError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleVideoFileSelect = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file || !lessonTarget) return;
    setLessonFormError(null);
    setUploadedAsset(null);
    try {
      const asset = await uploadVideo.mutateAsync({
        courseId: lessonTarget.courseId,
        file,
      });
      setUploadedAsset(asset);
      notify({
        variant: 'success',
        title: t('lms:studio.videoUploaded'),
      });
    } catch (error) {
      setUploadedAsset(null);
      setLessonFormError(
        isApiClientError(error)
          ? getLocalizedApiErrorMessage(error, t)
          : t('lms:studio.videoFailed'),
      );
    }
  };

  const handleAddLesson = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!lessonTarget) return;
    setLessonFormError(null);

    const cleanedResources = lessonResources
      .filter((r) => r.title.trim() || r.url.trim())
      .map((r) => ({
        title: r.title.trim(),
        kind: r.kind,
        url: r.url.trim(),
      }));

    const parsed = createLessonRequestSchema.safeParse({
      title: lessonTitle,
      slug: lessonSlug.trim() || toSlug(lessonTitle),
      type: lessonType,
      isFreePreview: lessonFreePreview,
      ...(lessonType === 'video' && uploadedAsset
        ? {
            videoAssetId: uploadedAsset.id,
            durationSec: uploadedAsset.durationSec,
          }
        : {}),
      ...(lessonArticle.trim()
        ? { articleContent: lessonArticle.trim() }
        : {}),
      resources: cleanedResources,
    });

    if (!parsed.success) {
      const mapped = mapZodErrorsToFields(parsed.error, t);
      setLessonFieldErrors(mapped);
      const visibleKeys = new Set([
        'title',
        'slug',
        'articleContent',
        'resources',
      ]);
      const hiddenError = Object.entries(mapped).find(
        ([k]) => !visibleKeys.has(k),
      );
      if (hiddenError) {
        setLessonFormError(hiddenError[1]);
      }
      return;
    }

    setLessonFieldErrors({});
    try {
      await createLesson.mutateAsync({
        sectionId: lessonTarget.section.id,
        dto: parsed.data,
      });
      notify({
        variant: 'success',
        title: t('lms:studio.lessonCreated'),
      });
      setLessonTarget(null);
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) setLessonFieldErrors(apiFields);
      setLessonFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleMoveSection = async (
    courseId: string,
    sections: SectionWithLessonsDto[],
    index: number,
    direction: -1 | 1,
  ) => {
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= sections.length) return;
    const ids = sections.map((s) => s.id);
    const tmp = ids[index]!;
    ids[index] = ids[swapIdx]!;
    ids[swapIdx] = tmp;

    try {
      await reorderSections.mutateAsync({ courseId, sectionIds: ids });
      notify({ variant: 'success', title: t('lms:studio.reorderedSuccess') });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleMoveLesson = async (
    section: SectionWithLessonsDto,
    index: number,
    direction: -1 | 1,
  ) => {
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= section.lessons.length) return;
    const ids = section.lessons.map((l) => l.id);
    const tmp = ids[index]!;
    ids[index] = ids[swapIdx]!;
    ids[swapIdx] = tmp;

    try {
      await reorderLessons.mutateAsync({
        sectionId: section.id,
        lessonIds: ids,
      });
      notify({ variant: 'success', title: t('lms:studio.reorderedSuccess') });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleDeleteSection = async (sectionId: string) => {
    try {
      await deleteSection.mutateAsync(sectionId);
      notify({ variant: 'info', title: t('lms:studio.sectionDeleted') });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleDeleteLesson = async (lessonId: string) => {
    try {
      await deleteLesson.mutateAsync(lessonId);
      notify({ variant: 'info', title: t('lms:studio.lessonDeleted') });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleSubmitReview = async (courseId: string) => {
    try {
      await submitReview.mutateAsync(courseId);
      notify({
        variant: 'success',
        title: t('lms:studio.submittedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const selectedCourse = selectedCourseQuery.data;
  const builderSections = selectedCourse?.sections ?? [];

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">
            {t('lms:studio.title')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('lms:studio.subtitle')}
          </p>
        </div>
        <Button startIcon={<Plus className="h-4 w-4" />} onClick={openCreateModal}>
          {t('lms:studio.createCourse')}
        </Button>
      </div>

      {coursesQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {coursesQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(coursesQuery.error, t)}
        </Alert>
      )}

      {!coursesQuery.isLoading &&
        !coursesQuery.isError &&
        courses.length === 0 && (
          <EmptyState
            icon={<GraduationCap className="h-6 w-6" />}
            title={t('lms:studio.emptyTitle')}
            description={t('lms:studio.emptyDescription')}
            action={
              <Button
                startIcon={<Plus className="h-4 w-4" />}
                onClick={openCreateModal}
              >
                {t('lms:studio.createCourse')}
              </Button>
            }
          />
        )}

      {!coursesQuery.isLoading &&
        !coursesQuery.isError &&
        courses.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            {courses.map((course) => {
              const isSelected = selectedSlug === course.slug;
              return (
                <Card
                  key={course.id}
                  className={isSelected ? 'ring-2 ring-brand-500' : undefined}
                >
                  <CardHeader>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge
                        variant={
                          course.status === 'published'
                            ? 'success'
                            : course.status === 'pending_review'
                              ? 'info'
                              : 'warning'
                        }
                        dot
                      >
                        {t(`lms:studio.statuses.${course.status}`)}
                      </Badge>
                      <span className="font-mono text-xs text-ink-muted">
                        {course.pricingType === 'free'
                          ? t('lms:catalog.freeBadge')
                          : formatEgp(course.price, language)}
                      </span>
                    </div>
                    <CardTitle>
                      {language === 'ar' && course.titleAr
                        ? course.titleAr
                        : course.title}
                    </CardTitle>
                    <CardDescription>
                      {language === 'ar' && course.subtitleAr
                        ? course.subtitleAr
                        : course.subtitle}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="text-xs text-ink-muted">
                    {t('lms:catalog.lessonsCount', {
                      count: course.stats.totalLessons,
                    })}
                  </CardContent>
                  <CardFooter className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant={isSelected ? 'secondary' : 'outline'}
                      startIcon={<Layers className="h-3.5 w-3.5" />}
                      onClick={() =>
                        setSelectedSlug(isSelected ? undefined : course.slug)
                      }
                    >
                      {isSelected
                        ? t('lms:studio.closeCurriculum')
                        : t('lms:studio.manageCurriculum')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      startIcon={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => {
                        setSectionTarget(course);
                        setSectionTitle('');
                        setSectionError(null);
                      }}
                    >
                      {t('lms:studio.addSection')}
                    </Button>
                    {course.status === 'draft' && (
                      <Button
                        size="sm"
                        variant="primary"
                        startIcon={<Send className="h-3.5 w-3.5" />}
                        loading={submitReview.isPending}
                        onClick={() => void handleSubmitReview(course.id)}
                      >
                        {t('lms:studio.submitReview')}
                      </Button>
                    )}
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}

      {/* Course Builder Workspace */}
      {selectedSlug && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>
                  {t('lms:studio.curriculumTitle')}
                  {selectedCourse
                    ? ` — ${language === 'ar' && selectedCourse.titleAr ? selectedCourse.titleAr : selectedCourse.title}`
                    : ''}
                </CardTitle>
              </div>
              {selectedCourse && (
                <Button
                  size="sm"
                  startIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setSectionTarget(selectedCourse);
                    setSectionTitle('');
                    setSectionError(null);
                  }}
                >
                  {t('lms:studio.addSection')}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {selectedCourseQuery.isLoading && (
              <Skeleton variant="rect" className="h-40 rounded-lg" />
            )}
            {selectedCourseQuery.isError && (
              <Alert variant="danger">
                {getLocalizedApiErrorMessage(selectedCourseQuery.error, t)}
              </Alert>
            )}
            {!selectedCourseQuery.isLoading &&
              selectedCourse &&
              builderSections.length === 0 && (
                <p className="text-sm text-ink-muted">
                  {t('lms:studio.noSectionsYet')}
                </p>
              )}
            {!selectedCourseQuery.isLoading &&
              selectedCourse &&
              builderSections.map((section, secIdx) => (
                <div
                  key={section.id}
                  className="space-y-3 rounded-xl border border-border bg-surface-subtle/40 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-ink">
                      {secIdx + 1}.{' '}
                      {language === 'ar' && section.titleAr
                        ? section.titleAr
                        : section.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${t('lms:studio.moveUp')} ${section.title}`}
                        disabled={secIdx === 0 || reorderSections.isPending}
                        onClick={() =>
                          void handleMoveSection(
                            selectedCourse.id,
                            builderSections,
                            secIdx,
                            -1,
                          )
                        }
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${t('lms:studio.moveDown')} ${section.title}`}
                        disabled={
                          secIdx === builderSections.length - 1 ||
                          reorderSections.isPending
                        }
                        onClick={() =>
                          void handleMoveSection(
                            selectedCourse.id,
                            builderSections,
                            secIdx,
                            1,
                          )
                        }
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        startIcon={<Plus className="h-3.5 w-3.5" />}
                        onClick={() =>
                          openLessonModal(selectedCourse.id, section)
                        }
                      >
                        {t('lms:studio.addLesson')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`${t('lms:studio.deleteSection')} ${section.title}`}
                        disabled={deleteSection.isPending}
                        onClick={() => void handleDeleteSection(section.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                      </Button>
                    </div>
                  </div>

                  {section.lessons.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      {t('lms:studio.noLessonsInSection')}
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {section.lessons.map((lesson, lessonIdx) => (
                        <li
                          key={lesson.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-elevated px-3 py-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            {lesson.hasVideo ? (
                              <Film
                                aria-hidden="true"
                                className="h-4 w-4 text-brand-600"
                              />
                            ) : (
                              <FileText
                                aria-hidden="true"
                                className="h-4 w-4 text-ink-muted"
                              />
                            )}
                            <span className="font-semibold text-ink">
                              {language === 'ar' && lesson.titleAr
                                ? lesson.titleAr
                                : lesson.title}
                            </span>
                            {lesson.isFreePreview && (
                              <Badge variant="success" size="sm">
                                {t('lms:detail.freePreviewBadge')}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-1">
                            {lesson.type === 'quiz' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setQuizBuilderTarget({
                                    id: lesson.id,
                                    title: lesson.title,
                                  })
                                }
                              >
                                {t('assessments:quiz.builderButton')}
                              </Button>
                            )}
                            {lesson.type === 'assignment' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setAssignmentBuilderTarget({
                                    id: lesson.id,
                                    title: lesson.title,
                                  })
                                }
                              >
                                {t('assessments:assignment.builderButton')}
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${t('lms:studio.moveUp')} ${lesson.title}`}
                              disabled={
                                lessonIdx === 0 || reorderLessons.isPending
                              }
                              onClick={() =>
                                void handleMoveLesson(section, lessonIdx, -1)
                              }
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${t('lms:studio.moveDown')} ${lesson.title}`}
                              disabled={
                                lessonIdx === section.lessons.length - 1 ||
                                reorderLessons.isPending
                              }
                              onClick={() =>
                                void handleMoveLesson(section, lessonIdx, 1)
                              }
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`${t('lms:studio.deleteLesson')} ${lesson.title}`}
                              disabled={deleteLesson.isPending}
                              onClick={() => void handleDeleteLesson(lesson.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
          </CardContent>
        </Card>
      )}

      {/* Create Course Modal */}
      <Modal
        open={createOpen}
        onClose={() => !createCourse.isPending && setCreateOpen(false)}
        title={t('lms:studio.createCourse')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={createCourse.isPending}
        size="lg"
      >
        <form
          noValidate
          onSubmit={(e) => void handleCreateCourse(e)}
          className="space-y-4"
        >
          {formError && <Alert variant="danger">{formError}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('lms:studio.fields.title')}
              error={fieldErrors.title}
              required
            >
              <Input
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setSlug(toSlug(e.target.value));
                }}
              />
            </FormField>
            <FormField
              label={t('lms:studio.fields.titleAr')}
              error={fieldErrors.titleAr}
            >
              <Input
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('lms:studio.fields.slug')}
              error={fieldErrors.slug}
              required
            >
              <Input value={slug} onChange={(e) => setSlug(e.target.value)} />
            </FormField>
            <FormField
              label={t('lms:studio.fields.category')}
              error={fieldErrors.categoryId}
              required
            >
              <Select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                options={categories.map((c) => ({
                  value: c.id,
                  label: language === 'ar' && c.nameAr ? c.nameAr : c.name,
                }))}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField label={t('lms:studio.fields.domain')}>
              <Select
                value={domain}
                onChange={(e) => setDomain(e.target.value as CourseDomain)}
                options={COURSE_DOMAINS.map((d) => ({
                  value: d,
                  label: t(`lms:catalog.domains.${d}`),
                }))}
              />
            </FormField>
            <FormField label={t('lms:studio.fields.level')}>
              <Select
                value={level}
                onChange={(e) => setLevel(e.target.value as CourseLevel)}
                options={COURSE_LEVELS.map((l) => ({
                  value: l,
                  label: t(`lms:catalog.levels.${l}`),
                }))}
              />
            </FormField>
            <FormField label={t('lms:studio.fields.pricingType')}>
              <Select
                value={pricingType}
                onChange={(e) =>
                  setPricingType(e.target.value as CoursePricingType)
                }
                options={[
                  { value: 'free', label: t('lms:catalog.pricing.free') },
                  { value: 'paid', label: t('lms:catalog.pricing.paid') },
                ]}
              />
            </FormField>
          </div>

          {pricingType === 'paid' && (
            <FormField
              label={t('lms:studio.fields.priceEgp')}
              error={fieldErrors.price}
              required
            >
              <Input
                type="number"
                step="0.01"
                min="0"
                value={priceEgp}
                onChange={(e) => setPriceEgp(e.target.value)}
              />
            </FormField>
          )}

          <FormField
            label={t('lms:studio.fields.subtitle')}
            error={fieldErrors.subtitle}
            required
          >
            <Input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
            />
          </FormField>

          <FormField
            label={t('lms:studio.fields.description')}
            error={fieldErrors.description}
            required
          >
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={createCourse.isPending}
              onClick={() => setCreateOpen(false)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={createCourse.isPending}>
              {t('common:actions.save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Section Modal */}
      <Modal
        open={sectionTarget !== null}
        onClose={() => !createSection.isPending && setSectionTarget(null)}
        title={t('lms:studio.addSection')}
        description={sectionTarget?.title}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={createSection.isPending}
      >
        <form
          noValidate
          onSubmit={(e) => void handleAddSection(e)}
          className="space-y-4"
        >
          <FormField
            label={t('lms:studio.fields.sectionTitle')}
            error={sectionError ?? undefined}
            required
          >
            <Input
              value={sectionTitle}
              onChange={(e) => setSectionTitle(e.target.value)}
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={createSection.isPending}
              onClick={() => setSectionTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={createSection.isPending}>
              {t('common:actions.save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Lesson Modal (with Video Uploader + Status Polling + Resource Attachments) */}
      <Modal
        open={lessonTarget !== null}
        onClose={() =>
          !createLesson.isPending &&
          !uploadVideo.isPending &&
          setLessonTarget(null)
        }
        title={t('lms:studio.addLesson')}
        description={lessonTarget?.section.title}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={createLesson.isPending || uploadVideo.isPending}
        size="lg"
      >
        <form
          noValidate
          onSubmit={(e) => void handleAddLesson(e)}
          className="space-y-4"
        >
          {lessonFormError && <Alert variant="danger">{lessonFormError}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('lms:studio.fields.lessonTitle')}
              error={lessonFieldErrors.title}
              required
            >
              <Input
                value={lessonTitle}
                onChange={(e) => {
                  setLessonTitle(e.target.value);
                  setLessonSlug(toSlug(e.target.value));
                }}
              />
            </FormField>
            <FormField
              label={t('lms:studio.fields.lessonSlug')}
              error={lessonFieldErrors.slug}
              required
            >
              <Input
                value={lessonSlug}
                onChange={(e) => setLessonSlug(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('lms:studio.fields.lessonType')}>
              <Select
                value={lessonType}
                onChange={(e) =>
                  setLessonType(e.target.value as EditableLessonType)
                }
                options={[
                  { value: 'video', label: t('lms:studio.lessonTypes.video') },
                  {
                    value: 'article',
                    label: t('lms:studio.lessonTypes.article'),
                  },
                  {
                    value: 'quiz',
                    label: t('lms:studio.lessonTypes.quiz'),
                  },
                  {
                    value: 'assignment',
                    label: t('lms:studio.lessonTypes.assignment'),
                  },
                  {
                    value: 'resource_pack',
                    label: t('lms:studio.lessonTypes.resource_pack'),
                  },
                ]}
              />
            </FormField>

            <div className="flex items-end pb-2">
              <label className="inline-flex items-center gap-2 text-sm font-medium text-ink">
                <input
                  type="checkbox"
                  checked={lessonFreePreview}
                  onChange={(e) => setLessonFreePreview(e.target.checked)}
                />
                <span>{t('lms:studio.fields.isFreePreview')}</span>
              </label>
            </div>
          </div>

          {lessonType === 'video' && (
            <div className="space-y-2 rounded-lg border border-border bg-surface-subtle/50 p-3">
              <label className="block text-xs font-bold text-ink">
                {t('lms:studio.fields.videoFile')}
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="file"
                  aria-label={t('lms:studio.fields.videoFile')}
                  accept="video/mp4,video/webm,video/quicktime"
                  disabled={uploadVideo.isPending}
                  onChange={(e) => void handleVideoFileSelect(e)}
                  className="text-xs text-ink-secondary"
                />
                {uploadVideo.isPending && (
                  <Badge variant="info">
                    <Upload className="me-1 h-3 w-3" />
                    {t('lms:studio.videoUploading')}
                  </Badge>
                )}
                {uploadedAsset && !uploadVideo.isPending && (
                  <Badge variant="success" dot>
                    <CheckCircle2 className="me-1 h-3 w-3" />
                    {t('lms:studio.videoReady')}
                  </Badge>
                )}
              </div>
            </div>
          )}

          <FormField
            label={t('lms:studio.fields.articleContent')}
            error={lessonFieldErrors.articleContent}
          >
            <Input
              value={lessonArticle}
              onChange={(e) => setLessonArticle(e.target.value)}
            />
          </FormField>

          <div className="space-y-2 rounded-lg border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-ink">
                {t('lms:studio.resourcesHeading')}
              </span>
              <Button
                size="sm"
                variant="outline"
                startIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  setLessonResources((prev) => [
                    ...prev,
                    { title: '', kind: 'datasheet', url: '' },
                  ])
                }
              >
                {t('lms:studio.attachResource')}
              </Button>
            </div>

            {lessonFieldErrors.resources && (
              <p role="alert" className="text-xs font-medium text-danger-700">
                {lessonFieldErrors.resources}
              </p>
            )}

            {lessonResources.map((row, idx) => (
              <div
                key={idx}
                className="grid gap-2 sm:grid-cols-[1fr_140px_1fr_auto]"
              >
                <Input
                  aria-label={t('lms:studio.fields.resourceTitle')}
                  placeholder={t('lms:studio.fields.resourceTitle')}
                  value={row.title}
                  onChange={(e) =>
                    setLessonResources((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, title: e.target.value } : item,
                      ),
                    )
                  }
                />
                <Select
                  aria-label={t('lms:studio.fields.resourceKind')}
                  value={row.kind}
                  onChange={(e) =>
                    setLessonResources((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? {
                              ...item,
                              kind: e.target.value as LessonResourceKind,
                            }
                          : item,
                      ),
                    )
                  }
                  options={LESSON_RESOURCE_KINDS.map((k) => ({
                    value: k,
                    label: t(`lms:player.resourceKinds.${k}`),
                  }))}
                />
                <Input
                  aria-label={t('lms:studio.fields.resourceUrl')}
                  placeholder="https://..."
                  value={row.url}
                  onChange={(e) =>
                    setLessonResources((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, url: e.target.value } : item,
                      ),
                    )
                  }
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setLessonResources((prev) =>
                      prev.filter((_, i) => i !== idx),
                    )
                  }
                >
                  {t('lms:studio.removeResource')}
                </Button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={createLesson.isPending || uploadVideo.isPending}
              onClick={() => setLessonTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              type="submit"
              loading={createLesson.isPending}
              disabled={uploadVideo.isPending}
            >
              {t('common:actions.save')}
            </Button>
          </div>
        </form>
      </Modal>

      <QuizBuilderModal
        open={quizBuilderTarget !== null}
        lessonId={quizBuilderTarget?.id}
        lessonTitle={quizBuilderTarget?.title ?? ''}
        onClose={() => setQuizBuilderTarget(null)}
      />

      <AssignmentBuilderModal
        open={assignmentBuilderTarget !== null}
        lessonId={assignmentBuilderTarget?.id}
        lessonTitle={assignmentBuilderTarget?.title ?? ''}
        onClose={() => setAssignmentBuilderTarget(null)}
      />
    </div>
  );
}
