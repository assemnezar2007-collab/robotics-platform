import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CommunityAllowedMime,
  CreateCommunityMessageRequestDto,
} from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../api';
import { useAuth } from '../../../auth';
import { createCommunityApi } from '../api/community.api';

export function useCommunityApi() {
  const { apiClient } = useAuth();
  return useMemo(() => createCommunityApi(apiClient), [apiClient]);
}

export function useCourseCommunityMessagesQuery(
  courseId: string | undefined,
  options?: { enabled?: boolean; pollMs?: number },
) {
  const api = useCommunityApi();
  const { isAuthenticated } = useAuth();
  const enabled = Boolean(courseId) && isAuthenticated && (options?.enabled ?? true);

  return useQuery({
    queryKey: QUERY_KEYS.community.messages(courseId ?? ''),
    queryFn: ({ signal }) => api.listMessages(courseId!, { limit: 40 }, { signal }),
    enabled,
    refetchInterval: (query) =>
      enabled && !query.state.error ? (options?.pollMs ?? 15_000) : false,
    retry: false,
  });
}

export function useCourseCommunityMembersQuery(
  courseId: string | undefined,
  enabled = true,
) {
  const api = useCommunityApi();
  const { isAuthenticated } = useAuth();

  return useQuery({
    queryKey: QUERY_KEYS.community.members(courseId ?? ''),
    queryFn: ({ signal }) => api.listMembers(courseId!, { signal }),
    enabled: Boolean(courseId) && isAuthenticated && enabled,
    retry: false,
  });
}

export function useUploadCommunityMediaMutation() {
  const api = useCommunityApi();
  return useMutation({
    mutationFn: (params: {
      courseId: string;
      file: File;
      mimeType: CommunityAllowedMime;
      durationSec?: number | null;
    }) => api.uploadMediaFile(params),
  });
}

export function useSendCommunityMessageMutation(courseId: string | undefined) {
  const api = useCommunityApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (dto: CreateCommunityMessageRequestDto) =>
      api.createMessage(courseId!, dto),
    onSuccess: async () => {
      if (courseId) {
        await queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.community.messages(courseId),
        });
      }
    },
  });
}

export function useDeleteCommunityMessageMutation(
  courseId: string | undefined,
) {
  const api = useCommunityApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (messageId: string) => api.deleteMessage(courseId!, messageId),
    onSuccess: async () => {
      if (courseId) {
        await queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.community.messages(courseId),
        });
      }
    },
  });
}
