import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../errors/index.js';
import type {
  IStorageProvider,
  SignedDownloadRequest,
  SignedDownloadResult,
  SignedUploadRequest,
  SignedUploadResult,
  StorageVisibility,
  VerifiedLocalDownloadToken,
  VerifiedLocalUploadToken,
} from './storage.interface.js';

const DEFAULT_UPLOAD_TTL_SEC = 300; // 5 minutes
const DEFAULT_DOWNLOAD_TTL_SEC = 180; // 3 minutes
const SAFE_STORAGE_KEY_REGEX =
  /^[a-zA-Z0-9][a-zA-Z0-9/_-]{1,200}[a-zA-Z0-9](\.[a-zA-Z0-9]{1,12})?$/;

export interface LocalStorageProviderConfig {
  rootDir: string;
  signingSecret: string;
  baseApiPath?: string;
}

export function assertSafeStorageKey(storageKey: string): string {
  const normalized = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (
    !SAFE_STORAGE_KEY_REGEX.test(normalized) ||
    normalized.includes('..') ||
    normalized.includes('//')
  ) {
    throw new ValidationError(
      [{ field: 'storageKey', issue: 'Invalid storage object key' }],
      'Invalid storage object key'
    );
  }
  return normalized;
}

function signPayload(payloadJson: string, secret: string): string {
  const payloadB64 = Buffer.from(payloadJson, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken<T extends { exp: number }>(
  token: string,
  secret: string
): T {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new ForbiddenError('Invalid storage signature token');
  }
  const [payloadB64, receivedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(payloadB64)
    .digest('base64url');

  const receivedBuf = Buffer.from(receivedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    receivedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(receivedBuf, expectedBuf)
  ) {
    throw new ForbiddenError('Invalid storage signature token');
  }

  let parsed: T;
  try {
    parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as T;
  } catch {
    throw new ForbiddenError('Malformed storage signature token');
  }

  if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
    throw new ForbiddenError('Storage signature token has expired');
  }

  return parsed;
}

/**
 * Local development filesystem implementation of `IStorageProvider`.
 * Uses HMAC-SHA256 short-lived signed upload/download tokens and strict path
 * containment so public catalog media and private receipts remain isolated.
 */
export class LocalStorageProvider implements IStorageProvider {
  public readonly providerName = 'local' as const;
  private readonly rootDir: string;
  private readonly signingSecret: string;
  private readonly baseApiPath: string;

  constructor(config: LocalStorageProviderConfig) {
    this.rootDir = path.resolve(config.rootDir);
    this.signingSecret = config.signingSecret;
    this.baseApiPath = (config.baseApiPath ?? '/api/v1/storage/local').replace(
      /\/+$/,
      ''
    );
  }

  private resolveSafeDiskPath(
    storageKey: string,
    visibility: StorageVisibility
  ): string {
    const safeKey = assertSafeStorageKey(storageKey);
    const visibilityRoot = path.resolve(this.rootDir, visibility);
    const fullPath = path.resolve(visibilityRoot, safeKey);
    if (
      fullPath !== visibilityRoot &&
      !fullPath.startsWith(`${visibilityRoot}${path.sep}`)
    ) {
      throw new ForbiddenError('Storage path escapes sandbox root');
    }
    return fullPath;
  }

  async createSignedUploadUrl(
    request: SignedUploadRequest
  ): Promise<SignedUploadResult> {
    const safeKey = assertSafeStorageKey(request.storageKey);
    const ttlSec = Math.max(
      30,
      Math.min(request.expiresInSeconds ?? DEFAULT_UPLOAD_TTL_SEC, 900)
    );
    const exp = Date.now() + ttlSec * 1000;

    const tokenPayload: VerifiedLocalUploadToken = {
      action: 'upload',
      storageKey: safeKey,
      mimeType: request.mimeType,
      maxSizeBytes: request.sizeBytes,
      visibility: request.visibility,
      exp,
    };

    const token = signPayload(JSON.stringify(tokenPayload), this.signingSecret);
    const uploadUrl = `${this.baseApiPath}/upload/${token}`;
    const publicUrl =
      request.visibility === 'public'
        ? `${this.baseApiPath}/public/${safeKey}`
        : null;

    return {
      provider: 'local',
      storageKey: safeKey,
      uploadUrl,
      method: 'PUT',
      headers: {
        'Content-Type': request.mimeType,
      },
      expiresAt: new Date(exp).toISOString(),
      publicUrl,
    };
  }

  async createSignedDownloadUrl(
    request: SignedDownloadRequest
  ): Promise<SignedDownloadResult> {
    const safeKey = assertSafeStorageKey(request.storageKey);
    const ttlSec = Math.max(
      30,
      Math.min(request.expiresInSeconds ?? DEFAULT_DOWNLOAD_TTL_SEC, 600)
    );
    // Quantize inline media expirations into fixed 2-minute buckets so
    // repeated message polls return identical signed URLs without resetting
    // active <audio>/<video> playback or forcing image re-downloads.
    const bucketMs = 120_000;
    const exp =
      request.inline && ttlSec >= 180
        ? Math.floor(Date.now() / bucketMs) * bucketMs + ttlSec * 1000
        : Date.now() + ttlSec * 1000;

    const tokenPayload: VerifiedLocalDownloadToken = {
      action: 'download',
      storageKey: safeKey,
      ...(request.fileName ? { fileName: request.fileName } : {}),
      ...(request.inline ? { inline: true } : {}),
      ...(request.mimeType ? { mimeType: request.mimeType } : {}),
      exp,
    };

    const token = signPayload(JSON.stringify(tokenPayload), this.signingSecret);

    return {
      downloadUrl: `${this.baseApiPath}/download/${token}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  verifyUploadToken(token: string): VerifiedLocalUploadToken {
    const parsed = verifyToken<VerifiedLocalUploadToken>(
      token,
      this.signingSecret
    );
    if (parsed.action !== 'upload') {
      throw new ForbiddenError('Invalid upload token action');
    }
    return parsed;
  }

  verifyDownloadToken(token: string): VerifiedLocalDownloadToken {
    const parsed = verifyToken<VerifiedLocalDownloadToken>(
      token,
      this.signingSecret
    );
    if (parsed.action !== 'download') {
      throw new ForbiddenError('Invalid download token action');
    }
    return parsed;
  }

  async writeObject(
    storageKey: string,
    visibility: StorageVisibility,
    content: Buffer
  ): Promise<void> {
    const diskPath = this.resolveSafeDiskPath(storageKey, visibility);
    await fs.mkdir(path.dirname(diskPath), { recursive: true });
    await fs.writeFile(diskPath, content);
  }

  async readObject(
    storageKey: string,
    visibility: StorageVisibility
  ): Promise<Buffer> {
    const diskPath = this.resolveSafeDiskPath(storageKey, visibility);
    try {
      return await fs.readFile(diskPath);
    } catch {
      throw new NotFoundError('Stored object not found');
    }
  }

  async statObject(
    storageKey: string,
    visibility: StorageVisibility
  ): Promise<{ size: number }> {
    const diskPath = this.resolveSafeDiskPath(storageKey, visibility);
    try {
      const stat = await fs.stat(diskPath);
      if (!stat.isFile()) {
        throw new NotFoundError('Stored object not found');
      }
      return { size: stat.size };
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      throw new NotFoundError('Stored object not found');
    }
  }

  createObjectReadStream(
    storageKey: string,
    visibility: StorageVisibility,
    range?: { start: number; end: number }
  ): fsSync.ReadStream {
    const diskPath = this.resolveSafeDiskPath(storageKey, visibility);
    return range
      ? fsSync.createReadStream(diskPath, {
          start: range.start,
          end: range.end,
        })
      : fsSync.createReadStream(diskPath);
  }

  async objectExists(
    storageKey: string,
    visibility: StorageVisibility
  ): Promise<boolean> {
    const diskPath = this.resolveSafeDiskPath(storageKey, visibility);
    try {
      const stat = await fs.stat(diskPath);
      return stat.isFile();
    } catch {
      return false;
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const safeKey = assertSafeStorageKey(storageKey);
    for (const visibility of ['public', 'private'] as const) {
      const diskPath = this.resolveSafeDiskPath(safeKey, visibility);
      try {
        await fs.unlink(diskPath);
      } catch {
        // Ignore if not present in this visibility root.
      }
    }
  }
}
