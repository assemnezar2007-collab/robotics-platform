import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import {
  ForbiddenError,
  NotFoundError,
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

const DEFAULT_UPLOAD_TTL_SEC = 600;
const DEFAULT_PLAYBACK_TTL_SEC = 180; // 3-minute short-lived playback URL
const SAFE_ASSET_ID_REGEX = /^[a-zA-Z0-9_-]{8,120}$/;

export interface LocalVideoUploadToken {
  action: 'video_upload';
  providerAssetId: string;
  mimeType: string;
  maxSizeBytes: number;
  exp: number;
}

export interface LocalVideoPlaybackToken {
  action: 'video_playback';
  providerAssetId: string;
  lessonId: string;
  userId: string | null;
  exp: number;
}

export interface LocalDevVideoProviderConfig {
  rootDir: string;
  signingSecret: string;
  webhookSecret: string;
  baseApiPath?: string;
}

function assertSafeAssetId(assetId: string): string {
  if (!SAFE_ASSET_ID_REGEX.test(assetId)) {
    throw new ValidationError(
      [{ field: 'providerAssetId', issue: 'Invalid video asset identifier' }],
      'Invalid video asset identifier'
    );
  }
  return assetId;
}

function signToken(payload: object, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken<T extends { exp: number }>(token: string, secret: string): T {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new ForbiddenError('Invalid video access token');
  }
  const [encoded, receivedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(receivedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ForbiddenError('Invalid video access token');
  }

  let parsed: T;
  try {
    parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as T;
  } catch {
    throw new ForbiddenError('Malformed video access token');
  }

  if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
    throw new ForbiddenError('Video access token has expired');
  }

  return parsed;
}

/**
 * Local development `IVideoProvider` adapter (Locked V1 Decision #3:
 * local dev adapter first, targeting Bunny Stream for production HLS).
 * Issues short-lived HMAC-SHA256 signed upload & playback URLs and supports
 * HMAC-signed local transcoding webhook simulation.
 */
export class LocalDevVideoProvider implements IVideoProvider {
  public readonly providerName = 'local' as const;
  private readonly rootDir: string;
  private readonly signingSecret: string;
  private readonly webhookSecret: string;
  private readonly baseApiPath: string;

  constructor(config: LocalDevVideoProviderConfig) {
    this.rootDir = path.resolve(config.rootDir);
    this.signingSecret = config.signingSecret;
    this.webhookSecret = config.webhookSecret;
    this.baseApiPath = (config.baseApiPath ?? '/api/v1/videos/local').replace(
      /\/+$/,
      ''
    );
  }

  private resolveSafePath(providerAssetId: string): string {
    const safeId = assertSafeAssetId(providerAssetId);
    const full = path.resolve(this.rootDir, `${safeId}.bin`);
    if (!full.startsWith(`${this.rootDir}${path.sep}`)) {
      throw new ForbiddenError('Video storage path escapes root directory');
    }
    return full;
  }

  async createDirectUploadIntent(
    request: VideoUploadRequest
  ): Promise<VideoUploadIntent> {
    const safeId = assertSafeAssetId(request.providerAssetId);
    const ttlSec = Math.max(
      60,
      Math.min(request.expiresInSeconds ?? DEFAULT_UPLOAD_TTL_SEC, 1800)
    );
    const exp = Date.now() + ttlSec * 1000;

    const token = signToken(
      {
        action: 'video_upload',
        providerAssetId: safeId,
        mimeType: request.mimeType,
        maxSizeBytes: request.sizeBytes,
        exp,
      } satisfies LocalVideoUploadToken,
      this.signingSecret
    );

    return {
      provider: 'local',
      providerAssetId: safeId,
      uploadUrl: `${this.baseApiPath}/upload/${token}`,
      method: 'PUT',
      headers: {
        'Content-Type': request.mimeType,
      },
      expiresAt: new Date(exp).toISOString(),
      hlsPlaybackPath: `local/${safeId}`,
    };
  }

  async createSignedPlaybackUrl(
    request: SignedPlaybackRequest
  ): Promise<SignedPlaybackResult> {
    const safeId = assertSafeAssetId(request.providerAssetId);
    const ttlSec = Math.max(
      30,
      Math.min(request.expiresInSeconds ?? DEFAULT_PLAYBACK_TTL_SEC, 600)
    );
    const exp = Date.now() + ttlSec * 1000;

    const token = signToken(
      {
        action: 'video_playback',
        providerAssetId: safeId,
        lessonId: request.lessonId,
        userId: request.userId,
        exp,
      } satisfies LocalVideoPlaybackToken,
      this.signingSecret
    );

    return {
      playbackUrl: `${this.baseApiPath}/stream/${token}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  signWebhookBody(rawBody: Buffer): string {
    return crypto
      .createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest('hex');
  }

  async verifyAndParseWebhook(
    input: WebhookVerificationInput
  ): Promise<ParsedVideoWebhookEvent> {
    const sigHeader = input.headers['x-video-webhook-signature'];
    const received = Array.isArray(sigHeader) ? sigHeader[0] : sigHeader;
    if (!received || typeof received !== 'string') {
      throw new UnauthorizedError(
        'Missing video webhook signature',
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
    }

    const expected = this.signWebhookBody(input.rawBody);
    const a = Buffer.from(received, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new UnauthorizedError(
        'Invalid video webhook signature',
        API_ERROR_CODES.INVALID_WEBHOOK_SIGNATURE
      );
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(input.rawBody.toString('utf8')) as Record<
        string,
        unknown
      >;
    } catch {
      throw new ValidationError(
        [{ field: 'body', issue: 'Invalid JSON webhook payload' }],
        'Invalid JSON webhook payload'
      );
    }

    const providerAssetId = String(parsed.providerAssetId ?? '');
    assertSafeAssetId(providerAssetId);
    const status = parsed.status;
    if (status !== 'processing' && status !== 'ready' && status !== 'failed') {
      throw new ValidationError(
        [{ field: 'status', issue: 'Unsupported video webhook status' }],
        'Unsupported video webhook status'
      );
    }

    return {
      providerAssetId,
      status,
      ...(typeof parsed.durationSec === 'number'
        ? { durationSec: Math.max(0, Math.round(parsed.durationSec)) }
        : {}),
      ...(typeof parsed.hlsPlaybackPath === 'string'
        ? { hlsPlaybackPath: parsed.hlsPlaybackPath }
        : {}),
      ...(typeof parsed.thumbnailUrl === 'string' || parsed.thumbnailUrl === null
        ? { thumbnailUrl: parsed.thumbnailUrl as string | null }
        : {}),
      ...(typeof parsed.errorMessage === 'string' || parsed.errorMessage === null
        ? { errorMessage: parsed.errorMessage as string | null }
        : {}),
    };
  }

  verifyUploadToken(token: string): LocalVideoUploadToken {
    const parsed = verifyToken<LocalVideoUploadToken>(
      token,
      this.signingSecret
    );
    if (parsed.action !== 'video_upload') {
      throw new ForbiddenError('Invalid video upload token');
    }
    return parsed;
  }

  verifyPlaybackToken(token: string): LocalVideoPlaybackToken {
    const parsed = verifyToken<LocalVideoPlaybackToken>(
      token,
      this.signingSecret
    );
    if (parsed.action !== 'video_playback') {
      throw new ForbiddenError('Invalid video playback token');
    }
    return parsed;
  }

  async writeVideoBytes(providerAssetId: string, bytes: Buffer): Promise<void> {
    const full = this.resolveSafePath(providerAssetId);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, bytes);
  }

  async readVideoBytes(providerAssetId: string): Promise<Buffer> {
    const full = this.resolveSafePath(providerAssetId);
    try {
      return await fs.readFile(full);
    } catch {
      throw new NotFoundError('Local video asset file not found');
    }
  }

  async deleteAsset(providerAssetId: string): Promise<void> {
    const full = this.resolveSafePath(providerAssetId);
    try {
      await fs.unlink(full);
    } catch {
      // Idempotent cleanup
    }
  }
}
