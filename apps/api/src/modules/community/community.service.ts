import crypto from 'node:crypto';
import path from 'node:path';
import mongoose, { Types, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  COMMUNITY_MIME_TO_KIND,
  PERMISSIONS,
  type AssignableRole,
  type CommunityAllowedMime,
  type CommunityAttachmentDto,
  type CommunityMediaUploadUrlRequestDto,
  type CommunityMediaUploadUrlResponseDto,
  type CommunityMemberDto,
  type CommunityMembersResponseDto,
  type CommunityMessageDto,
  type CommunityMessagesPageDto,
  type CommunityReplyPreviewDto,
  type CommunitySenderDto,
  type CreateCommunityMessageRequestDto,
  type ListCommunityMessagesQueryDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../errors/index.js';
import {
  assertSafeStorageKey,
  type IStorageProvider,
} from '../../providers/storage/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { CoursesService } from '../courses/course.service.js';
import { getEnrollmentModel } from '../enrollments/enrollment.model.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import { getUserModel } from '../users/user.model.js';
import {
  getCommunityMessageModel,
  type CommunityMessageRecord,
} from './community-message.model.js';

const MIME_TO_EXT: Readonly<Record<CommunityAllowedMime, string>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/wav': '.wav',
};

const MEDIA_SIGNED_URL_TTL_SEC = 300; // 5 minutes

function sanitizeBaseName(fileName: string): string {
  const base = path.basename(fileName, path.extname(fileName));
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return cleaned || 'media';
}

interface SafeUserSummary {
  _id: Types.ObjectId;
  firstName: string;
  lastName: string;
  avatarUrl?: string;
  roles: AssignableRole[];
}

export interface CommunityServiceDeps {
  coursesService: CoursesService;
  enrollmentsService: EnrollmentsService;
  storageProvider: IStorageProvider;
  auditService: AuditService;
  connection?: Connection;
}

export class CommunityService {
  private readonly coursesService: CoursesService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly storageProvider: IStorageProvider;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: CommunityServiceDeps) {
    this.coursesService = deps.coursesService;
    this.enrollmentsService = deps.enrollmentsService;
    this.storageProvider = deps.storageProvider;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get MessageModel() {
    return getCommunityMessageModel(this.connection);
  }

  private get UserModel() {
    return getUserModel(this.connection);
  }

  private get EnrollmentModel() {
    return getEnrollmentModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.MessageModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private isModerator(
    auth: AuthContext,
    courseInstructorId: string
  ): boolean {
    if (courseInstructorId === auth.userId) return true;
    return (
      auth.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY) ||
      auth.permissions.includes(PERMISSIONS.ENROLLMENTS_MANAGE_ANY)
    );
  }

  /**
   * Authoritative course-community access check.
   * Grants access ONLY to:
   *  1. Platform admins with course/enrollment oversight permissions
   *  2. The course's assigned instructor
   *  3. Learners with an active or completed non-expired enrollment in this course
   */
  private async assertCommunityAccess(
    auth: AuthContext,
    courseId: string
  ): Promise<{ instructorId: string; status: string }> {
    const courseCtx = await this.coursesService.getCourseAccessContext(courseId);
    if (!courseCtx) {
      throw new NotFoundError('Course not found');
    }

    const isAdmin =
      auth.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY) ||
      auth.permissions.includes(PERMISSIONS.ENROLLMENTS_READ_ANY);
    if (isAdmin) {
      return { instructorId: courseCtx.instructorId, status: courseCtx.status };
    }

    if (courseCtx.instructorId === auth.userId) {
      return { instructorId: courseCtx.instructorId, status: courseCtx.status };
    }

    if (courseCtx.status !== 'published') {
      throw new NotFoundError('Course not found');
    }

    const enrolled = await this.enrollmentsService.hasActiveEnrollment(
      auth.userId,
      courseId
    );
    if (!enrolled) {
      throw new ForbiddenError(
        'Active course enrollment is required to access this course community',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }

    return { instructorId: courseCtx.instructorId, status: courseCtx.status };
  }

  private buildSenderDto(
    userId: string,
    userMap: Map<string, SafeUserSummary>,
    courseInstructorId: string
  ): CommunitySenderDto {
    const user = userMap.get(userId);
    if (!user) {
      return {
        id: userId,
        firstName: 'Member',
        lastName: 'Account',
        avatarUrl: null,
        roles: ['student'],
        isCourseInstructor: userId === courseInstructorId,
      };
    }

    return {
      id: user._id.toString(),
      firstName: user.firstName,
      lastName: user.lastName,
      avatarUrl: user.avatarUrl ?? null,
      roles: [...user.roles],
      isCourseInstructor: user._id.toString() === courseInstructorId,
    };
  }

  private async hydrateMessages(
    records: CommunityMessageRecord[],
    courseId: string,
    courseInstructorId: string
  ): Promise<CommunityMessageDto[]> {
    if (records.length === 0) return [];

    const replyIds = Array.from(
      new Set(
        records
          .map((m) => m.replyToMessageId?.toString())
          .filter((id): id is string => Boolean(id))
      )
    );

    const replyMap = new Map<string, CommunityMessageRecord>();
    if (replyIds.length > 0) {
      const replyDocs = await this.MessageModel.find({
        _id: { $in: replyIds.map((id) => new Types.ObjectId(id)) },
        courseId: new Types.ObjectId(courseId),
      })
        .lean<CommunityMessageRecord[]>()
        .exec();
      for (const doc of replyDocs) {
        replyMap.set(doc._id.toString(), doc);
      }
    }

    const userIds = new Set<string>();
    for (const msg of records) {
      userIds.add(msg.senderId.toString());
    }
    for (const reply of replyMap.values()) {
      userIds.add(reply.senderId.toString());
    }

    const users = await this.UserModel.find({
      _id: { $in: Array.from(userIds).map((id) => new Types.ObjectId(id)) },
    })
      .select('firstName lastName avatarUrl roles')
      .lean<SafeUserSummary[]>()
      .exec();

    const userMap = new Map<string, SafeUserSummary>();
    for (const u of users) {
      userMap.set(u._id.toString(), u);
    }

    return Promise.all(
      records.map(async (msg): Promise<CommunityMessageDto> => {
        const isDeleted = msg.deletedAt !== null;
        const sender = this.buildSenderDto(
          msg.senderId.toString(),
          userMap,
          courseInstructorId
        );

        let attachments: CommunityAttachmentDto[] = [];
        if (!isDeleted && msg.attachments.length > 0) {
          attachments = await Promise.all(
            msg.attachments.map(async (att): Promise<CommunityAttachmentDto> => {
              const signed = await this.storageProvider.createSignedDownloadUrl({
                storageKey: att.storageKey,
                fileName: att.fileName,
                expiresInSeconds: MEDIA_SIGNED_URL_TTL_SEC,
                inline: true,
                mimeType: att.mimeType,
              });
              return {
                kind: att.kind,
                fileName: att.fileName,
                mimeType: att.mimeType,
                sizeBytes: att.sizeBytes,
                durationSec: att.durationSec ?? null,
                url: signed.downloadUrl,
                urlExpiresAt: signed.expiresAt,
              };
            })
          );
        }

        let replyTo: CommunityReplyPreviewDto | null = null;
        if (msg.replyToMessageId) {
          const target = replyMap.get(msg.replyToMessageId.toString());
          if (target) {
            const targetSender = this.buildSenderDto(
              target.senderId.toString(),
              userMap,
              courseInstructorId
            );
            const targetDeleted = target.deletedAt !== null;
            replyTo = {
              id: target._id.toString(),
              senderName: `${targetSender.firstName} ${targetSender.lastName}`.trim(),
              textSnippet: targetDeleted
                ? ''
                : target.text.slice(0, 120),
              attachmentKind: targetDeleted
                ? null
                : (target.attachments[0]?.kind ?? null),
              isDeleted: targetDeleted,
            };
          }
        }

        return {
          id: msg._id.toString(),
          courseId: msg.courseId.toString(),
          sender,
          text: isDeleted ? '' : msg.text,
          attachments,
          replyTo,
          isDeleted,
          createdAt: msg.createdAt.toISOString(),
          updatedAt: msg.updatedAt.toISOString(),
        };
      })
    );
  }

  async requestMediaUploadUrl(
    auth: AuthContext,
    courseId: string,
    dto: CommunityMediaUploadUrlRequestDto
  ): Promise<CommunityMediaUploadUrlResponseDto> {
    await this.ensureModelsReady();
    await this.assertCommunityAccess(auth, courseId);

    const kind = COMMUNITY_MIME_TO_KIND[dto.mimeType];
    const ext = MIME_TO_EXT[dto.mimeType];
    const unique = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    const storageKey = `community/courses/${courseId}/${auth.userId}/${Date.now()}-${unique}-${sanitizeBaseName(dto.fileName)}${ext}`;

    const signed = await this.storageProvider.createSignedUploadUrl({
      storageKey,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
      visibility: 'private',
    });

    return {
      provider: signed.provider,
      kind,
      storageKey: signed.storageKey,
      uploadUrl: signed.uploadUrl,
      method: signed.method,
      headers: signed.headers,
      expiresAt: signed.expiresAt,
    };
  }

  async createMessage(
    auth: AuthContext,
    courseId: string,
    dto: CreateCommunityMessageRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CommunityMessageDto> {
    await this.ensureModelsReady();
    const { instructorId } = await this.assertCommunityAccess(auth, courseId);

    // Strictly verify attachment storage keys belong to THIS user & THIS course (anti-IDOR),
    // match canonical storage key format + MIME extension, exist in storage, and are not reused.
    const requiredPrefix = `community/courses/${courseId}/${auth.userId}/`;
    const seenKeys = new Set<string>();
    for (const att of dto.attachments) {
      const normalizedKey = assertSafeStorageKey(att.storageKey);
      if (normalizedKey !== att.storageKey || !att.storageKey.startsWith(requiredPrefix)) {
        throw new ForbiddenError(
          'Attachment storage key is not scoped to your course community upload session'
        );
      }
      const tail = att.storageKey.slice(requiredPrefix.length);
      const expectedExt = MIME_TO_EXT[att.mimeType];
      if (!tail || tail.includes('/') || !tail.toLowerCase().endsWith(expectedExt)) {
        throw new ValidationError(
          [
            {
              field: 'body.attachments',
              issue: 'Attachment storage key filename or extension does not match declared MIME type',
            },
          ],
          'Attachment storage key filename or extension does not match declared MIME type'
        );
      }
      if (seenKeys.has(att.storageKey)) {
        throw new ValidationError(
          [
            {
              field: 'body.attachments',
              issue: 'Duplicate attachment storage key in the same message',
            },
          ],
          'Duplicate attachment storage key in the same message'
        );
      }
      seenKeys.add(att.storageKey);

      if (this.storageProvider.objectExists) {
        const uploaded = await this.storageProvider.objectExists(
          att.storageKey,
          'private'
        );
        if (!uploaded) {
          throw new ValidationError(
            [
              {
                field: 'body.attachments',
                issue: 'Attachment file has not been uploaded to storage',
              },
            ],
            'Attachment file has not been uploaded to storage'
          );
        }
      }
    }

    if (seenKeys.size > 0) {
      const reused = await this.MessageModel.exists({
        courseId: new Types.ObjectId(courseId),
        'attachments.storageKey': { $in: Array.from(seenKeys) },
      }).exec();
      if (reused) {
        throw new ValidationError(
          [
            {
              field: 'body.attachments',
              issue: 'Attachment storage key is already attached to another message',
            },
          ],
          'Attachment storage key is already attached to another message'
        );
      }
    }

    let replyToObjectId: Types.ObjectId | null = null;
    if (dto.replyToMessageId) {
      const targetExists = await this.MessageModel.exists({
        _id: new Types.ObjectId(dto.replyToMessageId),
        courseId: new Types.ObjectId(courseId),
      }).exec();
      if (!targetExists) {
        throw new ValidationError(
          [
            {
              field: 'body.replyToMessageId',
              issue: 'Referenced message does not exist in this course community',
            },
          ],
          'Referenced message does not exist in this course community'
        );
      }
      replyToObjectId = new Types.ObjectId(dto.replyToMessageId);
    }

    const created = await this.MessageModel.create({
      courseId: new Types.ObjectId(courseId),
      senderId: new Types.ObjectId(auth.userId),
      text: dto.text.trim(),
      attachments: dto.attachments.map((att) => ({
        kind: att.kind,
        storageKey: att.storageKey,
        fileName: att.fileName,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        durationSec: att.durationSec ?? null,
      })),
      replyToMessageId: replyToObjectId,
      deletedAt: null,
      deletedById: null,
    });

    const record = created.toObject() as CommunityMessageRecord;
    const [hydrated] = await this.hydrateMessages(
      [record],
      courseId,
      instructorId
    );

    if (dto.attachments.length > 0) {
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'community.media_message_created',
        resourceType: 'community_message',
        resourceId: record._id.toString(),
        after: {
          courseId,
          attachmentKinds: dto.attachments.map((a) => a.kind),
          attachmentCount: dto.attachments.length,
        },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
    }

    return hydrated!;
  }

  async listMessages(
    auth: AuthContext,
    courseId: string,
    query: ListCommunityMessagesQueryDto
  ): Promise<CommunityMessagesPageDto> {
    await this.ensureModelsReady();
    const { instructorId } = await this.assertCommunityAccess(auth, courseId);

    const filter: Record<string, unknown> = {
      courseId: new Types.ObjectId(courseId),
    };
    if (query.before) {
      filter._id = { $lt: new Types.ObjectId(query.before) };
    }

    const docs = await this.MessageModel.find(filter)
      .sort({ _id: -1 })
      .limit(query.limit + 1)
      .lean<CommunityMessageRecord[]>()
      .exec();

    const hasMore = docs.length > query.limit;
    const pageDesc = hasMore ? docs.slice(0, query.limit) : docs;
    const nextBefore =
      hasMore && pageDesc.length > 0
        ? pageDesc[pageDesc.length - 1]!._id.toString()
        : null;

    // Return chronological order (oldest -> newest) for natural chat rendering
    const pageAsc = [...pageDesc].reverse();
    const items = await this.hydrateMessages(pageAsc, courseId, instructorId);

    return {
      items,
      hasMore,
      nextBefore,
    };
  }

  async deleteMessage(
    auth: AuthContext,
    courseId: string,
    messageId: string,
    meta: RequestMetadata = {}
  ): Promise<CommunityMessageDto> {
    await this.ensureModelsReady();
    const { instructorId } = await this.assertCommunityAccess(auth, courseId);

    const existing = await this.MessageModel.findOne({
      _id: new Types.ObjectId(messageId),
      courseId: new Types.ObjectId(courseId),
    }).exec();

    if (!existing) {
      throw new NotFoundError('Community message not found');
    }

    const isOwner = existing.senderId.toString() === auth.userId;
    const canModerate = this.isModerator(auth, instructorId);
    if (!isOwner && !canModerate) {
      throw new ForbiddenError(
        'You do not have permission to delete this community message'
      );
    }

    if (existing.deletedAt !== null) {
      const [hydratedAlreadyDeleted] = await this.hydrateMessages(
        [existing.toObject() as CommunityMessageRecord],
        courseId,
        instructorId
      );
      return hydratedAlreadyDeleted!;
    }

    const keysToDelete = existing.attachments.map((att) => att.storageKey);

    existing.deletedAt = new Date();
    existing.deletedById = new Types.ObjectId(auth.userId);
    existing.text = '';
    existing.attachments = [];
    await existing.save();

    // Best-effort removal of private media files after soft-delete
    for (const key of keysToDelete) {
      await this.storageProvider.deleteObject(key).catch(() => undefined);
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'community.message_deleted',
      resourceType: 'community_message',
      resourceId: existing._id.toString(),
      after: {
        courseId,
        deletedByModerator: !isOwner && canModerate,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    const [hydrated] = await this.hydrateMessages(
      [existing.toObject() as CommunityMessageRecord],
      courseId,
      instructorId
    );
    return hydrated!;
  }

  async listMembers(
    auth: AuthContext,
    courseId: string
  ): Promise<CommunityMembersResponseDto> {
    await this.ensureModelsReady();
    const { instructorId } = await this.assertCommunityAccess(auth, courseId);

    const now = new Date();
    const enrollmentFilter = {
      courseId: new Types.ObjectId(courseId),
      status: { $in: ['active', 'completed'] as const },
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    };

    const [activeEnrollments, enrolledStudentCount, instructorActive] =
      await Promise.all([
        this.EnrollmentModel.find(enrollmentFilter)
          .select('userId')
          .limit(200)
          .lean<Array<{ userId: Types.ObjectId }>>()
          .exec(),
        this.EnrollmentModel.countDocuments({
          ...enrollmentFilter,
          userId: { $ne: new Types.ObjectId(instructorId) },
        }).exec(),
        this.UserModel.exists({
          _id: new Types.ObjectId(instructorId),
          status: 'active',
        }).exec(),
      ]);

    const memberIds = new Set<string>([instructorId]);
    for (const e of activeEnrollments) {
      memberIds.add(e.userId.toString());
    }

    const users = await this.UserModel.find({
      _id: { $in: Array.from(memberIds).map((id) => new Types.ObjectId(id)) },
      status: 'active',
    })
      .select('firstName lastName avatarUrl roles')
      .lean<SafeUserSummary[]>()
      .exec();

    const members: CommunityMemberDto[] = users
      .map((u) => ({
        id: u._id.toString(),
        firstName: u.firstName,
        lastName: u.lastName,
        avatarUrl: u.avatarUrl ?? null,
        roles: [...u.roles],
        isCourseInstructor: u._id.toString() === instructorId,
      }))
      .sort((a, b) => {
        if (a.isCourseInstructor !== b.isCourseInstructor) {
          return a.isCourseInstructor ? -1 : 1;
        }
        return a.firstName.localeCompare(b.firstName);
      });

    const totalMembers = Math.max(
      members.length,
      enrolledStudentCount + (instructorActive ? 1 : 0)
    );

    return {
      totalMembers,
      members,
    };
  }
}
