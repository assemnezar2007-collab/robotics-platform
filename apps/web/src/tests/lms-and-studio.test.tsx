import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AssignableRole,
  type AuthSessionResponseDto,
  type CategoryDto,
  type CourseDto,
  type EnrollmentDto,
  type LessonDetailDto,
  type LessonPlaybackResponseDto,
  type Permission,
  type VideoAssetDto,
} from '@robotics-platform/shared';
import { App } from '../App';
import { ROUTES } from '../app/router/routes.constants';
import { createAuthSessionController, type LockManagerLike } from '../auth';

const mockLockManager: LockManagerLike = {
  async request<T>(
    _name: string,
    _options: { mode: 'exclusive' | 'shared' },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> {
    return callback({});
  },
};

function okResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { requestId: 'req-lms-test' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function errorResponse(code: string, message: string, status: number): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      meta: { requestId: 'req-lms-err' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function createSession(
  roles: AssignableRole[],
  permissions?: Permission[],
): AuthSessionResponseDto {
  const effectivePermissions =
    permissions ??
    Array.from(new Set(roles.flatMap((role) => [...ROLE_PERMISSIONS[role]])));
  return {
    user: {
      id: '507f1f77bcf86cd799439011',
      email: 'learner@robotics.example',
      firstName: 'Youssef',
      lastName: 'Kamal',
      roles,
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      lastLoginAt: '2026-12-28T10:00:00.000Z',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
    permissions: effectivePermissions,
    token: {
      accessToken: 'jwt-lms-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  };
}

const SAMPLE_CATEGORY: CategoryDto = {
  id: '507f1f77bcf86cd799439020',
  type: 'course',
  name: 'Embedded Systems',
  nameAr: 'الأنظمة المدمجة',
  slug: 'embedded-systems',
  parentId: null,
  ancestors: [],
  description: null,
  descriptionAr: null,
  iconUrl: null,
  sortOrder: 0,
  isActive: true,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const SAMPLE_COURSE: CourseDto = {
  id: '507f1f77bcf86cd799439030',
  title: 'STM32 Bare-Metal Mastery',
  titleAr: 'إتقان STM32 بدون مكتبات',
  slug: 'stm32-bare-metal-mastery',
  subtitle: 'Register-level firmware for Cortex-M microcontrollers',
  subtitleAr: null,
  description: 'Build reliable timers, DMA, and SPI drivers directly from reference manuals.',
  descriptionAr: null,
  instructorId: '507f1f77bcf86cd799439011',
  categoryId: SAMPLE_CATEGORY.id,
  domain: 'embedded',
  level: 'intermediate',
  language: 'en',
  thumbnailUrl: null,
  promoVideoAssetId: null,
  pricingType: 'free',
  price: 0,
  salePrice: null,
  currency: 'EGP',
  status: 'published',
  prerequisites: ['Basic C programming'],
  learningOutcomes: ['Configure clock trees and GPIO registers'],
  hardwareRequirements: [
    {
      productId: '507f1f77bcf86cd799439040',
      variantId: null,
      quantity: 1,
      isRequired: true,
      note: 'STM32F411 BlackPill + ST-Link V2',
    },
  ],
  completionRules: {
    minVideoWatchPct: 85,
    requireAllQuizzesPass: true,
    requireAllAssignmentsPass: true,
  },
  stats: {
    totalLessons: 2,
    totalDurationSec: 420,
    enrollmentCount: 15,
    averageRating: 4.9,
    reviewCount: 4,
  },
  tags: ['stm32', 'embedded'],
  publishedAt: '2026-12-10T10:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-10T10:00:00.000Z',
  sections: [
    {
      id: '507f1f77bcf86cd799439031',
      courseId: '507f1f77bcf86cd799439030',
      title: 'Week 1: Clock & GPIO',
      titleAr: null,
      description: null,
      sortOrder: 0,
      isPublished: true,
      lessons: [
        {
          id: '507f1f77bcf86cd799439032',
          courseId: '507f1f77bcf86cd799439030',
          sectionId: '507f1f77bcf86cd799439031',
          title: 'Course Overview (Preview)',
          titleAr: null,
          slug: 'course-overview-preview',
          type: 'video',
          sortOrder: 0,
          isFreePreview: true,
          isRequiredForCertificate: true,
          durationSec: 180,
          hasVideo: true,
          resourceCount: 1,
        },
        {
          id: '507f1f77bcf86cd799439033',
          courseId: '507f1f77bcf86cd799439030',
          sectionId: '507f1f77bcf86cd799439031',
          title: 'Register Map Lab Notes',
          titleAr: null,
          slug: 'register-map-lab-notes',
          type: 'article',
          sortOrder: 1,
          isFreePreview: false,
          isRequiredForCertificate: true,
          durationSec: 240,
          hasVideo: false,
          resourceCount: 2,
        },
      ],
    },
  ],
};

const SAMPLE_ENROLLMENT: EnrollmentDto = {
  id: '507f1f77bcf86cd799439050',
  userId: '507f1f77bcf86cd799439011',
  courseId: SAMPLE_COURSE.id,
  orderId: null,
  source: 'free',
  status: 'active',
  progressPct: 0,
  completedLessonsCount: 0,
  lastAccessedLessonId: null,
  enrolledAt: '2026-12-28T10:00:00.000Z',
  completedAt: null,
  expiresAt: null,
};

const SAMPLE_PLAYBACK: LessonPlaybackResponseDto = {
  lessonId: '507f1f77bcf86cd799439032',
  assetId: '507f1f77bcf86cd799439060',
  provider: 'local',
  playbackUrl: '/api/v1/videos/local/stream/signed-token',
  expiresAt: '2026-12-28T11:00:00.000Z',
  durationSec: 180,
  resumePositionSec: 0,
};

const SAMPLE_ARTICLE_DETAIL: LessonDetailDto = {
  id: '507f1f77bcf86cd799439033',
  courseId: SAMPLE_COURSE.id,
  sectionId: '507f1f77bcf86cd799439031',
  title: 'Register Map Lab Notes',
  titleAr: null,
  slug: 'register-map-lab-notes',
  type: 'article',
  sortOrder: 1,
  isFreePreview: false,
  isRequiredForCertificate: true,
  durationSec: 240,
  hasVideo: false,
  resourceCount: 2,
  videoAssetId: null,
  articleContent: 'Set RCC_AHB1ENR bit 2 to enable GPIOC peripheral clock.',
  resources: [
    {
      title: 'STM32F411 Reference Manual',
      kind: 'datasheet',
      url: 'https://st.example/rm0383.pdf',
    },
    {
      title: 'Unsafe Script Link',
      kind: 'other',
      url: 'javascript:alert(1)' as unknown as string,
    },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 3 LMS Storefront, Course Player, Instructor Course Builder & Admin Approvals', () => {
  it('lists published courses, previews free video lesson, and enrolls a student in a free course', async () => {
    const user = userEvent.setup();
    const studentSession = createSession(['student', 'customer']);
    let enrolled = false;

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(studentSession);
        }
        if (url.includes('/api/v1/courses?') || url.endsWith('/api/v1/courses')) {
          return okResponse([SAMPLE_COURSE]);
        }
        if (url.endsWith(`/api/v1/courses/${SAMPLE_COURSE.slug}`)) {
          return okResponse(SAMPLE_COURSE);
        }
        if (url.endsWith('/api/v1/enrollments/me')) {
          return okResponse(enrolled ? [SAMPLE_ENROLLMENT] : []);
        }
        if (url.endsWith(`/api/v1/enrollments/me/${SAMPLE_COURSE.id}`)) {
          return enrolled
            ? okResponse({ enrollment: SAMPLE_ENROLLMENT, lessonsProgress: [] })
            : errorResponse('RESOURCE_NOT_FOUND', 'Not found', 404);
        }
        if (
          method === 'POST' &&
          url.endsWith(`/api/v1/courses/${SAMPLE_COURSE.id}/enroll`)
        ) {
          enrolled = true;
          return okResponse(SAMPLE_ENROLLMENT, 201);
        }
        if (url.endsWith('/api/v1/lessons/507f1f77bcf86cd799439032/playback')) {
          return okResponse(SAMPLE_PLAYBACK);
        }
        if (url.endsWith('/api/v1/lessons/507f1f77bcf86cd799439032')) {
          return okResponse({
            ...SAMPLE_COURSE.sections![0]!.lessons[0]!,
            videoAssetId: SAMPLE_PLAYBACK.assetId,
            articleContent: null,
            resources: [],
          });
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.COURSES]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('STM32 Bare-Metal Mastery')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('link', { name: 'View curriculum' }));

    await waitFor(() => {
      expect(
        screen.getByText('STM32F411 BlackPill + ST-Link V2'),
      ).toBeInTheDocument();
      expect(screen.getByText('Basic C programming')).toBeInTheDocument();
    });

    // Open free preview modal
    await user.click(screen.getByRole('button', { name: 'Preview' }));
    await waitFor(() => {
      expect(screen.getByText('Free Lesson Preview')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Close dialog' }));

    // Enroll for free -> transitions to course player
    await user.click(screen.getByRole('button', { name: 'Enroll for Free' }));
    await waitFor(() => {
      expect(screen.getByText('Course Progress: 0%')).toBeInTheDocument();
    });
  });

  it('plays course lessons, respects FR-PRG-03 video resume & completion, marks article complete, and distinguishes 403 NOT_ENROLLED from 500 errors', async () => {
    const user = userEvent.setup();
    const studentSession = createSession(['student', 'customer']);
    let progressPct = 0;
    let endedProgressSent = false;
    let videoPlaybackFetchCount = 0;

    const validArticleDetail: LessonDetailDto = {
      ...SAMPLE_ARTICLE_DETAIL,
      resources: [SAMPLE_ARTICLE_DETAIL.resources[0]!],
    };

    const videoLessonDetail: LessonDetailDto = {
      ...SAMPLE_COURSE.sections![0]!.lessons[0]!,
      videoAssetId: SAMPLE_PLAYBACK.assetId,
      articleContent: null,
      resources: [],
    };

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(studentSession);
        }
        if (url.endsWith(`/api/v1/courses/${SAMPLE_COURSE.slug}`)) {
          return okResponse(SAMPLE_COURSE);
        }
        if (url.endsWith(`/api/v1/enrollments/me/${SAMPLE_COURSE.id}`)) {
          return okResponse({
            enrollment: {
              ...SAMPLE_ENROLLMENT,
              progressPct,
              lastAccessedLessonId: validArticleDetail.id,
            },
            lessonsProgress:
              progressPct > 0
                ? [
                    {
                      id: '507f1f77bcf86cd799439070',
                      enrollmentId: SAMPLE_ENROLLMENT.id,
                      userId: studentSession.user.id,
                      courseId: SAMPLE_COURSE.id,
                      lessonId: validArticleDetail.id,
                      status: 'completed',
                      lastPositionSec: 0,
                      maxWatchedPct: 100,
                      completedAt: '2026-12-28T10:15:00.000Z',
                      updatedAt: '2026-12-28T10:15:00.000Z',
                    },
                  ]
                : [],
          });
        }
        if (url.endsWith(`/api/v1/lessons/${validArticleDetail.id}`)) {
          return okResponse(validArticleDetail);
        }
        if (url.endsWith(`/api/v1/lessons/${videoLessonDetail.id}`)) {
          return okResponse(videoLessonDetail);
        }
        if (url.endsWith(`/api/v1/lessons/${videoLessonDetail.id}/playback`)) {
          videoPlaybackFetchCount += 1;
          return okResponse({
            ...SAMPLE_PLAYBACK,
            resumePositionSec: 45,
          });
        }
        if (
          method === 'PATCH' &&
          url.endsWith(`/api/v1/progress/lessons/${validArticleDetail.id}`)
        ) {
          progressPct = 50;
          return okResponse({
            lessonProgress: {
              id: '507f1f77bcf86cd799439070',
              enrollmentId: SAMPLE_ENROLLMENT.id,
              userId: studentSession.user.id,
              courseId: SAMPLE_COURSE.id,
              lessonId: validArticleDetail.id,
              status: 'completed',
              lastPositionSec: 0,
              maxWatchedPct: 100,
              completedAt: '2026-12-28T10:15:00.000Z',
              updatedAt: '2026-12-28T10:15:00.000Z',
            },
            courseProgressPct: 50,
            completedLessonsCount: 1,
          });
        }
        if (
          method === 'PATCH' &&
          url.endsWith(`/api/v1/progress/lessons/${videoLessonDetail.id}`)
        ) {
          endedProgressSent = true;
          progressPct = 100;
          return okResponse({
            lessonProgress: {
              id: '507f1f77bcf86cd799439071',
              enrollmentId: SAMPLE_ENROLLMENT.id,
              userId: studentSession.user.id,
              courseId: SAMPLE_COURSE.id,
              lessonId: videoLessonDetail.id,
              status: 'completed',
              lastPositionSec: 180,
              maxWatchedPct: 100,
              completedAt: '2026-12-28T10:20:00.000Z',
              updatedAt: '2026-12-28T10:20:00.000Z',
            },
            courseProgressPct: 100,
            completedLessonsCount: 2,
          });
        }
        return errorResponse('NOT_ENROLLED', 'Enrollment required', 403);
      },
      lockManager: mockLockManager,
    });

    const { container, unmount } = render(
      <App
        router="memory"
        initialEntries={[`/learn/${SAMPLE_COURSE.slug}`]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          'Set RCC_AHB1ENR bit 2 to enable GPIOC peripheral clock.',
        ),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('STM32F411 Reference Manual')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Mark Lesson Complete' }),
    );
    await waitFor(() => {
      expect(screen.getByText('Course Progress: 50%')).toBeInTheDocument();
    });

    // Switch to video lesson: no Mark Lesson Complete bypass button; resume seeks on loadedmetadata; ended reports 100%
    await user.click(
      screen.getByRole('button', { name: 'Course Overview (Preview)' }),
    );
    await waitFor(() => {
      expect(container.querySelector('video')).not.toBeNull();
    });
    expect(
      screen.queryByRole('button', { name: 'Mark Lesson Complete' }),
    ).not.toBeInTheDocument();

    const videoEl = container.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(videoEl, 'readyState', {
      configurable: true,
      value: 1,
    });
    Object.defineProperty(videoEl, 'duration', {
      configurable: true,
      value: 180,
    });
    fireEvent.loadedMetadata(videoEl);
    expect(videoEl.currentTime).toBe(45);

    fireEvent.ended(videoEl);
    await waitFor(() => {
      expect(endedProgressSent).toBe(true);
    });
    // Progress heartbeat must mark playback stale without refetching active video stream
    expect(videoPlaybackFetchCount).toBe(1);
    unmount();

    // Unenrolled student receives 403 NOT_ENROLLED alert with Enrollment Required title
    const blockedController = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(studentSession);
        }
        if (url.endsWith(`/api/v1/courses/${SAMPLE_COURSE.slug}`)) {
          return okResponse(SAMPLE_COURSE);
        }
        return errorResponse(
          'NOT_ENROLLED',
          'Active course enrollment is required',
          403,
        );
      },
      lockManager: mockLockManager,
    });

    const { unmount: unmountBlocked } = render(
      <App
        router="memory"
        initialEntries={[`/learn/${SAMPLE_COURSE.slug}`]}
        authController={blockedController}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Enrollment Required')).toBeInTheDocument();
    });
    unmountBlocked();

    // Non-403 server error must NOT show misleading "Enrollment Required" title
    const serverErrorController = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(studentSession);
        }
        if (url.endsWith(`/api/v1/courses/${SAMPLE_COURSE.slug}`)) {
          return okResponse(SAMPLE_COURSE);
        }
        return errorResponse('INTERNAL_SERVER_ERROR', 'Server fault', 500);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[`/learn/${SAMPLE_COURSE.slug}`]}
        authController={serverErrorController}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(
          'An unexpected server error occurred. Please try again later.',
        ),
      ).toBeInTheDocument();
    });
    expect(screen.queryByText('Enrollment Required')).not.toBeInTheDocument();
  });

  it('supports Instructor Course Builder: sections, reordering, video upload with status polling, lesson resources, and submit for review', async () => {
    const user = userEvent.setup();
    const instructorSession = createSession([
      'instructor',
      'student',
      'customer',
    ]);

    const draftCourse: CourseDto = {
      ...SAMPLE_COURSE,
      status: 'draft',
      sections: [
        {
          id: '507f1f77bcf86cd799439081',
          courseId: SAMPLE_COURSE.id,
          title: 'Section A',
          titleAr: null,
          description: null,
          sortOrder: 0,
          isPublished: true,
          lessons: [],
        },
        {
          id: '507f1f77bcf86cd799439082',
          courseId: SAMPLE_COURSE.id,
          title: 'Section B',
          titleAr: null,
          description: null,
          sortOrder: 1,
          isPublished: true,
          lessons: [],
        },
      ],
    };

    const uploadedVideo: VideoAssetDto = {
      id: '507f1f77bcf86cd799439090',
      ownerId: instructorSession.user.id,
      courseId: draftCourse.id,
      provider: 'local',
      providerAssetId: 'vid_local_uploaded_1',
      status: 'ready',
      durationSec: 150,
      thumbnailUrl: null,
      errorMessage: null,
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    };

    let reorderedPayload: string[] | null = null;
    let createdLessonPayload: Record<string, unknown> | null = null;
    let submitted = false;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      okResponse({ status: 'ready' }, 200),
    );

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(instructorSession);
        }
        if (url.endsWith('/api/v1/courses/instructor/mine')) {
          return okResponse([
            {
              ...draftCourse,
              status: submitted ? 'pending_review' : 'draft',
            },
          ]);
        }
        if (url.includes('/api/v1/categories')) {
          return okResponse([SAMPLE_CATEGORY]);
        }
        if (url.endsWith(`/api/v1/courses/${draftCourse.slug}`)) {
          return okResponse(draftCourse);
        }
        if (
          method === 'PATCH' &&
          url.endsWith(`/api/v1/courses/${draftCourse.id}/sections/reorder`)
        ) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as {
            sectionIds: string[];
          };
          reorderedPayload = parsed.sectionIds;
          draftCourse.sections = [
            draftCourse.sections![1]!,
            draftCourse.sections![0]!,
          ];
          return okResponse(draftCourse.sections);
        }
        if (method === 'POST' && url.endsWith('/api/v1/videos/upload-intent')) {
          return okResponse(
            {
              asset: { ...uploadedVideo, status: 'uploading' },
              uploadUrl: '/api/v1/videos/local/upload/signed-upload-token',
              method: 'PUT',
              headers: { 'Content-Type': 'video/mp4' },
              expiresAt: '2026-12-28T11:00:00.000Z',
            },
            201,
          );
        }
        if (url.endsWith(`/api/v1/videos/${uploadedVideo.id}/status`)) {
          return okResponse(uploadedVideo);
        }
        if (
          method === 'POST' &&
          url.includes('/api/v1/sections/') &&
          url.endsWith('/lessons')
        ) {
          createdLessonPayload = JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >;
          return okResponse(
            {
              id: '507f1f77bcf86cd799439095',
              courseId: draftCourse.id,
              sectionId: draftCourse.sections![0]!.id,
              title: String(createdLessonPayload.title),
              titleAr: null,
              slug: String(createdLessonPayload.slug),
              type: 'video',
              sortOrder: 0,
              isFreePreview: true,
              isRequiredForCertificate: true,
              durationSec: 150,
              hasVideo: true,
              resourceCount: 1,
              videoAssetId: uploadedVideo.id,
              articleContent: null,
              resources: [],
            },
            201,
          );
        }
        if (
          method === 'POST' &&
          url.endsWith(`/api/v1/courses/${draftCourse.id}/submit-review`)
        ) {
          submitted = true;
          return okResponse({ ...draftCourse, status: 'pending_review' });
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.INSTRUCTOR]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Course Builder' }),
      ).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Course Builder' }));
    await waitFor(() => {
      expect(screen.getByText('1. Section A')).toBeInTheDocument();
    });

    // Reorder Section A down
    await user.click(screen.getByRole('button', { name: 'Move Down Section A' }));
    await waitFor(() => {
      expect(reorderedPayload).toEqual([
        '507f1f77bcf86cd799439082',
        '507f1f77bcf86cd799439081',
      ]);
    });

    // Open Add Lesson modal on first section, upload video + attach resource + submit
    const addLessonButtons = screen.getAllByRole('button', {
      name: 'Add Lesson',
    });
    await user.click(addLessonButtons[0]!);

    await user.type(
      screen.getByLabelText(/Lesson Title/i),
      'PWM Motor Control',
    );
    const fileInput = screen.getByLabelText(/Lecture Video File/i);
    const videoFile = new File(['mock-mp4-bytes'], 'pwm.mp4', {
      type: 'video/mp4',
    });
    await user.upload(fileInput, videoFile);

    await waitFor(() => {
      expect(screen.getByText('Video Ready')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Add Resource' }));
    await user.type(
      screen.getByLabelText('Resource Title'),
      'H-Bridge Schematic',
    );
    // First test invalid javascript: URL renders visible inline validation alert
    await user.type(
      screen.getByLabelText('Resource URL'),
      'javascript:alert(1)',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(createdLessonPayload).toBeNull();

    // Replace with valid https URL and save cleanly
    await user.clear(screen.getByLabelText('Resource URL'));
    await user.type(
      screen.getByLabelText('Resource URL'),
      'https://robotics.example/hbridge.pdf',
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(createdLessonPayload).not.toBeNull();
    });
    expect(createdLessonPayload!.videoAssetId).toBe(uploadedVideo.id);
    expect(createdLessonPayload!.resources).toEqual([
      {
        title: 'H-Bridge Schematic',
        kind: 'datasheet',
        url: 'https://robotics.example/hbridge.pdf',
      },
    ]);

    // Submit course for review
    await user.click(
      screen.getByRole('button', { name: 'Submit for Review' }),
    );
    await waitFor(() => {
      expect(submitted).toBe(true);
    });
  });

  it('allows Admin with COURSES_PUBLISH to approve courses and blocks Admin without COURSES_PUBLISH', async () => {
    const user = userEvent.setup();
    const pendingCourse: CourseDto = {
      ...SAMPLE_COURSE,
      status: 'pending_review',
    };
    let statusUpdatedTo: string | null = null;

    const publisherAdmin = createSession(['admin'], [PERMISSIONS.COURSES_PUBLISH]);
    const publisherController = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(publisherAdmin);
        }
        if (url.includes('/api/v1/courses')) {
          if (method === 'PATCH' && url.endsWith('/status')) {
            const body = JSON.parse(String(init?.body ?? '{}')) as {
              status: string;
            };
            statusUpdatedTo = body.status;
            return okResponse({ ...pendingCourse, status: body.status });
          }
          return okResponse([
            {
              ...pendingCourse,
              status: statusUpdatedTo ?? 'pending_review',
            },
          ]);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_COURSES]}
        authController={publisherController}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Approve & Publish' }),
      ).toBeInTheDocument();
    });
    await user.click(
      screen.getByRole('button', { name: 'Approve & Publish' }),
    );
    await waitFor(() => {
      expect(statusUpdatedTo).toBe('published');
    });
    unmount();

    // Admin lacking COURSES_PUBLISH is redirected to /forbidden
    const restrictedAdmin = createSession(['admin'], [PERMISSIONS.USERS_READ_ANY]);
    const restrictedController = createAuthSessionController({
      fetchImpl: async (input) => {
        if (String(input).endsWith('/api/v1/auth/refresh')) {
          return okResponse(restrictedAdmin);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_COURSES]}
        authController={restrictedController}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Access denied' }),
      ).toBeInTheDocument();
    });
  });
});
