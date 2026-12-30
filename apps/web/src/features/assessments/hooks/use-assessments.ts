import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateAssignmentRequestDto,
  CreateQuizRequestDto,
  CreateReviewRequestDto,
  GradeSubmissionRequestDto,
  ListInstructorSubmissionsQueryDto,
  SubmitAssignmentRequestDto,
  SubmitQuizAttemptRequestDto,
} from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../api';
import { useAuth } from '../../../auth';
import { createAssessmentsApi } from '../api/assessments.api';

export function useAssessmentsApi() {
  const { apiClient } = useAuth();
  return useMemo(() => createAssessmentsApi(apiClient), [apiClient]);
}

export function useLessonQuizQuery(
  lessonId: string | undefined,
  enabled = true,
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.assessments.lessonQuiz(lessonId ?? ''),
    queryFn: ({ signal }) => api.getLessonQuiz(lessonId!, signal),
    enabled: Boolean(lessonId) && enabled,
  });
}

export function useLessonQuizManageQuery(
  lessonId: string | undefined,
  enabled = true,
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.assessments.lessonQuizManage(lessonId ?? ''),
    queryFn: ({ signal }) => api.getLessonQuizForInstructor(lessonId!, signal),
    enabled: Boolean(lessonId) && enabled,
  });
}

export function useMyQuizAttemptsQuery(
  quizId: string | undefined,
  enabled = true,
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.assessments.quizAttempts(quizId ?? ''),
    queryFn: ({ signal }) => api.listMyQuizAttempts(quizId!, signal),
    enabled: Boolean(quizId) && enabled,
  });
}

export function useUpsertLessonQuizMutation() {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      lessonId,
      dto,
    }: {
      lessonId: string;
      dto: CreateQuizRequestDto;
    }) => api.upsertLessonQuiz(lessonId, dto),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.assessments.lessonQuiz(vars.lessonId),
      });
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.assessments.lessonQuizManage(vars.lessonId),
      });
    },
  });
}

export function useStartQuizAttemptMutation(quizId: string | undefined) {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.startQuizAttempt(quizId!),
    onSettled: () => {
      if (quizId) {
        void queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.assessments.quizAttempts(quizId),
        });
      }
    },
  });
}

export function useSubmitQuizAttemptMutation(
  quizId: string | undefined,
  courseId: string | undefined,
) {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      attemptId,
      dto,
    }: {
      attemptId: string;
      dto: SubmitQuizAttemptRequestDto;
    }) => api.submitQuizAttempt(attemptId, dto),
    onSuccess: () => {
      if (courseId) {
        void queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.learning.courseEnrollment(courseId),
        });
      }
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.myEnrollments(),
      });
    },
    onSettled: () => {
      if (quizId) {
        void queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.assessments.quizAttempts(quizId),
        });
      }
    },
  });
}

export function useLessonAssignmentQuery(
  lessonId: string | undefined,
  enabled = true,
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.assessments.lessonAssignment(lessonId ?? ''),
    queryFn: ({ signal }) => api.getLessonAssignment(lessonId!, signal),
    enabled: Boolean(lessonId) && enabled,
  });
}

export function useAssignmentByIdQuery(
  assignmentId: string | undefined,
  enabled = true,
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.assessments.assignmentById(assignmentId ?? ''),
    queryFn: ({ signal }) => api.getAssignmentById(assignmentId!, signal),
    enabled: Boolean(assignmentId) && enabled,
  });
}

export function useMyAssignmentSubmissionsQuery(
  assignmentId: string | undefined,
  enabled = true,
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.assessments.assignmentSubmissions(assignmentId ?? ''),
    queryFn: ({ signal }) =>
      api.listMyAssignmentSubmissions(assignmentId!, signal),
    enabled: Boolean(assignmentId) && enabled,
  });
}

export function useUpsertLessonAssignmentMutation() {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      lessonId,
      dto,
    }: {
      lessonId: string;
      dto: CreateAssignmentRequestDto;
    }) => api.upsertLessonAssignment(lessonId, dto),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.assessments.lessonAssignment(vars.lessonId),
      });
    },
  });
}

export function useSubmitAssignmentMutation(assignmentId: string | undefined) {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: SubmitAssignmentRequestDto) =>
      api.submitAssignment(assignmentId!, dto),
    onSuccess: () => {
      if (assignmentId) {
        void queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.assessments.assignmentSubmissions(assignmentId),
        });
      }
    },
  });
}

export function useInstructorSubmissionsQuery(
  params: Partial<ListInstructorSubmissionsQueryDto> = {},
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.assessments.instructorSubmissions(
      params as Record<string, unknown>,
    ),
    queryFn: ({ signal }) => api.listInstructorSubmissions(params, signal),
  });
}

export function useGradeSubmissionMutation() {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      submissionId,
      dto,
    }: {
      submissionId: string;
      dto: GradeSubmissionRequestDto;
    }) => api.gradeAssignmentSubmission(submissionId, dto),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.assessments.all,
      });
    },
  });
}

export function useMyCertificatesQuery() {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.certificates.mine(),
    queryFn: ({ signal }) => api.listMyCertificates(signal),
  });
}

export function useClaimCertificateMutation() {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (courseId: string) => api.claimCourseCertificate(courseId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.certificates.mine(),
      });
    },
  });
}

export function useVerifyCertificateQuery(code: string | undefined) {
  const api = useAssessmentsApi();
  const trimmed = code?.trim() ?? '';
  return useQuery({
    queryKey: QUERY_KEYS.certificates.verify(trimmed.toUpperCase()),
    queryFn: ({ signal }) => api.verifyCertificateByCode(trimmed, signal),
    enabled: trimmed.length >= 4,
  });
}

export function useCourseReviewsQuery(courseId: string | undefined, page = 1) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.reviews.course(courseId ?? '', page),
    queryFn: ({ signal }) => api.listCourseReviews(courseId!, page, signal),
    enabled: Boolean(courseId),
  });
}

export function useCreateCourseReviewMutation(
  courseId: string,
  courseSlug?: string,
) {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateReviewRequestDto) =>
      api.createCourseReview(courseId, dto),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['reviews', 'course', courseId],
      });
      if (courseSlug) {
        void queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.lms.courseBySlug(courseSlug),
        });
      }
    },
  });
}

export function useProductReviewsQuery(
  productId: string | undefined,
  page = 1,
) {
  const api = useAssessmentsApi();
  return useQuery({
    queryKey: QUERY_KEYS.reviews.product(productId ?? '', page),
    queryFn: ({ signal }) => api.listProductReviews(productId!, page, signal),
    enabled: Boolean(productId),
  });
}

export function useCreateProductReviewMutation(
  productId: string,
  productSlug?: string,
) {
  const api = useAssessmentsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateReviewRequestDto) =>
      api.createProductReview(productId, dto),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['reviews', 'product', productId],
      });
      if (productSlug) {
        void queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.catalog.productBySlug(productSlug),
        });
      }
    },
  });
}
