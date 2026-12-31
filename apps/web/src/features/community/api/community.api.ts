import {
  COMMUNITY_ALL_ALLOWED_MIMES,
  COMMUNITY_AUDIO_MIMES,
  communityMediaUploadUrlResponseSchema,
  communityMembersResponseDtoSchema,
  communityMessageDtoSchema,
  communityMessagesPageDtoSchema,
  type CommunityAllowedMime,
  type CommunityAttachmentInputDto,
  type CommunityMediaUploadUrlRequestDto,
  type CommunityMediaUploadUrlResponseDto,
  type CommunityMembersResponseDto,
  type CommunityMessageDto,
  type CommunityMessagesPageDto,
  type CreateCommunityMessageRequestDto,
} from '@robotics-platform/shared';
import type { z } from 'zod';
import {
  HttpApiError,
  MalformedResponseError,
  resolveApiUrl,
  type ApiClient,
} from '../../../api';

export const COMMUNITY_ENDPOINTS = {
  messages: (courseId: string) =>
    `/api/v1/courses/${encodeURIComponent(courseId)}/community/messages`,
  messageById: (courseId: string, messageId: string) =>
    `/api/v1/courses/${encodeURIComponent(courseId)}/community/messages/${encodeURIComponent(messageId)}`,
  uploadUrl: (courseId: string) =>
    `/api/v1/courses/${encodeURIComponent(courseId)}/community/upload-url`,
  members: (courseId: string) =>
    `/api/v1/courses/${encodeURIComponent(courseId)}/community/members`,
} as const;

function parseContract<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  label: string,
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new MalformedResponseError(
      200,
      `Invalid response payload from ${label}`,
      undefined,
      parsed.error,
    );
  }
  return parsed.data;
}

const EXT_TO_MIME: Readonly<Record<string, CommunityAllowedMime>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  mp4: 'video/mp4',
  webm: 'video/webm',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
};

export function normalizeCommunityMime(
  rawMime: string,
  fileName?: string,
): CommunityAllowedMime | null {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if ((COMMUNITY_ALL_ALLOWED_MIMES as readonly string[]).includes(base)) {
    return base as CommunityAllowedMime;
  }
  // Common browser aliases
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'image/jpg') return 'image/jpeg';

  // Fallback for Windows browsers that leave File.type empty for .ogg/.m4a/.webm
  if (!base && fileName) {
    const ext = fileName.split('.').pop()?.trim().toLowerCase() ?? '';
    return EXT_TO_MIME[ext] ?? null;
  }
  return null;
}

export function normalizeCommunityAudioMime(
  rawMime: string,
): (typeof COMMUNITY_AUDIO_MIMES)[number] | null {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if ((COMMUNITY_AUDIO_MIMES as readonly string[]).includes(base)) {
    return base as (typeof COMMUNITY_AUDIO_MIMES)[number];
  }
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/x-m4a') return 'audio/mp4';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  // Some Chromium builds report video/webm for MediaRecorder audio-only streams
  if (base === 'video/webm') return 'audio/webm';
  return null;
}

export function createCommunityApi(apiClient: ApiClient) {
  return {
    async listMessages(
      courseId: string,
      params: { limit?: number; before?: string } = {},
      options?: { signal?: AbortSignal },
    ): Promise<CommunityMessagesPageDto> {
      const qs = new URLSearchParams();
      if (params.limit) qs.set('limit', String(params.limit));
      if (params.before) qs.set('before', params.before);
      const query = qs.toString() ? `?${qs.toString()}` : '';

      const data = await apiClient.get<unknown>(
        `${COMMUNITY_ENDPOINTS.messages(courseId)}${query}`,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        communityMessagesPageDtoSchema,
        data,
        'GET /api/v1/courses/:courseId/community/messages',
      );
    },

    async listMembers(
      courseId: string,
      options?: { signal?: AbortSignal },
    ): Promise<CommunityMembersResponseDto> {
      const data = await apiClient.get<unknown>(
        COMMUNITY_ENDPOINTS.members(courseId),
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        communityMembersResponseDtoSchema,
        data,
        'GET /api/v1/courses/:courseId/community/members',
      );
    },

    async requestUploadUrl(
      courseId: string,
      dto: CommunityMediaUploadUrlRequestDto,
    ): Promise<CommunityMediaUploadUrlResponseDto> {
      const data = await apiClient.post<
        unknown,
        CommunityMediaUploadUrlRequestDto
      >(COMMUNITY_ENDPOINTS.uploadUrl(courseId), dto, { auth: true });
      return parseContract(
        communityMediaUploadUrlResponseSchema,
        data,
        'POST /api/v1/courses/:courseId/community/upload-url',
      );
    },

    async uploadMediaFile(params: {
      courseId: string;
      file: File;
      mimeType: CommunityAllowedMime;
      durationSec?: number | null;
    }): Promise<CommunityAttachmentInputDto> {
      const intent = await this.requestUploadUrl(params.courseId, {
        fileName: params.file.name || 'media',
        mimeType: params.mimeType,
        sizeBytes: params.file.size,
      });

      const targetUrl = intent.uploadUrl.startsWith('/')
        ? resolveApiUrl(intent.uploadUrl)
        : intent.uploadUrl;

      const uploadRes = await fetch(targetUrl, {
        method: intent.method,
        headers: {
          ...intent.headers,
          'Content-Type': params.mimeType,
        },
        body: params.file,
      });

      if (!uploadRes.ok) {
        throw new HttpApiError({
          status: uploadRes.status,
          code: 'VALIDATION_ERROR',
          message: `Media upload failed (${uploadRes.status})`,
        });
      }

      return {
        kind: intent.kind,
        storageKey: intent.storageKey,
        fileName: params.file.name || 'media',
        mimeType: params.mimeType,
        sizeBytes: params.file.size,
        durationSec:
          params.durationSec !== undefined && params.durationSec !== null
            ? Math.round(params.durationSec * 10) / 10
            : null,
      };
    },

    async createMessage(
      courseId: string,
      dto: CreateCommunityMessageRequestDto,
    ): Promise<CommunityMessageDto> {
      const data = await apiClient.post<
        unknown,
        CreateCommunityMessageRequestDto
      >(COMMUNITY_ENDPOINTS.messages(courseId), dto, { auth: true });
      return parseContract(
        communityMessageDtoSchema,
        data,
        'POST /api/v1/courses/:courseId/community/messages',
      );
    },

    async deleteMessage(
      courseId: string,
      messageId: string,
    ): Promise<CommunityMessageDto> {
      const data = await apiClient.delete<unknown>(
        COMMUNITY_ENDPOINTS.messageById(courseId, messageId),
        { auth: true },
      );
      return parseContract(
        communityMessageDtoSchema,
        data,
        'DELETE /api/v1/courses/:courseId/community/messages/:messageId',
      );
    },
  };
}
