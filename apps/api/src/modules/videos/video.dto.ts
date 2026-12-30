import type { VideoAssetDto } from '@robotics-platform/shared';
import type { VideoAssetRecord } from './video-asset.model.js';

export function toVideoAssetDto(record: VideoAssetRecord): VideoAssetDto {
  return {
    id: record._id.toString(),
    ownerId: record.ownerId.toString(),
    courseId: record.courseId ? record.courseId.toString() : null,
    provider: record.provider,
    providerAssetId: record.providerAssetId,
    status: record.status,
    durationSec: record.durationSec,
    thumbnailUrl: record.thumbnailUrl ?? null,
    errorMessage: record.errorMessage ?? null,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
