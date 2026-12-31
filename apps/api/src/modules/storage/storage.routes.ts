import crypto from 'node:crypto';
import path from 'node:path';
import express, { Router, type RequestHandler } from 'express';
import {
  PERMISSIONS,
  createStorageUploadIntentSchema,
  type CreateStorageUploadIntentDto,
  type Permission,
  type StorageUploadPurpose,
} from '@robotics-platform/shared';
import {
  ForbiddenError,
  UnauthorizedError,
  ValidationError,
} from '../../errors/index.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import {
  LocalStorageProvider,
  type IStorageProvider,
} from '../../providers/storage/index.js';
import { sendSuccess } from '../../types/api-response.js';

interface UploadPolicy {
  allowedMimes: ReadonlySet<string>;
  maxBytes: number;
  folder: string;
  requiredAnyPermissions: readonly Permission[];
}

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DATASHEET_MIMES = new Set(['application/pdf']);
const LESSON_RESOURCE_MIMES = new Set([
  'application/pdf',
  'text/csv',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const STORE_MANAGE_PERMS: readonly Permission[] = [
  PERMISSIONS.PRODUCTS_MANAGE_ANY,
];
const COURSE_AUTHOR_PERMS: readonly Permission[] = [
  PERMISSIONS.COURSES_CREATE,
  PERMISSIONS.COURSES_UPDATE_OWN,
  PERMISSIONS.COURSES_UPDATE_ANY,
];

const PURPOSE_POLICIES: Readonly<Record<StorageUploadPurpose, UploadPolicy>> = {
  product_image: {
    allowedMimes: IMAGE_MIMES,
    maxBytes: 10 * 1024 * 1024,
    folder: 'products/images',
    requiredAnyPermissions: STORE_MANAGE_PERMS,
  },
  product_pinout: {
    allowedMimes: IMAGE_MIMES,
    maxBytes: 10 * 1024 * 1024,
    folder: 'products/pinouts',
    requiredAnyPermissions: STORE_MANAGE_PERMS,
  },
  product_datasheet: {
    allowedMimes: DATASHEET_MIMES,
    maxBytes: 25 * 1024 * 1024,
    folder: 'products/datasheets',
    requiredAnyPermissions: STORE_MANAGE_PERMS,
  },
  category_icon: {
    allowedMimes: IMAGE_MIMES,
    maxBytes: 2 * 1024 * 1024,
    folder: 'categories/icons',
    requiredAnyPermissions: STORE_MANAGE_PERMS,
  },
  course_thumbnail: {
    allowedMimes: IMAGE_MIMES,
    maxBytes: 10 * 1024 * 1024,
    folder: 'courses/thumbnails',
    requiredAnyPermissions: COURSE_AUTHOR_PERMS,
  },
  lesson_resource: {
    allowedMimes: LESSON_RESOURCE_MIMES,
    maxBytes: 50 * 1024 * 1024,
    folder: 'courses/resources',
    requiredAnyPermissions: COURSE_AUTHOR_PERMS,
  },
};

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'text/csv': '.csv',
  'text/plain': '.txt',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
};

const SAFE_INLINE_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
};

const SAFE_PRIVATE_INLINE_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/webm',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
]);

function matchesMagicBytes(mimeType: string, buf: Buffer): boolean {
  switch (mimeType.toLowerCase()) {
    case 'image/png':
      return (
        buf.length >= 8 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47 &&
        buf[4] === 0x0d &&
        buf[5] === 0x0a &&
        buf[6] === 0x1a &&
        buf[7] === 0x0a
      );
    case 'image/jpeg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    case 'video/mp4':
    case 'audio/mp4':
      return (
        buf.length >= 8 &&
        buf.subarray(4, 8).toString('ascii') === 'ftyp'
      );
    case 'video/webm':
    case 'audio/webm':
      return (
        buf.length >= 4 &&
        buf[0] === 0x1a &&
        buf[1] === 0x45 &&
        buf[2] === 0xdf &&
        buf[3] === 0xa3
      );
    case 'audio/ogg':
      return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS';
    case 'audio/wav':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WAVE'
      );
    case 'audio/mpeg':
      return (
        (buf.length >= 3 && buf.subarray(0, 3).toString('ascii') === 'ID3') ||
        (buf.length >= 2 && buf[0] === 0xff && (buf[1]! & 0xe0) === 0xe0)
      );
    case 'application/pdf':
      return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'application/zip':
    case 'application/x-zip-compressed':
      return (
        buf.length >= 4 &&
        buf[0] === 0x50 &&
        buf[1] === 0x4b &&
        (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07) &&
        (buf[3] === 0x04 || buf[3] === 0x06 || buf[3] === 0x08)
      );
    case 'text/plain':
    case 'text/csv':
      // Reject NUL bytes in plain text / CSV uploads.
      return !buf.includes(0x00);
    default:
      return false;
  }
}

function sanitizeBaseName(fileName: string): string {
  const base = path.basename(fileName, path.extname(fileName));
  const cleaned = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'asset';
}

export interface StorageRouterDeps {
  storageProvider: IStorageProvider;
  authenticate: RequestHandler;
}

export function createStorageRouter(deps: StorageRouterDeps): Router {
  const router = Router();
  const { storageProvider, authenticate } = deps;

  router.post(
    '/upload-intent',
    authenticate,
    requireAnyPermission(
      PERMISSIONS.PRODUCTS_MANAGE_ANY,
      PERMISSIONS.COURSES_CREATE,
      PERMISSIONS.COURSES_UPDATE_OWN,
      PERMISSIONS.COURSES_UPDATE_ANY
    ),
    validateRequest({ body: createStorageUploadIntentSchema }),
    async (req, res) => {
      if (!req.auth) {
        throw new UnauthorizedError('Authentication is required');
      }

      const dto = req.body as CreateStorageUploadIntentDto;
      const policy = PURPOSE_POLICIES[dto.purpose];

      const hasPurposePermission = policy.requiredAnyPermissions.some((perm) =>
        req.auth!.permissions.includes(perm)
      );
      if (!hasPurposePermission) {
        throw new ForbiddenError(
          `Insufficient permissions to upload "${dto.purpose}" assets`
        );
      }

      if (!policy.allowedMimes.has(dto.mimeType)) {
        const msg = `Unsupported file type "${dto.mimeType}" for ${dto.purpose}`;
        throw new ValidationError([{ field: 'body.mimeType', issue: msg }], msg);
      }

      if (dto.sizeBytes > policy.maxBytes) {
        const msg = `File size exceeds maximum limit of ${policy.maxBytes} bytes for ${dto.purpose}`;
        throw new ValidationError([{ field: 'body.sizeBytes', issue: msg }], msg);
      }

      const ext = MIME_EXTENSIONS[dto.mimeType] ?? '';
      const uniquePart = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
      const storageKey = `${policy.folder}/${Date.now()}-${uniquePart}-${sanitizeBaseName(dto.fileName)}${ext}`;

      const result = await storageProvider.createSignedUploadUrl({
        storageKey,
        mimeType: dto.mimeType,
        sizeBytes: dto.sizeBytes,
        visibility: 'public',
      });

      sendSuccess(res, result, 201);
    }
  );

  // Local development signed upload/download & public serving endpoints
  if (storageProvider instanceof LocalStorageProvider) {
    router.put(
      '/local/upload/:token',
      express.raw({ type: '*/*', limit: '50mb' }),
      async (req, res) => {
        const token = String(req.params.token ?? '');
        const verified = storageProvider.verifyUploadToken(token);
        const body = req.body;

        if (!Buffer.isBuffer(body) || body.length === 0) {
          throw new ValidationError(
            [{ field: 'body', issue: 'Empty upload body' }],
            'Empty upload body'
          );
        }

        if (body.length > verified.maxSizeBytes) {
          throw new ValidationError(
            [{ field: 'body', issue: 'Uploaded file exceeds declared size limit' }],
            'Uploaded file exceeds declared size limit'
          );
        }

        const headerType = (req.header('content-type') ?? '')
          .split(';')[0]
          ?.trim()
          .toLowerCase();
        if (!headerType || headerType !== verified.mimeType.toLowerCase()) {
          throw new ValidationError(
            [
              {
                field: 'content-type',
                issue: 'Uploaded Content-Type is missing or does not match signed upload intent',
              },
            ],
            'Uploaded Content-Type is missing or does not match signed upload intent'
          );
        }

        if (!matchesMagicBytes(verified.mimeType, body)) {
          throw new ValidationError(
            [
              {
                field: 'body',
                issue: 'Uploaded file binary signature does not match declared MIME type',
              },
            ],
            'Uploaded file binary signature does not match declared MIME type'
          );
        }

        await storageProvider.writeObject(
          verified.storageKey,
          verified.visibility,
          body
        );

        sendSuccess(
          res,
          {
            storageKey: verified.storageKey,
            sizeBytes: body.length,
          },
          200
        );
      }
    );

function buildContentDisposition(
  disposition: 'inline' | 'attachment',
  rawName: string
): string {
  const cleaned = rawName.replace(/[\r\n\0-\x1f\x7f"\\]/g, '_').trim() || 'file';
  const asciiFallback =
    cleaned
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'file';
  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(cleaned)}`;
}

type ParsedByteRange =
  | { kind: 'ok'; start: number; end: number }
  | { kind: 'unsatisfiable' }
  | { kind: 'unsupported' };

function parseByteRange(
  rangeHeader: string,
  totalLength: number
): ParsedByteRange {
  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) {
    return { kind: 'unsupported' };
  }
  const spec = trimmed.slice(6).trim();
  // RFC 9110: multi-range requests fall back to full 200 response
  if (spec.includes(',')) {
    return { kind: 'unsupported' };
  }
  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || totalLength <= 0) {
    return { kind: 'unsatisfiable' };
  }
  const rawStart = match[1] ?? '';
  const rawEnd = match[2] ?? '';
  if (!rawStart && !rawEnd) {
    return { kind: 'unsatisfiable' };
  }

  // Suffix range: bytes=-500 (last 500 bytes)
  if (!rawStart && rawEnd) {
    const suffixLen = Number(rawEnd);
    if (!Number.isSafeInteger(suffixLen) || suffixLen <= 0) {
      return { kind: 'unsatisfiable' };
    }
    const start = Math.max(0, totalLength - suffixLen);
    return { kind: 'ok', start, end: totalLength - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd
    ? Math.min(Number(rawEnd), totalLength - 1)
    : totalLength - 1;

  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    start >= totalLength ||
    start > end
  ) {
    return { kind: 'unsatisfiable' };
  }

  return { kind: 'ok', start, end };
}

    router.get('/local/download/:token', async (req, res, next) => {
      const token = String(req.params.token ?? '');
      const verified = storageProvider.verifyDownloadToken(token);
      const { size: totalLength } = await storageProvider.statObject(
        verified.storageKey,
        'private'
      );

      const rawFileName =
        verified.fileName ?? path.basename(verified.storageKey);

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');

      const requestedMime = verified.mimeType?.toLowerCase();
      if (
        verified.inline &&
        requestedMime &&
        SAFE_PRIVATE_INLINE_MEDIA_MIMES.has(requestedMime)
      ) {
        // Signed token-gated inline media may be embedded from a separate web origin
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Type', requestedMime);
        res.setHeader(
          'Content-Disposition',
          buildContentDisposition('inline', rawFileName)
        );
        res.setHeader('Accept-Ranges', 'bytes');

        const rangeHeader = req.header('range');
        if (rangeHeader) {
          const parsed = parseByteRange(rangeHeader, totalLength);
          if (parsed.kind === 'unsatisfiable') {
            res.setHeader('Content-Range', `bytes */${totalLength}`);
            res.status(416).end();
            return;
          }
          if (parsed.kind === 'ok') {
            const { start, end } = parsed;
            res.setHeader(
              'Content-Range',
              `bytes ${start}-${end}/${totalLength}`
            );
            res.setHeader('Content-Length', String(end - start + 1));
            res.status(206);
            const stream = storageProvider.createObjectReadStream(
              verified.storageKey,
              'private',
              { start, end }
            );
            stream.on('error', next);
            req.on('close', () => stream.destroy());
            stream.pipe(res);
            return;
          }
        }

        res.setHeader('Content-Length', String(totalLength));
        res.status(200);
        const fullStream = storageProvider.createObjectReadStream(
          verified.storageKey,
          'private'
        );
        fullStream.on('error', next);
        req.on('close', () => fullStream.destroy());
        fullStream.pipe(res);
        return;
      }

      res.setHeader(
        'Content-Disposition',
        buildContentDisposition('attachment', rawFileName)
      );
      res.setHeader('Content-Length', String(totalLength));
      res.status(200);
      const attachmentStream = storageProvider.createObjectReadStream(
        verified.storageKey,
        'private'
      );
      attachmentStream.on('error', next);
      req.on('close', () => attachmentStream.destroy());
      attachmentStream.pipe(res);
    });

    router.get('/local/public/{*keyPath}', async (req, res) => {
      const rawParam = req.params.keyPath;
      const storageKey = Array.isArray(rawParam)
        ? rawParam.join('/')
        : String(rawParam ?? '');
      const data = await storageProvider.readObject(storageKey, 'public');

      const ext = path.extname(storageKey).toLowerCase();
      const safeInlineMime = SAFE_INLINE_CONTENT_TYPES[ext];
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      if (safeInlineMime) {
        res.setHeader('Content-Type', safeInlineMime);
      } else {
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader(
          'Content-Disposition',
          buildContentDisposition('attachment', path.basename(storageKey))
        );
      }
      res.status(200).send(data);
    });
  }

  return router;
}
