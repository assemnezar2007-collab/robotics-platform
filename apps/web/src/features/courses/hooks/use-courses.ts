import { useMemo } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AdminUpdateCourseStatusDto,
  CreateCourseRequestDto,
  CreateLessonRequestDto,
  CreateSectionRequestDto,
  UpdateLessonProgressDto,
} from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../api';
import { useAuth } from '../../../auth';
import {
  createCoursesApi,
  type CourseListFilterParams,
} from '../api/courses.api';

export function useCoursesApi() {
  const { apiClient } = useAuth();
  return useMemo(() => createCoursesApi(apiClient), [apiClient]);
}

export function useCoursesQuery(
  params: CourseListFilterParams = {},
  options?: { auth?: boolean },
) {
  const api = useCoursesApi();
  const isAdmin = options?.auth === true;
  return useQuery({
    queryKey: isAdmin
      ? QUERY_KEYS.admin.courses(params as Record<string, unknown>)
      : QUERY_KEYS.lms.courses(params as Record<string, unknown>),
    queryFn: ({ signal }) => api.listCourses(params, { signal, auth: isAdmin }),
  });
}

export function useCourseDetailQuery(slug: string | undefined) {
  const api = useCoursesApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.lms.courseBySlug(slug ?? ''),
    queryFn: ({ signal }) =>
      api.getCourseBySlug(slug!, { signal, auth: isAuthenticated }),
    enabled: Boolean(slug),
  });
}

export function useMyEnrollmentsQuery() {
  const api = useCoursesApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.learning.myEnrollments(),
    queryFn: ({ signal }) => api.listMyEnrollments({ signal }),
    enabled: isAuthenticated,
  });
}

export function useMyCourseEnrollmentQuery(courseId: string | undefined) {
  const api = useCoursesApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.learning.courseEnrollment(courseId ?? ''),
    queryFn: ({ signal }) => api.getMyCourseEnrollment(courseId!, { signal }),
    enabled: isAuthenticated && Boolean(courseId),
    retry: false,
  });
}

export function useLessonDetailQuery(lessonId: string | undefined) {
  const api = useCoursesApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.learning.lessonDetail(lessonId ?? ''),
    queryFn: ({ signal }) =>
      api.getLessonDetail(lessonId!, { signal, auth: isAuthenticated }),
    enabled: Boolean(lessonId),
    retry: false,
  });
}

export function useLessonPlaybackQuery(
  lessonId: string | undefined,
  enabled: boolean,
) {
  const api = useCoursesApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.learning.lessonPlayback(lessonId ?? ''),
    queryFn: ({ signal }) =>
      api.getLessonPlayback(lessonId!, { signal, auth: isAuthenticated }),
    enabled: enabled && Boolean(lessonId),
    staleTime: 0,
    retry: false,
  });
}

export function useEnrollFreeCourseMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (courseId: string) => api.enrollFreeCourse(courseId),
    onSuccess: async (_data, courseId) => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.myEnrollments(),
      });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.courseEnrollment(courseId),
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
    },
  });
}

export function useUpdateLessonProgressMutation(courseId: string | undefined) {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      lessonId,
      dto,
    }: {
      lessonId: string;
      dto: UpdateLessonProgressDto;
    }) => api.updateLessonProgress(lessonId, dto),
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.lessonPlayback(variables.lessonId),
        refetchType: 'none',
      });
      if (courseId) {
        await queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.learning.courseEnrollment(courseId),
        });
      }
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.myEnrollments(),
      });
    },
  });
}

export function useInstructorCoursesQuery() {
  const api = useCoursesApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.learning.instructorCourses(),
    queryFn: ({ signal }) => api.listInstructorCourses({ signal }),
    enabled: isAuthenticated,
  });
}

export function useCreateCourseMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateCourseRequestDto) => api.createCourse(dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.instructorCourses(),
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useSubmitCourseReviewMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (courseId: string) => api.submitForReview(courseId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.instructorCourses(),
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useCreateSectionMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      courseId,
      dto,
    }: {
      courseId: string;
      dto: CreateSectionRequestDto;
    }) => api.createSection(courseId, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.instructorCourses(),
      });
    },
  });
}

export function useCreateLessonMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      sectionId,
      dto,
    }: {
      sectionId: string;
      dto: CreateLessonRequestDto;
    }) => api.createLesson(sectionId, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.instructorCourses(),
      });
    },
  });
}

export function useReorderSectionsMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      courseId,
      sectionIds,
    }: {
      courseId: string;
      sectionIds: string[];
    }) => api.reorderSections(courseId, sectionIds),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
    },
  });
}

export function useDeleteSectionMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sectionId: string) => api.deleteSection(sectionId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.instructorCourses(),
      });
    },
  });
}

export function useReorderLessonsMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      sectionId,
      lessonIds,
    }: {
      sectionId: string;
      lessonIds: string[];
    }) => api.reorderLessons(sectionId, lessonIds),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
    },
  });
}

export function useDeleteLessonMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (lessonId: string) => api.deleteLesson(lessonId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.learning.instructorCourses(),
      });
    },
  });
}

export function useUploadVideoMutation() {
  const api = useCoursesApi();
  return useMutation({
    mutationFn: (params: {
      courseId?: string;
      file: File;
      durationSec?: number;
    }) => api.uploadVideoAndPoll(params),
  });
}

export function useAdminCourseStatusMutation() {
  const api = useCoursesApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      courseId,
      dto,
    }: {
      courseId: string;
      dto: AdminUpdateCourseStatusDto;
    }) => api.adminUpdateCourseStatus(courseId, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.lms.all });
    },
  });
}
