import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ROLE_PERMISSIONS,
  type AssignmentDto,
  type AssignmentSubmissionDto,
  type AuthSessionResponseDto,
  type CertificateDto,
  type PublicCertificateVerificationDto,
  type QuizAttemptDto,
  type ReviewDto,
  type StudentQuizDto,
} from '@robotics-platform/shared';
import { createAppQueryClient } from '../api';
import {
  AuthProvider,
  createAuthSessionController,
  type LockManagerLike,
} from '../auth';
import { ToastProvider } from '../components/ui';
import { AssignmentSubmissionPanel } from '../features/assessments/components/AssignmentSubmissionPanel';
import { QuizRunnerPanel } from '../features/assessments/components/QuizRunnerPanel';
import { ReviewsSection } from '../features/assessments/components/ReviewsSection';
import { CertificateVerifyPage } from '../features/assessments/pages/CertificateVerifyPage';
import { InstructorGradingPage } from '../features/assessments/pages/InstructorGradingPage';
import { MyCertificatesPage } from '../features/assessments/pages/MyCertificatesPage';
import { i18n, setAppLanguage } from '../i18n';

const SAMPLE_QUIZ: StudentQuizDto = {
  id: 'quiz-1',
  courseId: 'course-1',
  lessonId: 'lesson-q1',
  title: 'PID Control Checkpoint',
  instructions: 'Answer all questions accurately.',
  timeLimitSec: 300,
  passingScorePct: 70,
  maxAttempts: 3,
  shuffleQuestions: false,
  showCorrectAnswersAfter: true,
  totalPoints: 20,
  questions: [
    {
      id: 'q1',
      type: 'single_choice',
      prompt: 'Which PID term eliminates steady-state error?',
      codeSnippet: null,
      imageUrl: null,
      options: [
        { id: 'p', text: 'Proportional' },
        { id: 'i', text: 'Integral' },
      ],
      numericUnit: null,
      points: 10,
    },
    {
      id: 'q2',
      type: 'numeric',
      prompt: 'Enter Ohm law current (mA) for 5V / 250 Ohm:',
      codeSnippet: null,
      imageUrl: null,
      options: [],
      numericUnit: 'mA',
      points: 10,
    },
  ],
};

const SAMPLE_ASSIGNMENT: AssignmentDto = {
  id: 'assign-1',
  courseId: 'course-1',
  lessonId: 'lesson-a1',
  title: 'STM32 Motor Driver Lab',
  instructions: 'Submit your PID firmware Git repository and tuning notes.',
  allowedTypes: ['text_report', 'repo_url'],
  maxScore: 100,
  passingScore: 60,
  rubric: [{ criterion: 'Stability', maxPoints: 100, description: 'Low overshoot' }],
  attachmentUrls: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const mockLockManager: LockManagerLike = {
  async request<T>(
    _name: string,
    _options: { mode: 'exclusive' | 'shared' },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> {
    return callback({});
  },
};

function renderWithProviders(ui: React.ReactElement, initialRoute = '/') {
  const queryClient = createAppQueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const controller = createAuthSessionController({
    lockManager: mockLockManager,
    fetchImpl: (input, init) => globalThis.fetch(input, init),
  });
  return render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider controller={controller}>
          <ToastProvider>
            <MemoryRouter initialEntries={[initialRoute]}>{ui}</MemoryRouter>
          </ToastProvider>
        </AuthProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  );
}

function jsonEnvelope(data: unknown, status = 200) {
  return new Response(
    JSON.stringify({
      success: status >= 200 && status < 300,
      data,
      meta: { timestamp: new Date().toISOString(), requestId: 'req-test' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function authSessionResponse() {
  const session: AuthSessionResponseDto = {
    user: {
      id: '507f1f77bcf86cd799439011',
      email: 'student@robotics.test',
      firstName: 'Salma',
      lastName: 'Ali',
      roles: ['student', 'customer'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      lastLoginAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    permissions: [
      ...ROLE_PERMISSIONS.student,
      ...ROLE_PERMISSIONS.customer,
    ],
    token: {
      accessToken: 'test-access-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  };
  return jsonEnvelope(session);
}

describe('Phase 5 Frontend: Quizzes, Assignments, Grading, Certificates & Reviews', () => {
  beforeEach(async () => {
    await setAppLanguage('en', { persist: false });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs a timed quiz attempt, submits answers, and displays server-graded score & explanations', async () => {
    const user = userEvent.setup();
    const inProgressAttempt: QuizAttemptDto = {
      id: 'att-1',
      quizId: 'quiz-1',
      courseId: 'course-1',
      userId: 'u-1',
      attemptNumber: 1,
      status: 'in_progress',
      answers: [],
      scoreEarned: 0,
      maxScore: 20,
      scorePct: 0,
      passed: false,
      startedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      submittedAt: null,
    };
    const gradedAttempt: QuizAttemptDto = {
      ...inProgressAttempt,
      status: 'submitted',
      scoreEarned: 20,
      scorePct: 100,
      passed: true,
      submittedAt: new Date().toISOString(),
      answers: [
        {
          questionId: 'q1',
          selectedOptionIds: ['i'],
          numericValue: null,
          isCorrect: true,
          pointsEarned: 10,
          explanation: 'Integral accumulates steady-state error.',
        },
        {
          questionId: 'q2',
          selectedOptionIds: [],
          numericValue: 20,
          isCorrect: true,
          pointsEarned: 10,
          explanation: '5 / 250 = 20 mA.',
        },
      ],
    };

    const submittedPayloads: unknown[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/auth/refresh')) {
        return jsonEnvelope({ error: { code: 'UNAUTHORIZED' } }, 401);
      }
      if (url.includes('/lessons/lesson-q1/quiz')) {
        return jsonEnvelope(SAMPLE_QUIZ);
      }
      if (url.includes('/quizzes/quiz-1/attempts/me')) {
        return jsonEnvelope(submittedPayloads.length > 0 ? [gradedAttempt] : []);
      }
      if (url.includes('/quizzes/quiz-1/attempts') && method === 'POST') {
        return jsonEnvelope(inProgressAttempt, 201);
      }
      if (url.includes('/quiz-attempts/att-1/submit') && method === 'POST') {
        submittedPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return jsonEnvelope(gradedAttempt, 200);
      }
      return jsonEnvelope({});
    });

    renderWithProviders(
      <QuizRunnerPanel
        lessonId="lesson-q1"
        courseId="course-1"
        hasActiveEnrollment={true}
      />,
    );

    expect(await screen.findByText('PID Control Checkpoint')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Start Quiz Attempt/i }));

    expect(
      await screen.findByText(/Which PID term eliminates steady-state error/i),
    ).toBeInTheDocument();

    await user.click(screen.getByLabelText('Integral'));
    await user.type(screen.getByPlaceholderText(/Enter numeric value/i), '20');
    await user.click(screen.getByRole('button', { name: /Submit Answers/i }));

    const scoreMatches = await screen.findAllByText(
      /Score: 20 \/ 20 \(100%\)/i,
    );
    expect(scoreMatches.length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(/Integral accumulates steady-state error/i),
    ).toBeInTheDocument();
    expect(submittedPayloads).toHaveLength(1);
  });

  it('submits a lab assignment and grades it from the Instructor Grading Queue', async () => {
    const user = userEvent.setup();
    const submissions: AssignmentSubmissionDto[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/auth/refresh')) {
        return jsonEnvelope({ error: { code: 'UNAUTHORIZED' } }, 401);
      }
      if (url.includes('/lessons/lesson-a1/assignment')) {
        return jsonEnvelope(SAMPLE_ASSIGNMENT);
      }
      if (url.endsWith('/assignments/assign-1') && method === 'GET') {
        return jsonEnvelope(SAMPLE_ASSIGNMENT);
      }
      if (url.includes('/assignments/assign-1/submissions/me')) {
        return jsonEnvelope(submissions);
      }
      if (url.includes('/assignments/assign-1/submissions') && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          textContent?: string;
          repoUrl?: string;
        };
        const created: AssignmentSubmissionDto = {
          id: 'sub-1',
          assignmentId: 'assign-1',
          courseId: 'course-1',
          userId: 'student-1',
          attemptNumber: 1,
          textContent: body.textContent ?? null,
          repoUrl: body.repoUrl ?? null,
          demoVideoUrl: null,
          attachments: [],
          status: 'submitted',
          rubricScores: [],
          totalScore: null,
          passed: false,
          instructorFeedback: null,
          gradedBy: null,
          gradedAt: null,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        submissions.push(created);
        return jsonEnvelope(created, 201);
      }
      if (url.includes('/instructor/submissions')) {
        return jsonEnvelope(submissions);
      }
      if (url.includes('/submissions/sub-1/grade') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          totalScore: number;
          instructorFeedback: string;
          rubricScores?: Array<{ criterion: string; points: number; comment?: string }>;
        };
        submissions[0] = {
          ...submissions[0]!,
          status: 'graded',
          rubricScores: (body.rubricScores ?? []).map((r) => ({
            criterion: r.criterion,
            points: r.points,
            comment: r.comment ?? null,
          })),
          totalScore: body.totalScore,
          passed: body.totalScore >= 60,
          instructorFeedback: body.instructorFeedback,
          gradedBy: 'inst-1',
          gradedAt: new Date().toISOString(),
        };
        return jsonEnvelope(submissions[0]);
      }
      return jsonEnvelope({});
    });

    const { unmount } = renderWithProviders(
      <AssignmentSubmissionPanel
        lessonId="lesson-a1"
        hasActiveEnrollment={true}
      />,
    );

    expect(await screen.findByText('STM32 Motor Driver Lab')).toBeInTheDocument();
    await user.type(
      screen.getByPlaceholderText(/Describe your circuit/i),
      'Tuned PID loop at 1kHz',
    );
    await user.type(
      screen.getByPlaceholderText(/github\.com/i),
      'https://github.com/student/stm32-pid',
    );
    await user.click(screen.getByRole('button', { name: /Submit Assignment/i }));

    expect(await screen.findByText(/Submission #1/i)).toBeInTheDocument();
    unmount();

    // Now render Instructor Grading Queue and grade the submission using rubric scorer
    renderWithProviders(<InstructorGradingPage />);
    expect(await screen.findByText(/Tuned PID loop at 1kHz/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Grade Submission/i }));
    const stabilityPoints = await screen.findByLabelText(/Stability points/i);
    await user.clear(stabilityPoints);
    await user.type(stabilityPoints, '92');
    await user.type(
      screen.getByPlaceholderText(/Highlight circuit\/firmware/i),
      'Clean PWM waveform and stable overshoot.',
    );
    await user.click(screen.getByRole('button', { name: /Save Grade/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Clean PWM waveform and stable overshoot/i),
      ).toBeInTheDocument();
      expect(submissions[0]?.totalScore).toBe(92);
      expect(submissions[0]?.rubricScores).toEqual([
        { criterion: 'Stability', points: 92, comment: null },
      ]);
    });
  });

  it('claims a certificate and renders public valid vs revoked verification statuses', async () => {
    const user = userEvent.setup();
    const earned: CertificateDto[] = [];
    const issuedCert: CertificateDto = {
      id: 'cert-1',
      certificateCode: 'RP-2026-ABCDE12345',
      userId: 'u-1',
      courseId: 'course-1',
      enrollmentId: 'enr-1',
      recipientName: 'Salma Ali',
      courseTitle: 'Autonomous Mobile Robotics',
      instructorName: 'Omar Hassan',
      issuedAt: new Date().toISOString(),
      status: 'valid',
      revokedAt: null,
      revocationReason: null,
    };

    const revokedPublic: PublicCertificateVerificationDto = {
      certificateCode: 'RP-2026-REVOKED999',
      recipientName: 'Salma Ali',
      courseTitle: 'Autonomous Mobile Robotics',
      instructorName: 'Omar Hassan',
      issuedAt: new Date().toISOString(),
      status: 'revoked',
      revokedAt: new Date().toISOString(),
      revocationReason: 'Academic integrity audit',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/auth/refresh')) {
        return authSessionResponse();
      }
      if (url.includes('/certificates/me')) {
        return jsonEnvelope(earned);
      }
      if (url.includes('/enrollments/me')) {
        return jsonEnvelope([
          {
            id: 'enr-1',
            userId: 'u-1',
            courseId: 'course-1',
            orderId: null,
            source: 'free',
            status: 'completed',
            progressPct: 100,
            completedLessonsCount: 2,
            lastAccessedLessonId: null,
            enrolledAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
            expiresAt: null,
          },
        ]);
      }
      if (url.includes('/courses/course-1/certificate/claim') && method === 'POST') {
        earned.push(issuedCert);
        return jsonEnvelope(issuedCert, 201);
      }
      if (url.includes('/certificates/verify/RP-2026-REVOKED999')) {
        return jsonEnvelope(revokedPublic);
      }
      return jsonEnvelope({});
    });

    const { unmount } = renderWithProviders(<MyCertificatesPage />);
    await user.click(
      await screen.findByRole('button', { name: /Claim Certificate/i }),
    );
    expect(await screen.findByText('RP-2026-ABCDE12345')).toBeInTheDocument();
    unmount();

    // Public verification reflects revoked status & reason immediately
    renderWithProviders(
      <Routes>
        <Route
          path="/certificates/verify/:code"
          element={<CertificateVerifyPage />}
        />
      </Routes>,
      '/certificates/verify/RP-2026-REVOKED999',
    );
    expect(await screen.findByText(/Certificate Revoked/i)).toBeInTheDocument();
    expect(screen.getByText(/Academic integrity audit/i)).toBeInTheDocument();
  });

  it('lists verified course reviews cleanly', async () => {
    const sampleReview: ReviewDto = {
      id: 'rev-1',
      targetType: 'course',
      targetId: 'course-1',
      userId: 'u-1',
      authorName: 'Salma Ali',
      rating: 5,
      title: 'Outstanding hands-on robotics labs',
      comment: 'Loved building the STM32 motor controller from scratch.',
      isVerifiedPurchase: true,
      status: 'published',
      createdAt: new Date().toISOString(),
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/auth/refresh')) {
        return jsonEnvelope({ error: { code: 'UNAUTHORIZED' } }, 401);
      }
      if (url.includes('/courses/course-1/reviews')) {
        return jsonEnvelope([sampleReview]);
      }
      return jsonEnvelope({});
    });

    renderWithProviders(
      <ReviewsSection
        targetType="course"
        targetId="course-1"
        averageRating={5}
        reviewCount={1}
      />,
    );

    expect(
      await screen.findByText('Outstanding hands-on robotics labs'),
    ).toBeInTheDocument();
    expect(screen.getByText('Verified')).toBeInTheDocument();
  });
});
