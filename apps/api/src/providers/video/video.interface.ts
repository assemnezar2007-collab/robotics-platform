import type { VideoProvider } from '@robotics-platform/shared';

export interface VideoUploadRequest {
  providerAssetId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  expiresInSeconds?: number;
}

export interface VideoUploadIntent {
  provider: VideoProvider;
  providerAssetId: string;
  uploadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  expiresAt: string;
  hlsPlaybackPath: string;
}

export interface SignedPlaybackRequest {
  providerAssetId: string;
  hlsPlaybackPath: string;
  userId: string | null;
  lessonId: string;
  expiresInSeconds?: number;
}

export interface SignedPlaybackResult {
  playbackUrl: string;
  expiresAt: string;
}

export interface WebhookVerificationInput {
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
}

export interface ParsedVideoWebhookEvent {
  providerAssetId: string;
  status: 'processing' | 'ready' | 'failed';
  durationSec?: number;
  hlsPlaybackPath?: string;
  thumbnailUrl?: string | null;
  errorMessage?: string | null;
}

export interface IVideoProvider {
  readonly providerName: VideoProvider;
  createDirectUploadIntent(
    request: VideoUploadRequest
  ): Promise<VideoUploadIntent>;
  createSignedPlaybackUrl(
    request: SignedPlaybackRequest
  ): Promise<SignedPlaybackResult>;
  verifyAndParseWebhook(
    input: WebhookVerificationInput
  ): Promise<ParsedVideoWebhookEvent>;
  deleteAsset(providerAssetId: string): Promise<void>;
}
