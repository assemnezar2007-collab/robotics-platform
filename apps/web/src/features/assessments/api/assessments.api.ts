import type {
  AssignmentDto,
  AssignmentSubmissionDto,
  AssignmentUploadUrlRequestDto,
  AssignmentUploadUrlResponseDto,
  CertificateDto,
  CreateAssignmentRequestDto,
  CreateQuizRequestDto,
  CreateReviewRequestDto,
  GradeSubmissionRequestDto,
  InstructorQuizDto,
  ListInstructorSubmissionsQueryDto,
  PaginationMeta,
  PublicCertificateVerificationDto,
  QuizAttemptDto,
  ReviewDto,
  StudentQuizDto,
  SubmitAssignmentRequestDto,
  SubmitQuizAttemptRequestDto,
} from '@robotics-platform/shared';
import { resolveApiUrl, type ApiClient } from '../../../api';
import { isSafeAssetUrl } from '../../../lib/safe-url';

export function createAssessmentsApi(apiClient: ApiClient) {
  return {
    // --- Quizzes ---
    async getLessonQuiz(
      lessonId: string,
      signal?: AbortSignal,
    ): Promise<StudentQuizDto> {
      return apiClient.get<StudentQuizDto>(
        `/lessons/${encodeURIComponent(lessonId)}/quiz`,
        { ...(signal ? { signal } : {}) },
      );
    },

    async getLessonQuizForInstructor(
      lessonId: string,
      signal?: AbortSignal,
    ): Promise<InstructorQuizDto> {
      return apiClient.get<InstructorQuizDto>(
        `/lessons/${encodeURIComponent(lessonId)}/quiz/manage`,
        { ...(signal ? { signal } : {}) },
      );
    },

    async upsertLessonQuiz(
      lessonId: string,
      dto: CreateQuizRequestDto,
    ): Promise<InstructorQuizDto> {
      return apiClient.post<InstructorQuizDto>(
        `/lessons/${encodeURIComponent(lessonId)}/quiz`,
        dto,
      );
    },

    async startQuizAttempt(quizId: string): Promise<QuizAttemptDto> {
      return apiClient.post<QuizAttemptDto>(
        `/quizzes/${encodeURIComponent(quizId)}/attempts`,
        {},
      );
    },

    async submitQuizAttempt(
      attemptId: string,
      dto: SubmitQuizAttemptRequestDto,
    ): Promise<QuizAttemptDto> {
      return apiClient.post<QuizAttemptDto>(
        `/quiz-attempts/${encodeURIComponent(attemptId)}/submit`,
        dto,
      );
    },

    async listMyQuizAttempts(
      quizId: string,
      signal?: AbortSignal,
    ): Promise<QuizAttemptDto[]> {
      return apiClient.get<QuizAttemptDto[]>(
        `/quizzes/${encodeURIComponent(quizId)}/attempts/me`,
        { ...(signal ? { signal } : {}) },
      );
    },

    // --- Assignments ---
    async getLessonAssignment(
      lessonId: string,
      signal?: AbortSignal,
    ): Promise<AssignmentDto> {
      return apiClient.get<AssignmentDto>(
        `/lessons/${encodeURIComponent(lessonId)}/assignment`,
        { ...(signal ? { signal } : {}) },
      );
    },

    async getAssignmentById(
      assignmentId: string,
      signal?: AbortSignal,
    ): Promise<AssignmentDto> {
      return apiClient.get<AssignmentDto>(
        `/assignments/${encodeURIComponent(assignmentId)}`,
        { ...(signal ? { signal } : {}) },
      );
    },

    async upsertLessonAssignment(
      lessonId: string,
      dto: CreateAssignmentRequestDto,
    ): Promise<AssignmentDto> {
      return apiClient.post<AssignmentDto>(
        `/lessons/${encodeURIComponent(lessonId)}/assignment`,
        dto,
      );
    },

    async requestAssignmentUploadUrl(
      assignmentId: string,
      dto: AssignmentUploadUrlRequestDto,
    ): Promise<AssignmentUploadUrlResponseDto> {
      return apiClient.post<AssignmentUploadUrlResponseDto>(
        `/assignments/${encodeURIComponent(assignmentId)}/upload-url`,
        dto,
      );
    },

    async uploadAssignmentAttachment(
      assignmentId: string,
      file: File,
    ): Promise<{
      fileName: string;
      storageKey: string;
      mimeType: AssignmentUploadUrlRequestDto['mimeType'];
      sizeBytes: number;
    }> {
      const mimeType = file.type as AssignmentUploadUrlRequestDto['mimeType'];
      const intent = await this.requestAssignmentUploadUrl(assignmentId, {
        fileName: file.name,
        mimeType,
        sizeBytes: file.size,
      });

      const resolvedUrl = resolveApiUrl(intent.uploadUrl);
      if (!isSafeAssetUrl(resolvedUrl)) {
        throw new Error('Unsafe upload URL returned by server');
      }

      const putRes = await fetch(resolvedUrl, {
        method: intent.method,
        headers: {
          ...intent.headers,
          'Content-Type': file.type,
        },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(`Attachment upload failed (${putRes.status})`);
      }

      return {
        fileName: file.name,
        storageKey: intent.storageKey,
        mimeType,
        sizeBytes: file.size,
      };
    },

    async submitAssignment(
      assignmentId: string,
      dto: SubmitAssignmentRequestDto,
    ): Promise<AssignmentSubmissionDto> {
      return apiClient.post<AssignmentSubmissionDto>(
        `/assignments/${encodeURIComponent(assignmentId)}/submissions`,
        dto,
      );
    },

    async listMyAssignmentSubmissions(
      assignmentId: string,
      signal?: AbortSignal,
    ): Promise<AssignmentSubmissionDto[]> {
      return apiClient.get<AssignmentSubmissionDto[]>(
        `/assignments/${encodeURIComponent(assignmentId)}/submissions/me`,
        { ...(signal ? { signal } : {}) },
      );
    },

    async listInstructorSubmissions(
      params: Partial<ListInstructorSubmissionsQueryDto> = {},
      signal?: AbortSignal,
    ): Promise<{ items: AssignmentSubmissionDto[]; pagination?: PaginationMeta }> {
      const search = new URLSearchParams();
      if (params.courseId) search.set('courseId', params.courseId);
      if (params.status) search.set('status', params.status);
      if (params.page) search.set('page', String(params.page));
      if (params.limit) search.set('limit', String(params.limit));
      const qs = search.toString();
      const res = await apiClient.request<AssignmentSubmissionDto[]>(
        `/instructor/submissions${qs ? `?${qs}` : ''}`,
        { method: 'GET', ...(signal ? { signal } : {}) },
      );
      return {
        items: res.data,
        ...(res.meta.pagination ? { pagination: res.meta.pagination } : {}),
      };
    },

    async gradeAssignmentSubmission(
      submissionId: string,
      dto: GradeSubmissionRequestDto,
    ): Promise<AssignmentSubmissionDto> {
      return apiClient.patch<AssignmentSubmissionDto>(
        `/submissions/${encodeURIComponent(submissionId)}/grade`,
        dto,
      );
    },

    async getSubmissionAttachmentDownloadUrl(
      submissionId: string,
      attachmentIndex: number,
    ): Promise<{ downloadUrl: string; expiresAt: string }> {
      const data = await apiClient.get<{
        downloadUrl: string;
        expiresAt: string;
      }>(
        `/submissions/${encodeURIComponent(submissionId)}/attachments/${attachmentIndex}/download-url`,
      );
      return {
        downloadUrl: resolveApiUrl(data.downloadUrl),
        expiresAt: data.expiresAt,
      };
    },

    // --- Certificates ---
    async listMyCertificates(signal?: AbortSignal): Promise<CertificateDto[]> {
      return apiClient.get<CertificateDto[]>('/certificates/me', {
        ...(signal ? { signal } : {}),
      });
    },

    async claimCourseCertificate(courseId: string): Promise<CertificateDto> {
      return apiClient.post<CertificateDto>(
        `/courses/${encodeURIComponent(courseId)}/certificate/claim`,
        {},
      );
    },

    async verifyCertificateByCode(
      code: string,
      signal?: AbortSignal,
    ): Promise<PublicCertificateVerificationDto> {
      return apiClient.get<PublicCertificateVerificationDto>(
        `/certificates/verify/${encodeURIComponent(code.trim().toUpperCase())}`,
        { auth: false, ...(signal ? { signal } : {}) },
      );
    },

    // --- Reviews ---
    async listCourseReviews(
      courseId: string,
      page = 1,
      signal?: AbortSignal,
    ): Promise<{ items: ReviewDto[]; pagination?: PaginationMeta }> {
      const res = await apiClient.request<ReviewDto[]>(
        `/courses/${encodeURIComponent(courseId)}/reviews?page=${page}&limit=20`,
        { method: 'GET', auth: false, ...(signal ? { signal } : {}) },
      );
      return {
        items: res.data,
        ...(res.meta.pagination ? { pagination: res.meta.pagination } : {}),
      };
    },

    async createCourseReview(
      courseId: string,
      dto: CreateReviewRequestDto,
    ): Promise<ReviewDto> {
      return apiClient.post<ReviewDto>(
        `/courses/${encodeURIComponent(courseId)}/reviews`,
        dto,
      );
    },

    async listProductReviews(
      productId: string,
      page = 1,
      signal?: AbortSignal,
    ): Promise<{ items: ReviewDto[]; pagination?: PaginationMeta }> {
      const res = await apiClient.request<ReviewDto[]>(
        `/products/${encodeURIComponent(productId)}/reviews?page=${page}&limit=20`,
        { method: 'GET', auth: false, ...(signal ? { signal } : {}) },
      );
      return {
        items: res.data,
        ...(res.meta.pagination ? { pagination: res.meta.pagination } : {}),
      };
    },

    async createProductReview(
      productId: string,
      dto: CreateReviewRequestDto,
    ): Promise<ReviewDto> {
      return apiClient.post<ReviewDto>(
        `/products/${encodeURIComponent(productId)}/reviews`,
        dto,
      );
    },
  };
}
