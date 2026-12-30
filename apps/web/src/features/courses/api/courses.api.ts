import {
  courseDtoSchema,
  enrollmentDtoSchema,
  lessonDetailDtoSchema,
  lessonPlaybackResponseSchema,
  lessonProgressDtoSchema,
  lessonSummaryDtoSchema,
  sectionWithLessonsDtoSchema,
  videoAssetDtoSchema,
  videoUploadIntentResponseSchema,
  type AdminUpdateCourseStatusDto,
  type CourseDomain,
  type CourseDto,
  type CourseLevel,
  type CoursePricingType,
  type CourseStatus,
  type CreateCourseRequestDto,
  type CreateLessonRequestDto,
  type CreateSectionRequestDto,
  type CreateVideoUploadIntentDto,
  type EnrollmentDto,
  type LessonDetailDto,
  type LessonPlaybackResponseDto,
  type LessonProgressDto,
  type LessonSummaryDto,
  type PaginationMeta,
  type SectionWithLessonsDto,
  type UpdateLessonProgressDto,
  type VideoAssetDto,
  type VideoUploadIntentResponseDto,
} from '@robotics-platform/shared';
import { z } from 'zod';
import {
  MalformedResponseError,
  resolveApiUrl,
  type ApiClient,
} from '../../../api';

export const LMS_ENDPOINTS = {
  courses: '/api/v1/courses',
  instructorCourses: '/api/v1/courses/instructor/mine',
  courseBySlug: (slug: string) =>
    `/api/v1/courses/${encodeURIComponent(slug)}`,
  courseSubmitReview: (id: string) =>
    `/api/v1/courses/${encodeURIComponent(id)}/submit-review`,
  courseStatus: (id: string) =>
    `/api/v1/courses/${encodeURIComponent(id)}/status`,
  courseSections: (courseId: string) =>
    `/api/v1/courses/${encodeURIComponent(courseId)}/sections`,
  reorderSections: (courseId: string) =>
    `/api/v1/courses/${encodeURIComponent(courseId)}/sections/reorder`,
  sectionById: (sectionId: string) =>
    `/api/v1/sections/${encodeURIComponent(sectionId)}`,
  sectionLessons: (sectionId: string) =>
    `/api/v1/sections/${encodeURIComponent(sectionId)}/lessons`,
  reorderLessons: (sectionId: string) =>
    `/api/v1/sections/${encodeURIComponent(sectionId)}/lessons/reorder`,
  courseEnroll: (courseId: string) =>
    `/api/v1/courses/${encodeURIComponent(courseId)}/enroll`,
  lessonById: (lessonId: string) =>
    `/api/v1/lessons/${encodeURIComponent(lessonId)}`,
  lessonPlayback: (lessonId: string) =>
    `/api/v1/lessons/${encodeURIComponent(lessonId)}/playback`,
  lessonProgress: (lessonId: string) =>
    `/api/v1/progress/lessons/${encodeURIComponent(lessonId)}`,
  myEnrollments: '/api/v1/enrollments/me',
  myCourseEnrollment: (courseId: string) =>
    `/api/v1/enrollments/me/${encodeURIComponent(courseId)}`,
  videoUploadIntent: '/api/v1/videos/upload-intent',
  videoStatus: (assetId: string) =>
    `/api/v1/videos/${encodeURIComponent(assetId)}/status`,
} as const;

export interface CourseListFilterParams {
  page?: number;
  limit?: number;
  q?: string;
  domain?: CourseDomain;
  level?: CourseLevel;
  pricingType?: CoursePricingType;
  status?: CourseStatus;
  sort?: string;
}

function buildQueryString(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function parseContract<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  label: string,
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new MalformedResponseError(
      200,
      `Unexpected response shape for ${label}.`,
      undefined,
      parsed.error,
    );
  }
  return parsed.data;
}

const courseListSchema = z.array(courseDtoSchema);
const sectionListSchema = z.array(sectionWithLessonsDtoSchema);
const lessonSummaryListSchema = z.array(lessonSummaryDtoSchema);
const enrollmentListSchema = z.array(enrollmentDtoSchema);
const enrollmentWithProgressSchema = z
  .object({
    enrollment: enrollmentDtoSchema,
    lessonsProgress: z.array(lessonProgressDtoSchema),
  })
  .strict();

const progressUpdateResponseSchema = z
  .object({
    lessonProgress: lessonProgressDtoSchema,
    courseProgressPct: z.number().min(0).max(100),
    completedLessonsCount: z.number().int().min(0),
  })
  .strict();

export function createCoursesApi(apiClient: ApiClient) {
  return {
    async listCourses(
      params: CourseListFilterParams = {},
      options?: { signal?: AbortSignal; auth?: boolean },
    ): Promise<{ items: CourseDto[]; pagination: PaginationMeta | undefined }> {
      const qs = buildQueryString(params as Record<string, unknown>);
      const res = await apiClient.request<unknown>(
        `${LMS_ENDPOINTS.courses}${qs}`,
        {
          method: 'GET',
          auth: options?.auth ?? false,
          signal: options?.signal,
        },
      );
      return {
        items: parseContract(courseListSchema, res.data, 'GET /api/v1/courses'),
        pagination: res.meta.pagination,
      };
    },

    async getCourseBySlug(
      slug: string,
      options?: { signal?: AbortSignal; auth?: boolean },
    ): Promise<CourseDto> {
      const data = await apiClient.get<unknown>(
        LMS_ENDPOINTS.courseBySlug(slug),
        { auth: options?.auth ?? false, signal: options?.signal },
      );
      return parseContract(
        courseDtoSchema,
        data,
        'GET /api/v1/courses/:slug',
      );
    },

    async listInstructorCourses(options?: {
      signal?: AbortSignal;
    }): Promise<CourseDto[]> {
      const data = await apiClient.get<unknown>(
        LMS_ENDPOINTS.instructorCourses,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        courseListSchema,
        data,
        'GET /api/v1/courses/instructor/mine',
      );
    },

    async createCourse(dto: CreateCourseRequestDto): Promise<CourseDto> {
      const data = await apiClient.post<unknown, CreateCourseRequestDto>(
        LMS_ENDPOINTS.courses,
        dto,
        { auth: true },
      );
      return parseContract(courseDtoSchema, data, 'POST /api/v1/courses');
    },

    async submitForReview(courseId: string): Promise<CourseDto> {
      const data = await apiClient.post<unknown>(
        LMS_ENDPOINTS.courseSubmitReview(courseId),
        undefined,
        { auth: true },
      );
      return parseContract(
        courseDtoSchema,
        data,
        'POST /api/v1/courses/:id/submit-review',
      );
    },

    async adminUpdateCourseStatus(
      courseId: string,
      dto: AdminUpdateCourseStatusDto,
    ): Promise<CourseDto> {
      const data = await apiClient.patch<unknown, AdminUpdateCourseStatusDto>(
        LMS_ENDPOINTS.courseStatus(courseId),
        dto,
        { auth: true },
      );
      return parseContract(
        courseDtoSchema,
        data,
        'PATCH /api/v1/courses/:id/status',
      );
    },

    async createSection(
      courseId: string,
      dto: CreateSectionRequestDto,
    ): Promise<SectionWithLessonsDto> {
      const data = await apiClient.post<unknown, CreateSectionRequestDto>(
        LMS_ENDPOINTS.courseSections(courseId),
        dto,
        { auth: true },
      );
      return parseContract(
        sectionWithLessonsDtoSchema,
        data,
        'POST /api/v1/courses/:courseId/sections',
      );
    },

    async createLesson(
      sectionId: string,
      dto: CreateLessonRequestDto,
    ): Promise<LessonDetailDto> {
      const data = await apiClient.post<unknown, CreateLessonRequestDto>(
        LMS_ENDPOINTS.sectionLessons(sectionId),
        dto,
        { auth: true },
      );
      return parseContract(
        lessonDetailDtoSchema,
        data,
        'POST /api/v1/sections/:sectionId/lessons',
      );
    },

    async reorderSections(
      courseId: string,
      sectionIds: string[],
    ): Promise<SectionWithLessonsDto[]> {
      const data = await apiClient.patch<unknown, { sectionIds: string[] }>(
        LMS_ENDPOINTS.reorderSections(courseId),
        { sectionIds },
        { auth: true },
      );
      return parseContract(
        sectionListSchema,
        data,
        'PATCH /api/v1/courses/:courseId/sections/reorder',
      );
    },

    async deleteSection(sectionId: string): Promise<void> {
      await apiClient.delete<unknown>(LMS_ENDPOINTS.sectionById(sectionId), {
        auth: true,
      });
    },

    async reorderLessons(
      sectionId: string,
      lessonIds: string[],
    ): Promise<LessonSummaryDto[]> {
      const data = await apiClient.patch<unknown, { lessonIds: string[] }>(
        LMS_ENDPOINTS.reorderLessons(sectionId),
        { lessonIds },
        { auth: true },
      );
      return parseContract(
        lessonSummaryListSchema,
        data,
        'PATCH /api/v1/sections/:sectionId/lessons/reorder',
      );
    },

    async deleteLesson(lessonId: string): Promise<void> {
      await apiClient.delete<unknown>(LMS_ENDPOINTS.lessonById(lessonId), {
        auth: true,
      });
    },

    async enrollFreeCourse(courseId: string): Promise<EnrollmentDto> {
      const data = await apiClient.post<unknown>(
        LMS_ENDPOINTS.courseEnroll(courseId),
        undefined,
        { auth: true },
      );
      return parseContract(
        enrollmentDtoSchema,
        data,
        'POST /api/v1/courses/:courseId/enroll',
      );
    },

    async listMyEnrollments(options?: {
      signal?: AbortSignal;
    }): Promise<EnrollmentDto[]> {
      const data = await apiClient.get<unknown>(LMS_ENDPOINTS.myEnrollments, {
        auth: true,
        signal: options?.signal,
      });
      return parseContract(
        enrollmentListSchema,
        data,
        'GET /api/v1/enrollments/me',
      );
    },

    async getMyCourseEnrollment(
      courseId: string,
      options?: { signal?: AbortSignal },
    ): Promise<{
      enrollment: EnrollmentDto;
      lessonsProgress: LessonProgressDto[];
    }> {
      const data = await apiClient.get<unknown>(
        LMS_ENDPOINTS.myCourseEnrollment(courseId),
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        enrollmentWithProgressSchema,
        data,
        'GET /api/v1/enrollments/me/:courseId',
      );
    },

    async getLessonDetail(
      lessonId: string,
      options?: { signal?: AbortSignal; auth?: boolean },
    ): Promise<LessonDetailDto> {
      const data = await apiClient.get<unknown>(
        LMS_ENDPOINTS.lessonById(lessonId),
        { auth: options?.auth ?? false, signal: options?.signal },
      );
      return parseContract(
        lessonDetailDtoSchema,
        data,
        'GET /api/v1/lessons/:lessonId',
      );
    },

    async getLessonPlayback(
      lessonId: string,
      options?: { signal?: AbortSignal; auth?: boolean },
    ): Promise<LessonPlaybackResponseDto> {
      const data = await apiClient.get<unknown>(
        LMS_ENDPOINTS.lessonPlayback(lessonId),
        { auth: options?.auth ?? false, signal: options?.signal },
      );
      return parseContract(
        lessonPlaybackResponseSchema,
        data,
        'GET /api/v1/lessons/:lessonId/playback',
      );
    },

    async updateLessonProgress(
      lessonId: string,
      dto: UpdateLessonProgressDto,
    ): Promise<{
      lessonProgress: LessonProgressDto;
      courseProgressPct: number;
      completedLessonsCount: number;
    }> {
      const data = await apiClient.patch<unknown, UpdateLessonProgressDto>(
        LMS_ENDPOINTS.lessonProgress(lessonId),
        dto,
        { auth: true },
      );
      return parseContract(
        progressUpdateResponseSchema,
        data,
        'PATCH /api/v1/progress/lessons/:lessonId',
      );
    },

    async createVideoUploadIntent(
      dto: CreateVideoUploadIntentDto,
    ): Promise<VideoUploadIntentResponseDto> {
      const data = await apiClient.post<unknown, CreateVideoUploadIntentDto>(
        LMS_ENDPOINTS.videoUploadIntent,
        dto,
        { auth: true },
      );
      return parseContract(
        videoUploadIntentResponseSchema,
        data,
        'POST /api/v1/videos/upload-intent',
      );
    },

    async getVideoStatus(assetId: string): Promise<VideoAssetDto> {
      const data = await apiClient.get<unknown>(
        LMS_ENDPOINTS.videoStatus(assetId),
        { auth: true },
      );
      return parseContract(
        videoAssetDtoSchema,
        data,
        'GET /api/v1/videos/:assetId/status',
      );
    },

    async uploadVideoAndPoll(params: {
      courseId?: string;
      file: File;
      durationSec?: number;
      fetchImpl?: typeof fetch;
      pollIntervalMs?: number;
      maxPolls?: number;
    }): Promise<VideoAssetDto> {
      const mimeType = (params.file.type || 'video/mp4') as CreateVideoUploadIntentDto['mimeType'];
      const intent = await this.createVideoUploadIntent({
        ...(params.courseId ? { courseId: params.courseId } : {}),
        fileName: params.file.name || 'lecture.mp4',
        mimeType,
        sizeBytes: Math.max(1, params.file.size),
        ...(params.durationSec !== undefined
          ? { durationSec: params.durationSec }
          : {}),
      });

      const targetUrl = intent.uploadUrl.startsWith('/')
        ? resolveApiUrl(intent.uploadUrl)
        : intent.uploadUrl;
      const runFetch = params.fetchImpl ?? globalThis.fetch;
      const uploadResponse = await runFetch(targetUrl, {
        method: intent.method,
        headers: intent.headers,
        body: params.file,
      });
      if (!uploadResponse.ok) {
        throw new Error(`Video upload failed with HTTP ${uploadResponse.status}`);
      }

      const maxPolls = params.maxPolls ?? 10;
      const pollIntervalMs = params.pollIntervalMs ?? 500;
      for (let attempt = 0; attempt < maxPolls; attempt++) {
        const status = await this.getVideoStatus(intent.asset.id);
        if (status.status === 'ready') {
          return status;
        }
        if (status.status === 'failed') {
          throw new Error(status.errorMessage || 'Video processing failed');
        }
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }
      const finalStatus = await this.getVideoStatus(intent.asset.id);
      if (finalStatus.status !== 'ready') {
        throw new Error(
          finalStatus.errorMessage || 'Video processing did not complete in time',
        );
      }
      return finalStatus;
    },
  };
}
