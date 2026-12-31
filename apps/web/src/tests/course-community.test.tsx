import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CURRENCY_EGP,
  ROLE_PERMISSIONS,
  type AuthSessionResponseDto,
  type CommunityMembersResponseDto,
  type CommunityMessageDto,
  type CourseDto,
  type EnrollmentDto,
} from '@robotics-platform/shared';
import { App } from '../App';
import { createAuthSessionController, type LockManagerLike } from '../auth';
import { setAppLanguage } from '../i18n';

const mockLockManager: LockManagerLike = {
  async request<T>(
    _name: string,
    _options: { mode: 'exclusive' | 'shared' },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> {
    return callback({});
  },
};

function toUrl(input: RequestInfo | URL): URL {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  return new URL(raw, 'http://localhost');
}

function okResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { requestId: 'req-community-test', timestamp: new Date().toISOString() },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function errorResponse(code: string, message: string, status: number): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      meta: { requestId: 'req-community-err' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

const COURSE_ID = '507f1f77bcf86cd799439101';
const INSTRUCTOR_ID = '507f1f77bcf86cd799439010';
const STUDENT_ID = '507f1f77bcf86cd799439012';

const SAMPLE_COURSE: CourseDto = {
  id: COURSE_ID,
  title: 'ESP32 & IoT Lab',
  titleAr: 'البرنامج العملي في ESP32 و IoT',
  slug: 'esp32-iot-lab',
  subtitle: 'Build real IoT systems',
  subtitleAr: 'بناء أنظمة إنترنت أشياء حقيقية',
  description: 'Complete practical course',
  descriptionAr: 'دورة عملية متكاملة',
  instructorId: INSTRUCTOR_ID,
  categoryId: '507f1f77bcf86cd799439020',
  domain: 'iot',
  level: 'beginner',
  language: 'ar',
  thumbnailUrl: null,
  promoVideoAssetId: null,
  pricingType: 'free',
  price: 0,
  salePrice: null,
  currency: CURRENCY_EGP,
  status: 'published',
  prerequisites: [],
  learningOutcomes: ['Build ESP32 telemetry'],
  hardwareRequirements: [],
  completionRules: {
    minVideoWatchPct: 80,
    requireAllQuizzesPass: false,
    requireAllAssignmentsPass: false,
  },
  stats: {
    totalLessons: 1,
    totalDurationSec: 600,
    enrollmentCount: 15,
    averageRating: 5,
    reviewCount: 2,
  },
  tags: ['esp32', 'iot'],
  publishedAt: '2026-12-01T08:00:00.000Z',
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
  sections: [],
};

const STUDENT_SESSION: AuthSessionResponseDto = {
  user: {
    id: STUDENT_ID,
    email: 'student@robotics.example',
    firstName: 'أحمد',
    lastName: 'عادل',
    roles: ['student', 'customer'],
    preferredLanguage: 'ar',
    status: 'active',
    isEmailVerified: true,
    lastLoginAt: '2026-12-31T08:00:00.000Z',
    createdAt: '2026-12-01T08:00:00.000Z',
    updatedAt: '2026-12-31T08:00:00.000Z',
  },
  permissions: [...ROLE_PERMISSIONS.student, ...ROLE_PERMISSIONS.customer],
  token: {
    accessToken: 'jwt-student-community',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const ENROLLMENT: EnrollmentDto = {
  id: '507f1f77bcf86cd799439301',
  userId: STUDENT_ID,
  courseId: COURSE_ID,
  orderId: null,
  source: 'free',
  status: 'active',
  progressPct: 30,
  completedLessonsCount: 1,
  lastAccessedLessonId: null,
  enrolledAt: '2026-12-10T08:00:00.000Z',
  completedAt: null,
  expiresAt: null,
};

const INITIAL_MESSAGES: CommunityMessageDto[] = [
  {
    id: '507f1f77bcf86cd799439701',
    courseId: COURSE_ID,
    sender: {
      id: INSTRUCTOR_ID,
      firstName: 'عاصم',
      lastName: 'المدرّب',
      avatarUrl: null,
      roles: ['instructor'],
      isCourseInstructor: true,
    },
    text: 'أهلاً بكم في مجتمع دورة ESP32 — شاركوا صور دوائركم هنا!',
    attachments: [
      {
        kind: 'audio',
        fileName: 'welcome-voice.webm',
        mimeType: 'audio/webm',
        sizeBytes: 32000,
        durationSec: 18,
        url: '/api/v1/storage/local/download/signed-voice-token',
        urlExpiresAt: '2026-12-31T15:00:00.000Z',
      },
    ],
    replyTo: null,
    isDeleted: false,
    createdAt: '2026-12-31T10:00:00.000Z',
    updatedAt: '2026-12-31T10:00:00.000Z',
  },
];

const SAMPLE_MEMBERS: CommunityMembersResponseDto = {
  totalMembers: 2,
  members: [
    {
      id: INSTRUCTOR_ID,
      firstName: 'عاصم',
      lastName: 'المدرّب',
      avatarUrl: null,
      roles: ['instructor'],
      isCourseInstructor: true,
    },
    {
      id: STUDENT_ID,
      firstName: 'أحمد',
      lastName: 'عادل',
      avatarUrl: null,
      roles: ['student', 'customer'],
      isCourseInstructor: false,
    },
  ],
};

describe('Per-Course Private Community Chat (Text, Images, Videos & Voice Notes)', () => {
  beforeEach(async () => {
    await setAppLanguage('ar');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows enrolled students to open Course Community, play voice notes, send messages, and delete their own messages', async () => {
    const user = userEvent.setup();
    const messages = [...INITIAL_MESSAGES];
    const postedPayloads: unknown[] = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = toUrl(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(STUDENT_SESSION);
      }
      if (url.pathname === `/api/v1/courses/${SAMPLE_COURSE.slug}`) {
        return okResponse(SAMPLE_COURSE);
      }
      if (url.pathname === `/api/v1/enrollments/me/${COURSE_ID}`) {
        return okResponse({ enrollment: ENROLLMENT, lessonsProgress: [] });
      }
      if (
        url.pathname === `/api/v1/courses/${COURSE_ID}/community/messages` &&
        method === 'GET'
      ) {
        return okResponse({ items: messages, hasMore: false, nextBefore: null });
      }
      if (url.pathname === `/api/v1/courses/${COURSE_ID}/community/members`) {
        return okResponse(SAMPLE_MEMBERS);
      }
      if (
        url.pathname === `/api/v1/courses/${COURSE_ID}/community/messages` &&
        method === 'POST'
      ) {
        const body = JSON.parse(String(init?.body ?? '{}'));
        postedPayloads.push(body);
        const created: CommunityMessageDto = {
          id: '507f1f77bcf86cd799439702',
          courseId: COURSE_ID,
          sender: {
            id: STUDENT_ID,
            firstName: 'أحمد',
            lastName: 'عادل',
            avatarUrl: null,
            roles: ['student', 'customer'],
            isCourseInstructor: false,
          },
          text: body.text,
          attachments: [],
          replyTo: body.replyToMessageId
            ? {
                id: INITIAL_MESSAGES[0]!.id,
                senderName: 'عاصم المدرّب',
                textSnippet: INITIAL_MESSAGES[0]!.text,
                attachmentKind: 'audio',
                isDeleted: false,
              }
            : null,
          isDeleted: false,
          createdAt: '2026-12-31T10:05:00.000Z',
          updatedAt: '2026-12-31T10:05:00.000Z',
        };
        messages.push(created);
        return okResponse(created, 201);
      }
      if (
        url.pathname ===
          `/api/v1/courses/${COURSE_ID}/community/messages/507f1f77bcf86cd799439702` &&
        method === 'DELETE'
      ) {
        const idx = messages.findIndex(
          (m) => m.id === '507f1f77bcf86cd799439702',
        );
        if (idx >= 0) {
          messages[idx] = {
            ...messages[idx]!,
            isDeleted: true,
            text: '',
            attachments: [],
          };
          return okResponse(messages[idx]);
        }
      }
      return okResponse({});
    }) as unknown as typeof fetch;

    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={controller}
        router="memory"
        initialEntries={[`/learn/${SAMPLE_COURSE.slug}?tab=community`]}
      />,
    );

    // Community title, instructor message, voice note duration, and roster rendered
    expect(await screen.findByText('مجتمع الدورة الخاص')).toBeInTheDocument();
    expect(
      await screen.findByText(
        'أهلاً بكم في مجتمع دورة ESP32 — شاركوا صور دوائركم هنا!',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('00:18')).toBeInTheDocument();
    expect(await screen.findByText('أحمد عادل')).toBeInTheDocument();

    // Reply to instructor message and send text
    await user.click(screen.getByRole('button', { name: 'رد' }));
    const composer = screen.getByPlaceholderText('اكتب رسالتك لأعضاء الدورة...');
    await user.type(composer, 'وصلت حساس الحرارة بنجاح على ESP32!');
    await user.click(screen.getByRole('button', { name: 'إرسال' }));

    await waitFor(() => {
      expect(postedPayloads).toEqual([
        {
          text: 'وصلت حساس الحرارة بنجاح على ESP32!',
          attachments: [],
          replyToMessageId: INITIAL_MESSAGES[0]!.id,
        },
      ]);
    });

    expect(
      await screen.findByText('وصلت حساس الحرارة بنجاح على ESP32!'),
    ).toBeInTheDocument();

    // Delete own message via confirmation dialog
    await user.click(screen.getByRole('button', { name: 'حذف' }));
    const deleteButtons = screen.getAllByRole('button', { name: 'حذف' });
    await user.click(deleteButtons[deleteButtons.length - 1]!);

    expect(await screen.findByText('تم حذف هذه الرسالة')).toBeInTheDocument();
  });

  it('locks Course Community for authenticated students who are NOT enrolled in the course', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = toUrl(input);
      if (url.pathname === '/api/v1/auth/refresh') {
        return okResponse(STUDENT_SESSION);
      }
      if (url.pathname === `/api/v1/courses/${SAMPLE_COURSE.slug}`) {
        return okResponse(SAMPLE_COURSE);
      }
      if (url.pathname === `/api/v1/enrollments/me/${COURSE_ID}`) {
        return errorResponse('NOT_ENROLLED', 'Not enrolled', 404);
      }
      return errorResponse('NOT_ENROLLED', 'Not enrolled', 403);
    }) as unknown as typeof fetch;

    const controller = createAuthSessionController({
      fetchImpl: fetchMock,
      lockManager: mockLockManager,
    });

    render(
      <App
        authController={controller}
        router="memory"
        initialEntries={[`/learn/${SAMPLE_COURSE.slug}?tab=community`]}
      />,
    );

    expect(
      await screen.findByText('مجتمع الدورة للمشتركين فقط'),
    ).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText('اكتب رسالتك لأعضاء الدورة...'),
    ).not.toBeInTheDocument();
  });
});
