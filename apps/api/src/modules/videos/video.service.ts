import crypto from 'node:crypto';
import mongoose, { Types, type Connection } from 'mongoose';
import {
  PERMISSIONS,
  type AuthMessageResponseDto,
  type CreateVideoUploadIntentDto,
  type VideoAssetDto,
  type VideoUploadIntentResponseDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type {
  IVideoProvider,
  SignedPlaybackResult,
  WebhookVerificationInput,
} from '../../providers/video/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import { toVideoAssetDto } from './video.dto.js';
import {
  getVideoAssetModel,
  type VideoAssetRecord,
} from './video-asset.model.js';

export interface VideoCourseOwnershipChecker {
  assertCanManageCourse(auth: AuthContext, courseId: string): Promise<void>;
}

export interface VideoReferenceChecker {
  hasVideoAssetReferences(assetId: Types.ObjectId): Promise<boolean>;
}

export interface VideosServiceDeps {
  videoProvider: IVideoProvider;
  auditService: AuditService;
  connection?: Connection;
}

export class VideosService {
  private readonly videoProvider: IVideoProvider;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private courseOwnershipChecker: VideoCourseOwnershipChecker | null = null;
  private readonly referenceCheckers: VideoReferenceChecker[] = [];
  private initPromise: Promise<void> | null = null;

  constructor(deps: VideosServiceDeps) {
    this.videoProvider = deps.videoProvider;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  setCourseOwnershipChecker(checker: VideoCourseOwnershipChecker): void {
    this.courseOwnershipChecker = checker;
  }

  registerReferenceChecker(checker: VideoReferenceChecker): void {
    this.referenceCheckers.push(checker);
  }

  private get VideoAssetModel() {
    return getVideoAssetModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.VideoAssetModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private assertCanAccessAsset(
    auth: AuthContext,
    asset: VideoAssetRecord
  ): void {
    const isAdmin = auth.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY);
    if (!isAdmin && asset.ownerId.toString() !== auth.userId) {
      throw new ForbiddenError('You do not own this video asset');
    }
  }

  async createUploadIntent(
    auth: AuthContext,
    dto: CreateVideoUploadIntentDto,
    meta: RequestMetadata = {}
  ): Promise<VideoUploadIntentResponseDto> {
    await this.ensureModelsReady();

    if (dto.courseId) {
      if (!this.courseOwnershipChecker) {
        throw new Error('VideoCourseOwnershipChecker is not configured');
      }
      await this.courseOwnershipChecker.assertCanManageCourse(
        auth,
        dto.courseId
      );
    }

    const providerAssetId = `vid_${Date.now()}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const intent = await this.videoProvider.createDirectUploadIntent({
      providerAssetId,
      fileName: dto.fileName,
      mimeType: dto.mimeType,
      sizeBytes: dto.sizeBytes,
    });

    const created = await this.VideoAssetModel.create({
      ownerId: new Types.ObjectId(auth.userId),
      courseId: dto.courseId ? new Types.ObjectId(dto.courseId) : null,
      provider: intent.provider,
      providerAssetId: intent.providerAssetId,
      mimeType: dto.mimeType,
      status: 'uploading',
      durationSec: dto.durationSec ?? 0,
      hlsPlaybackPath: intent.hlsPlaybackPath,
      thumbnailUrl: null,
      errorMessage: null,
    });

    const assetDto = toVideoAssetDto(created.toObject());
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'videos.upload_intent_created',
      resourceType: 'video_asset',
      resourceId: assetDto.id,
      after: {
        provider: assetDto.provider,
        providerAssetId: assetDto.providerAssetId,
        courseId: assetDto.courseId,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return {
      asset: assetDto,
      uploadUrl: intent.uploadUrl,
      method: intent.method,
      headers: intent.headers,
      expiresAt: intent.expiresAt,
    };
  }

  async getAssetStatus(
    auth: AuthContext,
    assetId: string
  ): Promise<VideoAssetDto> {
    await this.ensureModelsReady();

    const record = await this.VideoAssetModel.findById(
      new Types.ObjectId(assetId)
    )
      .lean<VideoAssetRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Video asset not found');
    }

    this.assertCanAccessAsset(auth, record);
    return toVideoAssetDto(record);
  }

  async assertLocalAssetExists(providerAssetId: string): Promise<void> {
    await this.ensureModelsReady();
    const exists = await this.VideoAssetModel.exists({
      provider: 'local',
      providerAssetId,
    }).exec();
    if (!exists) {
      throw new NotFoundError('Video asset record not found');
    }
  }

  async getLocalAssetMimeType(providerAssetId: string): Promise<string> {
    await this.ensureModelsReady();
    const rec = await this.VideoAssetModel.findOne({
      provider: 'local',
      providerAssetId,
    })
      .select('mimeType')
      .lean<{ mimeType?: string } | null>()
      .exec();
    return rec?.mimeType ?? 'video/mp4';
  }

  async markLocalUploadReady(providerAssetId: string): Promise<void> {
    await this.ensureModelsReady();
    const res = await this.VideoAssetModel.updateOne(
      { provider: 'local', providerAssetId },
      { $set: { status: 'ready', errorMessage: null } }
    ).exec();
    if (res.matchedCount === 0) {
      throw new NotFoundError('Video asset record not found');
    }
  }

  async handleWebhook(input: WebhookVerificationInput): Promise<VideoAssetDto> {
    // Always verify cryptographic webhook signature before touching the database
    const event = await this.videoProvider.verifyAndParseWebhook(input);
    await this.ensureModelsReady();
    const setFields: Record<string, unknown> = { status: event.status };
    if (event.durationSec !== undefined) {
      setFields.durationSec = event.durationSec;
    }
    if (event.hlsPlaybackPath !== undefined) {
      setFields.hlsPlaybackPath = event.hlsPlaybackPath;
    }
    if (event.thumbnailUrl !== undefined) {
      setFields.thumbnailUrl = event.thumbnailUrl;
    }
    if (event.errorMessage !== undefined) {
      setFields.errorMessage = event.errorMessage;
    } else if (event.status === 'ready') {
      setFields.errorMessage = null;
    }

    const updated = await this.VideoAssetModel.findOneAndUpdate(
      {
        provider: this.videoProvider.providerName,
        providerAssetId: event.providerAssetId,
      },
      { $set: setFields },
      { returnDocument: 'after' }
    )
      .lean<VideoAssetRecord | null>()
      .exec();

    if (!updated) {
      throw new NotFoundError('Video asset not found for webhook event');
    }

    return toVideoAssetDto(updated);
  }

  async issueSignedPlaybackForAsset(params: {
    assetId: Types.ObjectId;
    lessonId: string;
    userId: string | null;
  }): Promise<{ asset: VideoAssetDto; playback: SignedPlaybackResult }> {
    await this.ensureModelsReady();

    const record = await this.VideoAssetModel.findById(params.assetId)
      .lean<VideoAssetRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Video asset not found');
    }
    if (record.status !== 'ready') {
      throw new UnprocessableEntityError(
        `Video asset is not ready for playback (status: ${record.status})`
      );
    }

    const playback = await this.videoProvider.createSignedPlaybackUrl({
      providerAssetId: record.providerAssetId,
      hlsPlaybackPath: record.hlsPlaybackPath,
      lessonId: params.lessonId,
      userId: params.userId,
    });

    return {
      asset: toVideoAssetDto(record),
      playback,
    };
  }

  async assertAssetBelongsToOwnerOrAdmin(
    auth: AuthContext,
    assetId: string
  ): Promise<VideoAssetDto> {
    await this.ensureModelsReady();
    const record = await this.VideoAssetModel.findById(
      new Types.ObjectId(assetId)
    )
      .lean<VideoAssetRecord | null>()
      .exec();
    if (!record) {
      throw new NotFoundError('Referenced video asset not found');
    }
    this.assertCanAccessAsset(auth, record);
    return toVideoAssetDto(record);
  }

  async deleteAsset(
    auth: AuthContext,
    assetId: string,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const record = await this.VideoAssetModel.findById(
      new Types.ObjectId(assetId)
    )
      .lean<VideoAssetRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Video asset not found');
    }

    this.assertCanAccessAsset(auth, record);
    for (const checker of this.referenceCheckers) {
      if (await checker.hasVideoAssetReferences(record._id)) {
        throw new ConflictError(
          'Cannot delete video asset while it is attached to a course or lesson'
        );
      }
    }
    await this.videoProvider.deleteAsset(record.providerAssetId);
    await this.VideoAssetModel.deleteOne({ _id: record._id }).exec();

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'videos.deleted',
      resourceType: 'video_asset',
      resourceId: assetId,
      before: {
        provider: record.provider,
        providerAssetId: record.providerAssetId,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return { message: 'Video asset deleted successfully' };
  }
}
