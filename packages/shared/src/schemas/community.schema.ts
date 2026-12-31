import { z } from 'zod';
import { assignableRoleSchema } from './auth.schema.js';
import { objectIdParamSchema } from './user.schema.js';

export const COMMUNITY_ATTACHMENT_KINDS = ['image', 'video', 'audio'] as const;
export type CommunityAttachmentKind =
  (typeof COMMUNITY_ATTACHMENT_KINDS)[number];
export const communityAttachmentKindSchema = z.enum(COMMUNITY_ATTACHMENT_KINDS);

export const COMMUNITY_IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const COMMUNITY_VIDEO_MIMES = ['video/mp4', 'video/webm'] as const;

export const COMMUNITY_AUDIO_MIMES = [
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
] as const;

export const COMMUNITY_ALL_ALLOWED_MIMES = [
  ...COMMUNITY_IMAGE_MIMES,
  ...COMMUNITY_VIDEO_MIMES,
  ...COMMUNITY_AUDIO_MIMES,
] as const;

export type CommunityAllowedMime = (typeof COMMUNITY_ALL_ALLOWED_MIMES)[number];

export const COMMUNITY_MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const COMMUNITY_MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 50 MB
export const COMMUNITY_MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB
export const COMMUNITY_MAX_ATTACHMENTS_PER_MESSAGE = 4;
export const COMMUNITY_MAX_TEXT_LENGTH = 2000;
export const COMMUNITY_MAX_DURATION_SEC = 600; // 10 min voice note/clip metadata cap

export const COMMUNITY_MIME_TO_KIND: Readonly<
  Record<CommunityAllowedMime, CommunityAttachmentKind>
> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'video/mp4': 'video',
  'video/webm': 'video',
  'audio/webm': 'audio',
  'audio/ogg': 'audio',
  'audio/mpeg': 'audio',
  'audio/mp4': 'audio',
  'audio/wav': 'audio',
};

export const COMMUNITY_KIND_MAX_BYTES: Readonly<
  Record<CommunityAttachmentKind, number>
> = {
  image: COMMUNITY_MAX_IMAGE_BYTES,
  video: COMMUNITY_MAX_VIDEO_BYTES,
  audio: COMMUNITY_MAX_AUDIO_BYTES,
};

export const communityAllowedMimeSchema = z.enum(COMMUNITY_ALL_ALLOWED_MIMES);

const SAFE_STORAGE_KEY_REGEX =
  /^[a-zA-Z0-9][a-zA-Z0-9/_-]{1,200}[a-zA-Z0-9](\.[a-zA-Z0-9]{1,12})?$/;

const safeStorageKeySchema = z
  .string()
  .trim()
  .min(3)
  .max(215)
  .refine(
    (key) =>
      SAFE_STORAGE_KEY_REGEX.test(key) &&
      !key.includes('..') &&
      !key.includes('//') &&
      !key.startsWith('/') &&
      !key.includes('\\'),
    'Invalid storage key'
  );

// --- Upload Intent ---

export const communityMediaUploadUrlRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(200),
    mimeType: communityAllowedMimeSchema,
    sizeBytes: z
      .number()
      .int()
      .min(1)
      .max(COMMUNITY_MAX_VIDEO_BYTES),
  })
  .strict()
  .superRefine((data, ctx) => {
    const kind = COMMUNITY_MIME_TO_KIND[data.mimeType];
    const maxBytes = COMMUNITY_KIND_MAX_BYTES[kind];
    if (data.sizeBytes > maxBytes) {
      ctx.addIssue({
        code: 'custom',
        path: ['sizeBytes'],
        message: `File exceeds maximum size of ${maxBytes} bytes for ${kind}`,
      });
    }
  });

export type CommunityMediaUploadUrlRequestDto = z.infer<
  typeof communityMediaUploadUrlRequestSchema
>;

export const communityMediaUploadUrlResponseSchema = z
  .object({
    provider: z.enum(['local', 's3']),
    kind: communityAttachmentKindSchema,
    storageKey: safeStorageKeySchema,
    uploadUrl: z.string().min(1),
    method: z.literal('PUT'),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.string().datetime(),
  })
  .strict();

export type CommunityMediaUploadUrlResponseDto = z.infer<
  typeof communityMediaUploadUrlResponseSchema
>;

// --- Message Creation & Listing ---

export const communityAttachmentInputSchema = z
  .object({
    kind: communityAttachmentKindSchema,
    storageKey: safeStorageKeySchema,
    fileName: z.string().trim().min(1).max(200),
    mimeType: communityAllowedMimeSchema,
    sizeBytes: z.number().int().min(1).max(COMMUNITY_MAX_VIDEO_BYTES),
    durationSec: z
      .number()
      .min(0)
      .max(COMMUNITY_MAX_DURATION_SEC)
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((att, ctx) => {
    const expectedKind = COMMUNITY_MIME_TO_KIND[att.mimeType];
    if (expectedKind !== att.kind) {
      ctx.addIssue({
        code: 'custom',
        path: ['kind'],
        message: `Attachment kind "${att.kind}" does not match MIME type "${att.mimeType}"`,
      });
    }
    const maxBytes = COMMUNITY_KIND_MAX_BYTES[expectedKind];
    if (att.sizeBytes > maxBytes) {
      ctx.addIssue({
        code: 'custom',
        path: ['sizeBytes'],
        message: `Attachment exceeds maximum size of ${maxBytes} bytes for ${expectedKind}`,
      });
    }
  });

export type CommunityAttachmentInputDto = z.infer<
  typeof communityAttachmentInputSchema
>;

export const createCommunityMessageRequestSchema = z
  .object({
    text: z.string().trim().max(COMMUNITY_MAX_TEXT_LENGTH).optional().default(''),
    attachments: z
      .array(communityAttachmentInputSchema)
      .max(COMMUNITY_MAX_ATTACHMENTS_PER_MESSAGE)
      .optional()
      .default([]),
    replyToMessageId: objectIdParamSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (data) => data.text.trim().length > 0 || data.attachments.length > 0,
    {
      message: 'Message must include non-empty text or at least one attachment',
      path: ['text'],
    }
  );

export type CreateCommunityMessageRequestDto = z.infer<
  typeof createCommunityMessageRequestSchema
>;

export const listCommunityMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(40),
  before: objectIdParamSchema.optional(),
});

export type ListCommunityMessagesQueryDto = z.infer<
  typeof listCommunityMessagesQuerySchema
>;

// --- Response DTOs ---

export const communitySenderDtoSchema = z
  .object({
    id: z.string().min(1),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    avatarUrl: z.string().url().nullable(),
    roles: z.array(assignableRoleSchema),
    isCourseInstructor: z.boolean(),
  })
  .strict();

export type CommunitySenderDto = z.infer<typeof communitySenderDtoSchema>;

export const communityAttachmentDtoSchema = z
  .object({
    kind: communityAttachmentKindSchema,
    fileName: z.string().min(1),
    mimeType: communityAllowedMimeSchema,
    sizeBytes: z.number().int().min(1),
    durationSec: z.number().min(0).nullable(),
    url: z.string().min(1),
    urlExpiresAt: z.string().datetime(),
  })
  .strict();

export type CommunityAttachmentDto = z.infer<
  typeof communityAttachmentDtoSchema
>;

export const communityReplyPreviewDtoSchema = z
  .object({
    id: z.string().min(1),
    senderName: z.string().min(1),
    textSnippet: z.string(),
    attachmentKind: communityAttachmentKindSchema.nullable(),
    isDeleted: z.boolean(),
  })
  .strict();

export type CommunityReplyPreviewDto = z.infer<
  typeof communityReplyPreviewDtoSchema
>;

export const communityMessageDtoSchema = z
  .object({
    id: z.string().min(1),
    courseId: z.string().min(1),
    sender: communitySenderDtoSchema,
    text: z.string(),
    attachments: z.array(communityAttachmentDtoSchema),
    replyTo: communityReplyPreviewDtoSchema.nullable(),
    isDeleted: z.boolean(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type CommunityMessageDto = z.infer<typeof communityMessageDtoSchema>;

export const communityMessagesPageDtoSchema = z
  .object({
    items: z.array(communityMessageDtoSchema),
    hasMore: z.boolean(),
    nextBefore: z.string().nullable(),
  })
  .strict();

export type CommunityMessagesPageDto = z.infer<
  typeof communityMessagesPageDtoSchema
>;

export const communityMemberDtoSchema = z
  .object({
    id: z.string().min(1),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    avatarUrl: z.string().url().nullable(),
    roles: z.array(assignableRoleSchema),
    isCourseInstructor: z.boolean(),
  })
  .strict();

export type CommunityMemberDto = z.infer<typeof communityMemberDtoSchema>;

export const communityMembersResponseDtoSchema = z
  .object({
    totalMembers: z.number().int().min(0),
    members: z.array(communityMemberDtoSchema),
  })
  .strict();

export type CommunityMembersResponseDto = z.infer<
  typeof communityMembersResponseDtoSchema
>;
