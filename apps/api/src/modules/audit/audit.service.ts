import mongoose, { Types, type ClientSession, type Connection } from 'mongoose';
import type {
  AdminListAuditLogsQueryDto,
  AuditLogResponseDto,
  PaginationMeta,
  Role,
} from '@robotics-platform/shared';
import { sanitizeMongoErrorMessage } from '../../config/database.js';
import type { AppLogger } from '../../logger/logger.js';
import { getAuditLogModel, type AuditLogRecord } from './audit-log.model.js';

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|secret|token|hash|cookie|authorization|apikey|api_key|credential/i;

/**
 * Value-level redaction for recognizable secret formats accidentally placed
 * under benign audit keys or error messages, without over-redacting normal prose.
 */
export function sanitizeAuditString(input: string): string {
  return input
    .replace(
      /\$argon2(?:id|i|d)\$v=\d+\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/=_-]+\$[A-Za-z0-9+/=_-]+/g,
      '[REDACTED_PASSWORD_HASH]'
    )
    .replace(
      /\bBearer\s+[A-Za-z0-9._+/=-]{10,}(?=$|[\s'",;)}\]])/gi,
      'Bearer [REDACTED_TOKEN]'
    )
    .replace(
      /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
      '[REDACTED_JWT]'
    )
    .replace(
      /\b(?:mongodb(?:\+srv)?|rediss?|smtps?|https?):\/\/[^/\s'"]*:[^/\s'"]+@[^\s'"]+/gi,
      '[REDACTED_CREDENTIAL_URI]'
    )
    .replace(
      /\b(?:sk_(?:live|test)_[A-Za-z0-9]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{16,})\b/g,
      '[REDACTED_API_KEY]'
    );
}

function sanitizeAuditValue(value: unknown, depth = 0): unknown {
  if (depth > 5) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeAuditValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        continue;
      }
      out[key] = sanitizeAuditValue(val, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string') {
    const redacted = sanitizeAuditString(value);
    return redacted.length > 300 ? `${redacted.slice(0, 300)}...` : redacted;
  }
  return value;
}

function sanitizeAuditObject(
  input: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!input) {
    return null;
  }
  const sanitized = sanitizeAuditValue(input);
  return typeof sanitized === 'object' && sanitized !== null && !Array.isArray(sanitized)
    ? (sanitized as Record<string, unknown>)
    : null;
}

export interface RecordAuditEventInput {
  actorId?: string | Types.ObjectId | null;
  actorRoles?: readonly Role[];
  action: string;
  resourceType: string;
  resourceId?: string | Types.ObjectId | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ipAddress?: string | null;
  requestId?: string | null;
  session?: ClientSession;
}

export class AuditService {
  private readonly connection: Connection;
  private readonly logger: AppLogger | undefined;

  constructor(options: { connection?: Connection; logger?: AppLogger } = {}) {
    this.connection = options.connection ?? mongoose.connection;
    this.logger = options.logger;
  }

  private get model() {
    return getAuditLogModel(this.connection);
  }

  /**
   * Appends a sanitized, immutable security/operational audit record.
   * When `session` is provided, participates atomically in the caller's MongoDB transaction.
   */
  async record(input: RecordAuditEventInput): Promise<void> {
    const actorObjectId =
      input.actorId instanceof Types.ObjectId
        ? input.actorId
        : typeof input.actorId === 'string' && Types.ObjectId.isValid(input.actorId)
          ? new Types.ObjectId(input.actorId)
          : null;

    const resourceId =
      input.resourceId instanceof Types.ObjectId
        ? input.resourceId.toString()
        : typeof input.resourceId === 'string' && input.resourceId.trim().length > 0
          ? input.resourceId.trim()
          : null;

    const doc: Omit<AuditLogRecord, 'createdAt'> = {
      actorId: actorObjectId,
      actorRoles: input.actorRoles ? [...input.actorRoles] : [],
      action: input.action,
      resourceType: input.resourceType,
      resourceId,
      before: sanitizeAuditObject(input.before),
      after: sanitizeAuditObject(input.after),
      ipAddress: input.ipAddress ? input.ipAddress.slice(0, 64) : null,
      requestId: input.requestId ? input.requestId.slice(0, 128) : null,
    };

    if (input.session) {
      await this.model.create([doc], { session: input.session });
      return;
    }

    try {
      await this.model.create(doc);
    } catch (error) {
      // Non-transactional audit events (e.g., failed login attempts) must not mask auth responses.
      const rawMsg = error instanceof Error ? error.message : String(error);
      const safeMsg = sanitizeAuditString(sanitizeMongoErrorMessage(rawMsg));
      this.logger?.error(
        { action: input.action, errorMessage: safeMsg },
        'Failed to persist standalone audit log record'
      );
    }
  }

  async list(query: AdminListAuditLogsQueryDto): Promise<{
    items: AuditLogResponseDto[];
    pagination: PaginationMeta;
  }> {
    const filter: Record<string, unknown> = {};
    if (query.action) {
      filter.action = query.action;
    }
    if (query.actorId) {
      filter.actorId = new Types.ObjectId(query.actorId);
    }
    if (query.resourceType) {
      filter.resourceType = query.resourceType;
    }
    if (query.resourceId) {
      filter.resourceId = query.resourceId;
    }

    const skip = (query.page - 1) * query.limit;

    const [docs, total] = await Promise.all([
      this.model
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean()
        .exec(),
      this.model.countDocuments(filter).exec(),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / query.limit));
    const items: AuditLogResponseDto[] = docs.map((doc) => ({
      id: doc._id.toString(),
      actorId: doc.actorId ? doc.actorId.toString() : null,
      actorRoles: doc.actorRoles,
      action: doc.action,
      resourceType: doc.resourceType,
      resourceId: doc.resourceId,
      before: doc.before ?? null,
      after: doc.after ?? null,
      ipAddress: doc.ipAddress ?? null,
      requestId: doc.requestId ?? null,
      createdAt:
        doc.createdAt instanceof Date
          ? doc.createdAt.toISOString()
          : new Date(doc.createdAt).toISOString(),
    }));

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrev: query.page > 1,
      },
    };
  }
}
