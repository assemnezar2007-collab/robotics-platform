import crypto from 'node:crypto';
import {
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from '../../errors/index.js';
import type {
  IVideoProvider,
  ParsedVideoWebhookEvent,
  SignedPlaybackRequest,
  SignedPlaybackResult,
  VideoUploadIntent,
  VideoUploadRequest,
  WebhookVerificationInput,
} from './video.interface.js';

const SAFE_BUNNY_ASSET_ID_REGEX = /^[a-zA-Z0-9_-]{8,120}$/;

export interface BunnyStreamProviderConfig {
  libraryId?: string;
  apiKey?: string;
  cdnHostname?: string;
  tokenAuthKey?: string;
  webhookSecret?: string;
}

/**
 * Planned production HLS video provider adapter (Bunny Stream).
 * Fails closed cleanly until production Bunny Stream credentials are configured
 * via environment variables — zero hardcoded secrets.
 */
export class BunnyStreamVideoProvider implements IVideoProvider {
  public readonly providerName = 'bunny' as const;

  constructor(private readonly config: BunnyStreamProviderConfig) {}

  private assertConfigured(): void {
    if (
      !this.config.libraryId ||
      !this.config.apiKey ||
      !this.config.cdnHostname ||
      !this.config.tokenAuthKey
    ) {
      throw new ServiceUnavailableError(
        'Bunny Stream production credentials are not configured in environment variables'
      );
    }
  }

  async createDirectUploadIntent(
    _request: VideoUploadRequest
  ): Promise<VideoUploadIntent> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Bunny Stream upload requires live library activation during production onboarding'
    );
  }

  async createSignedPlaybackUrl(
    request: SignedPlaybackRequest
  ): Promise<SignedPlaybackResult> {
    this.assertConfigured();
    if (!SAFE_BUNNY_ASSET_ID_REGEX.test(request.providerAssetId)) {
      throw new ValidationError(
        [{ field: 'providerAssetId', issue: 'Invalid Bunny Stream asset identifier' }],
        'Invalid Bunny Stream asset identifier'
      );
    }
    const ttlSec = Math.max(30, Math.min(request.expiresInSeconds ?? 180, 600));
    const expiresEpochSec = Math.floor(Date.now() / 1000) + ttlSec;
    const hlsPath = `/${request.providerAssetId}/playlist.m3u8`;
    const tokenHash = crypto
      .createHash('sha256')
      .update(`${this.config.tokenAuthKey}${hlsPath}${expiresEpochSec}`)
      .digest('base64url');

    return {
      playbackUrl: `https://${this.config.cdnHostname}${hlsPath}?token=${tokenHash}&expires=${expiresEpochSec}`,
      expiresAt: new Date(expiresEpochSec * 1000).toISOString(),
    };
  }

  async verifyAndParseWebhook(
    _input: WebhookVerificationInput
  ): Promise<ParsedVideoWebhookEvent> {
    if (!this.config.webhookSecret) {
      throw new UnauthorizedError('Bunny Stream webhook secret is not configured');
    }
    throw new ServiceUnavailableError(
      'Bunny Stream webhook verification activates upon merchant/library onboarding'
    );
  }

  async deleteAsset(_providerAssetId: string): Promise<void> {
    this.assertConfigured();
    throw new ServiceUnavailableError(
      'Bunny Stream asset deletion requires live library activation during production onboarding'
    );
  }
}
