import { randomUUID } from 'node:crypto';
import mongoose, { Types, type ClientSession, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  DEFAULT_USER_ROLES,
  type AuthMessageResponseDto,
  type AuthSessionResponseDto,
  type AuthUserMeDto,
  type ForgotPasswordRequestDto,
  type LoginRequestDto,
  type PublicUserDto,
  type RegisterRequestDto,
  type ResendVerificationRequestDto,
  type ResetPasswordRequestDto,
  type VerifyEmailRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import type { AppEnv } from '../../config/env.js';
import {
  ApplicationError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../errors/index.js';
import type { AppLogger } from '../../logger/logger.js';
import type {
  EmailMessage,
  IEmailProvider,
} from '../../providers/email/email.interface.js';
import {
  buildPasswordResetEmail,
  buildVerificationEmail,
} from '../../providers/email/email-templates.js';
import {
  generateSecureToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from '../../utils/crypto.js';
import { createJwtConfigFromEnv, signAccessToken } from '../../utils/jwt.js';
import { withTransaction } from '../../utils/transaction.js';
import { getAuditLogModel } from '../audit/audit-log.model.js';
import type { AuditService } from '../audit/audit.service.js';
import { resolveRuntimePermissionsForRoles } from '../roles/role.model.js';
import { toAuthUserMeDto, toPublicUserDto } from '../users/user.dto.js';
import { getUserModel, type UserDocument } from '../users/user.model.js';
import { getAuthTokenModel } from './auth-token.model.js';
import {
  getRefreshSessionModel,
  type RefreshRevokeReason,
} from './refresh-session.model.js';

const EMAIL_VERIFICATION_TTL_HOURS = 24;
const EMAIL_VERIFICATION_TTL_MS = EMAIL_VERIFICATION_TTL_HOURS * 60 * 60 * 1_000;
const PASSWORD_RESET_TTL_MINUTES = 60;
const PASSWORD_RESET_TTL_MS = PASSWORD_RESET_TTL_MINUTES * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;
const MAX_IN_FLIGHT_POST_COMMIT_EMAILS = 50;

type RefreshTxOutcome =
  | { outcome: 'ok'; user: UserDocument; refreshMaxAgeMs: number }
  | { outcome: 'expired' }
  | { outcome: 'concurrent_reuse' }
  | { outcome: 'account_invalid' };

export interface RequestMetadata {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

export interface RegisterResult {
  user: PublicUserDto;
  emailDispatched: boolean;
  message: string;
}

export interface AuthTokenPairResult {
  response: AuthSessionResponseDto;
  rawRefreshToken: string;
  refreshMaxAgeMs: number;
}

export interface AuthServiceDeps {
  env: Pick<
    AppEnv,
    | 'appWebUrl'
    | 'jwtAccessSecret'
    | 'jwtAccessTtl'
    | 'refreshTokenTtlDays'
    | 'refreshFamilyMaxDays'
  >;
  emailProvider: IEmailProvider;
  auditService: AuditService;
  connection?: Connection;
  logger?: AppLogger;
  runTransaction?: typeof withTransaction;
  now?: () => Date;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

let cachedDummyHashPromise: Promise<string> | null = null;
function getDummyPasswordHash(): Promise<string> {
  if (cachedDummyHashPromise === null) {
    cachedDummyHashPromise = hashPassword('dummy-timing-equalizer-password-1A');
  }
  return cachedDummyHashPromise;
}

export class AuthService {
  private readonly env: AuthServiceDeps['env'];
  private readonly emailProvider: IEmailProvider;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private readonly logger: AppLogger | undefined;
  private readonly runTransaction: typeof withTransaction;
  private readonly nowFn: () => Date;
  private readonly pendingEmails = new Set<Promise<void>>();
  private initPromise: Promise<void> | null = null;

  constructor(deps: AuthServiceDeps) {
    this.env = deps.env;
    this.emailProvider = deps.emailProvider;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
    this.logger = deps.logger;
    this.runTransaction = deps.runTransaction ?? withTransaction;
    this.nowFn = deps.now ?? (() => new Date());
  }

  /**
   * Dispatches a post-commit transactional email without blocking anti-enumeration
   * HTTP responses on slow external SMTP network latency. Strictly bounded in
   * concurrency to prevent resource exhaustion and catches all errors safely.
   */
  private dispatchPostCommitEmail(
    message: EmailMessage,
    context: { flow: 'resend_verification' | 'forgot_password'; userId: string; requestId?: string }
  ): void {
    if (this.pendingEmails.size >= MAX_IN_FLIGHT_POST_COMMIT_EMAILS) {
      this.logger?.warn(
        { flow: context.flow, requestId: context.requestId },
        'Post-commit email dispatch queue at capacity; skipping immediate SMTP send'
      );
      return;
    }

    const task = (async () => {
      try {
        const delivery = await this.emailProvider.send(message);
        if (!delivery.sent) {
          this.logger?.warn(
            {
              flow: context.flow,
              userId: context.userId,
              requestId: context.requestId,
            },
            'Post-commit email delivery failed; user may request resend'
          );
        }
      } catch (error) {
        this.logger?.error(
          {
            flow: context.flow,
            userId: context.userId,
            requestId: context.requestId,
            errorName: error instanceof Error ? error.name : 'Error',
          },
          'Unexpected error during post-commit email delivery'
        );
      }
    })();

    this.pendingEmails.add(task);
    void task.finally(() => {
      this.pendingEmails.delete(task);
    });
  }

  async waitForPendingEmails(): Promise<void> {
    if (this.pendingEmails.size === 0) {
      return;
    }
    await Promise.allSettled(Array.from(this.pendingEmails));
  }

  private get UserModel() {
    return getUserModel(this.connection);
  }

  private get RefreshSessionModel() {
    return getRefreshSessionModel(this.connection);
  }

  private get AuthTokenModel() {
    return getAuthTokenModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = Promise.all([
        this.UserModel.init(),
        this.RefreshSessionModel.init(),
        this.AuthTokenModel.init(),
        getAuditLogModel(this.connection).init(),
      ])
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private async revokeAllUserSessionsInTx(
    userId: Types.ObjectId,
    reason: RefreshRevokeReason,
    now: Date,
    session: ClientSession
  ): Promise<void> {
    await this.RefreshSessionModel.updateMany(
      { userId, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: reason } },
      { session }
    ).exec();
  }

  async register(
    dto: RegisterRequestDto,
    meta: RequestMetadata = {}
  ): Promise<RegisterResult> {
    await this.ensureModelsReady();

    // Generate password hash and verification token OUTSIDE the transaction
    // so MongoDB transaction retries remain deterministic and hold no locks during Argon2id.
    const passwordHash = await hashPassword(dto.password);
    const rawVerificationToken = generateSecureToken(32);
    const verificationTokenHash = hashToken(rawVerificationToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS);

    let createdUserDto: PublicUserDto;

    try {
      createdUserDto = await withTransaction<PublicUserDto>(
        async (session) => {
          const existing = await this.UserModel.findOne({ email: dto.email })
            .select('_id')
            .session(session)
            .exec();
          if (existing !== null) {
            throw new ConflictError(
              'An account with this email address already exists',
              API_ERROR_CODES.DUPLICATE_RESOURCE
            );
          }

          const [created] = await this.UserModel.create(
            [
              {
                email: dto.email,
                passwordHash,
                firstName: dto.firstName,
                lastName: dto.lastName,
                roles: [...DEFAULT_USER_ROLES],
                preferredLanguage: dto.preferredLanguage,
                status: 'pending_verification',
                isEmailVerified: false,
                tokenVersion: 0,
              },
            ],
            { session }
          );

          if (!created) {
            throw new Error('Failed to create user account');
          }

          await this.AuthTokenModel.create(
            [
              {
                userId: created._id,
                purpose: 'email_verification',
                email: created.email,
                tokenHash: verificationTokenHash,
                expiresAt,
                usedAt: null,
                revokedAt: null,
              },
            ],
            { session }
          );

          await this.auditService.record({
            actorId: created._id,
            actorRoles: created.roles,
            action: 'auth.register',
            resourceType: 'user',
            resourceId: created._id,
            after: {
              roles: created.roles,
              status: created.status,
              preferredLanguage: created.preferredLanguage,
            },
            ipAddress: meta.ipAddress ?? null,
            requestId: meta.requestId ?? null,
            session,
          });

          return toPublicUserDto(created);
        },
        { connection: this.connection }
      );
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          'An account with this email address already exists',
          API_ERROR_CODES.DUPLICATE_RESOURCE
        );
      }
      throw error;
    }

    // Deliver verification email strictly AFTER database commit.
    const emailMessage = buildVerificationEmail({
      to: createdUserDto.email,
      firstName: createdUserDto.firstName,
      token: rawVerificationToken,
      appWebUrl: this.env.appWebUrl,
      expiresHours: EMAIL_VERIFICATION_TTL_HOURS,
      language: createdUserDto.preferredLanguage,
    });
    const delivery = await this.emailProvider.send(emailMessage);

    if (!delivery.sent) {
      this.logger?.warn(
        { userId: createdUserDto.id, requestId: meta.requestId },
        'Registration committed but verification email delivery failed; user may request resend'
      );
    }

    return {
      user: createdUserDto,
      emailDispatched: delivery.sent,
      message: delivery.sent
        ? 'Account created. Please check your email to verify your account.'
        : 'Account created, but we could not send the verification email right now. Please request a new verification email.',
    };
  }

  async verifyEmail(
    dto: VerifyEmailRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const tokenHash = hashToken(dto.token);
    const now = new Date();

    await withTransaction<void>(
      async (session) => {
        // Atomic single-use claim prevents replay and concurrent verification races.
        const claimedToken = await this.AuthTokenModel.findOneAndUpdate(
          {
            tokenHash,
            purpose: 'email_verification',
            usedAt: null,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          { $set: { usedAt: now } },
          { returnDocument: 'after', session }
        ).exec();

        if (claimedToken === null) {
          throw new ApplicationError(
            'Verification token is invalid or has expired',
            400,
            API_ERROR_CODES.BAD_REQUEST
          );
        }

        // Verify ownership of the bound email address on a non-deleted, non-suspended user.
        const user = await this.UserModel.findOne({
          _id: claimedToken.userId,
          email: claimedToken.email,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!user || user.status === 'suspended') {
          throw new ApplicationError(
            'Verification token is invalid or has expired',
            400,
            API_ERROR_CODES.BAD_REQUEST
          );
        }

        const previousStatus = user.status;
        user.isEmailVerified = true;
        if (user.status === 'pending_verification') {
          user.status = 'active';
        }
        await user.save({ session });

        // Revoke any other outstanding verification tokens for this user.
        await this.AuthTokenModel.updateMany(
          {
            userId: user._id,
            purpose: 'email_verification',
            _id: { $ne: claimedToken._id },
            usedAt: null,
            revokedAt: null,
          },
          { $set: { revokedAt: now } },
          { session }
        ).exec();

        await this.auditService.record({
          actorId: user._id,
          actorRoles: user.roles,
          action: 'auth.email_verified',
          resourceType: 'user',
          resourceId: user._id,
          before: { status: previousStatus, isEmailVerified: false },
          after: { status: user.status, isEmailVerified: true },
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });
      },
      { connection: this.connection }
    );

    return {
      message: 'Email verified successfully. You may now sign in.',
    };
  }

  async resendVerification(
    dto: ResendVerificationRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const genericResponse: AuthMessageResponseDto = {
      message:
        'If an unverified account exists for this email, a verification link has been sent.',
    };

    const user = await this.UserModel.findOne({
      email: dto.email,
      deletedAt: null,
    })
      .select('_id email firstName preferredLanguage status isEmailVerified roles')
      .lean()
      .exec();

    if (
      !user ||
      user.isEmailVerified ||
      user.status !== 'pending_verification'
    ) {
      // Equalize lightweight token-generation CPU work without performing SMTP I/O.
      hashToken(generateSecureToken(32));
      return genericResponse;
    }

    const rawToken = generateSecureToken(32);
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + EMAIL_VERIFICATION_TTL_MS);

    await this.runTransaction<void>(
      async (session) => {
        await this.AuthTokenModel.updateMany(
          {
            userId: user._id,
            purpose: 'email_verification',
            usedAt: null,
            revokedAt: null,
          },
          { $set: { revokedAt: now } },
          { session }
        ).exec();

        await this.AuthTokenModel.create(
          [
            {
              userId: user._id,
              purpose: 'email_verification',
              email: user.email,
              tokenHash,
              expiresAt,
              usedAt: null,
              revokedAt: null,
            },
          ],
          { session }
        );

        await this.auditService.record({
          actorId: user._id,
          actorRoles: user.roles,
          action: 'auth.verification_resent',
          resourceType: 'user',
          resourceId: user._id,
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });
      },
      { connection: this.connection }
    );

    // Dispatch email strictly AFTER DB commit without stalling HTTP response on SMTP RTT.
    this.dispatchPostCommitEmail(
      buildVerificationEmail({
        to: user.email,
        firstName: user.firstName,
        token: rawToken,
        appWebUrl: this.env.appWebUrl,
        expiresHours: EMAIL_VERIFICATION_TTL_HOURS,
        language: user.preferredLanguage,
      }),
      {
        flow: 'resend_verification',
        userId: user._id.toString(),
        ...(meta.requestId !== undefined ? { requestId: meta.requestId } : {}),
      }
    );

    return genericResponse;
  }

  async login(
    dto: LoginRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AuthTokenPairResult> {
    await this.ensureModelsReady();

    const user = await this.UserModel.findOne({ email: dto.email })
      .select('+passwordHash')
      .exec();

    if (!user || user.deletedAt !== null) {
      // Equalize Argon2id timing against unknown/deleted emails.
      await verifyPassword(dto.password, await getDummyPasswordHash());
      await this.auditService.record({
        actorId: null,
        actorRoles: ['guest'],
        action: 'auth.login_failed',
        resourceType: 'auth',
        after: { reason: 'invalid_credentials' },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    const passwordMatches = await verifyPassword(dto.password, user.passwordHash);
    if (!passwordMatches) {
      await this.auditService.record({
        actorId: user._id,
        actorRoles: user.roles,
        action: 'auth.login_failed',
        resourceType: 'user',
        resourceId: user._id,
        after: { reason: 'invalid_credentials' },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.status === 'suspended') {
      await this.auditService.record({
        actorId: user._id,
        actorRoles: user.roles,
        action: 'auth.login_failed',
        resourceType: 'user',
        resourceId: user._id,
        after: { reason: 'account_suspended' },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      throw new ForbiddenError('Account is suspended');
    }

    if (!user.isEmailVerified || user.status === 'pending_verification') {
      await this.auditService.record({
        actorId: user._id,
        actorRoles: user.roles,
        action: 'auth.login_failed',
        resourceType: 'user',
        resourceId: user._id,
        after: { reason: 'email_unverified' },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      throw new ForbiddenError('Email verification is required before signing in');
    }

    // Generate refresh token & session identifiers OUTSIDE the transaction.
    const rawRefreshToken = generateSecureToken(32);
    const refreshTokenHash = hashToken(rawRefreshToken);
    const tokenFamilyId = randomUUID();
    const now = new Date();
    const refreshMaxAgeMs = this.env.refreshTokenTtlDays * DAY_MS;
    const expiresAt = new Date(now.getTime() + refreshMaxAgeMs);
    const familyExpiresAt = new Date(
      now.getTime() + this.env.refreshFamilyMaxDays * DAY_MS
    );

    const updatedUser = await withTransaction(
      async (session) => {
        await this.RefreshSessionModel.create(
          [
            {
              userId: user._id,
              tokenFamilyId,
              tokenHash: refreshTokenHash,
              replacedByTokenHash: null,
              userAgent: (meta.userAgent ?? 'unknown').slice(0, 512),
              ipAddress: (meta.ipAddress ?? 'unknown').slice(0, 64),
              familyExpiresAt,
              expiresAt,
              revokedAt: null,
              revokedReason: null,
            },
          ],
          { session }
        );

        const fresh = await this.UserModel.findOneAndUpdate(
          { _id: user._id, deletedAt: null, status: 'active' },
          { $set: { lastLoginAt: now } },
          { returnDocument: 'after', session }
        ).exec();

        if (!fresh) {
          throw new UnauthorizedError('Invalid email or password');
        }

        await this.auditService.record({
          actorId: fresh._id,
          actorRoles: fresh.roles,
          action: 'auth.login_success',
          resourceType: 'user',
          resourceId: fresh._id,
          after: { sessionFamilyId: tokenFamilyId },
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });

        return fresh;
      },
      { connection: this.connection }
    );

    // Issue signed access token strictly AFTER DB commit.
    const signedAccess = await signAccessToken(
      {
        sub: updatedUser._id.toString(),
        roles: updatedUser.roles,
        tokenVersion: updatedUser.tokenVersion,
      },
      createJwtConfigFromEnv(this.env)
    );

    const publicUser = toPublicUserDto(updatedUser);
    const permissions = await resolveRuntimePermissionsForRoles(
      publicUser.roles,
      this.connection
    );

    return {
      response: {
        user: publicUser,
        permissions,
        token: {
          accessToken: signedAccess.accessToken,
          tokenType: signedAccess.tokenType,
          expiresIn: signedAccess.expiresIn,
        },
      },
      rawRefreshToken,
      refreshMaxAgeMs,
    };
  }

  private async triggerRefreshReuseRevocation(
    userId: Types.ObjectId,
    tokenFamilyId: string,
    meta: RequestMetadata
  ): Promise<void> {
    const now = new Date();
    await withTransaction<void>(
      async (session) => {
        await this.revokeAllUserSessionsInTx(
          userId,
          'reuse_detected',
          now,
          session
        );
        const user = await this.UserModel.findOneAndUpdate(
          { _id: userId },
          { $inc: { tokenVersion: 1 } },
          { returnDocument: 'after', session }
        ).exec();

        await this.auditService.record({
          actorId: userId,
          actorRoles: user?.roles ?? [],
          action: 'auth.refresh_reuse_detected',
          resourceType: 'user',
          resourceId: userId,
          after: {
            sessionFamilyId: tokenFamilyId,
            actionTaken: 'revoked_all_user_sessions_and_incremented_token_version',
          },
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });
      },
      { connection: this.connection }
    );
  }

  async refresh(
    rawRefreshToken: string | null,
    meta: RequestMetadata = {},
    options: { beforeCommitHook?: (session: ClientSession) => Promise<void> } = {}
  ): Promise<AuthTokenPairResult> {
    await this.ensureModelsReady();

    if (
      typeof rawRefreshToken !== 'string' ||
      rawRefreshToken.trim().length < 16 ||
      rawRefreshToken.length > 4_096
    ) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    const incomingHash = hashToken(rawRefreshToken);
    const existingSession = await this.RefreshSessionModel.findOne({
      tokenHash: incomingHash,
    })
      .lean()
      .exec();

    if (!existingSession) {
      throw new UnauthorizedError('Invalid refresh token');
    }

    const now = this.nowFn();

    // REUSE DETECTION: Presenting an already-revoked (including already-rotated) token
    // immediately revokes ALL active sessions for the affected user + bumps tokenVersion.
    // Exception: sessions previously marked strictly 'expired' are rejected without revoking healthy devices.
    if (existingSession.revokedAt !== null) {
      if (existingSession.revokedReason === 'expired') {
        throw new UnauthorizedError('Refresh token has expired');
      }
      await this.triggerRefreshReuseRevocation(
        existingSession.userId,
        existingSession.tokenFamilyId,
        meta
      );
      throw new UnauthorizedError('Refresh token reuse detected; all sessions revoked');
    }

    if (
      existingSession.expiresAt <= now ||
      existingSession.familyExpiresAt <= now
    ) {
      await this.RefreshSessionModel.updateOne(
        { _id: existingSession._id, revokedAt: null },
        { $set: { revokedAt: now, revokedReason: 'expired' } }
      ).exec();
      throw new UnauthorizedError('Refresh token has expired');
    }

    // Pre-generate replacement refresh token OUTSIDE the retryable transaction.
    const nextRawRefreshToken = generateSecureToken(32);
    const nextRefreshTokenHash = hashToken(nextRawRefreshToken);

    const txResult = await this.runTransaction<RefreshTxOutcome>(
      async (session) => {
        const txNow = this.nowFn();
        const slidingExpiry = new Date(
          txNow.getTime() + this.env.refreshTokenTtlDays * DAY_MS
        );
        const nextExpiresAt =
          slidingExpiry < existingSession.familyExpiresAt
            ? slidingExpiry
            : existingSession.familyExpiresAt;
        const refreshMaxAgeMs = Math.max(
          1_000,
          nextExpiresAt.getTime() - txNow.getTime()
        );

        // Atomic conditional rotation: only ONE concurrent request can claim revokedAt === null.
        const rotated = await this.RefreshSessionModel.findOneAndUpdate(
          {
            _id: existingSession._id,
            revokedAt: null,
            expiresAt: { $gt: txNow },
            familyExpiresAt: { $gt: txNow },
          },
          {
            $set: {
              revokedAt: txNow,
              revokedReason: 'rotated',
              replacedByTokenHash: nextRefreshTokenHash,
            },
          },
          { returnDocument: 'after', session }
        ).exec();

        if (rotated === null) {
          // Re-check both expiry boundaries against this attempt's timestamp before
          // classifying a failed rotation as token reuse (prevents false global
          // revocation if the session expired across a pre-tx / retry boundary).
          if (
            txNow >= existingSession.expiresAt ||
            txNow >= existingSession.familyExpiresAt
          ) {
            await this.RefreshSessionModel.updateOne(
              { _id: existingSession._id, revokedAt: null },
              { $set: { revokedAt: txNow, revokedReason: 'expired' } },
              { session }
            ).exec();
            return { outcome: 'expired' };
          }
          return { outcome: 'concurrent_reuse' };
        }

        const user = await this.UserModel.findOne({
          _id: existingSession.userId,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!user || user.status !== 'active' || !user.isEmailVerified) {
          await this.revokeAllUserSessionsInTx(
            existingSession.userId,
            'account_suspended',
            txNow,
            session
          );
          return { outcome: 'account_invalid' };
        }

        await this.RefreshSessionModel.create(
          [
            {
              userId: user._id,
              tokenFamilyId: existingSession.tokenFamilyId,
              tokenHash: nextRefreshTokenHash,
              replacedByTokenHash: null,
              userAgent: (meta.userAgent ?? existingSession.userAgent).slice(
                0,
                512
              ),
              ipAddress: (meta.ipAddress ?? existingSession.ipAddress).slice(
                0,
                64
              ),
              familyExpiresAt: existingSession.familyExpiresAt,
              expiresAt: nextExpiresAt,
              revokedAt: null,
              revokedReason: null,
            },
          ],
          { session }
        );

        await this.auditService.record({
          actorId: user._id,
          actorRoles: user.roles,
          action: 'auth.token_refreshed',
          resourceType: 'refresh_session',
          resourceId: existingSession.tokenFamilyId,
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });

        if (options.beforeCommitHook) {
          await options.beforeCommitHook(session);
        }

        return { outcome: 'ok', user, refreshMaxAgeMs };
      },
      { connection: this.connection }
    );

    if (txResult.outcome === 'expired') {
      throw new UnauthorizedError('Refresh token has expired');
    }

    if (txResult.outcome === 'account_invalid') {
      throw new UnauthorizedError('Session is no longer valid');
    }

    if (txResult.outcome === 'concurrent_reuse') {
      await this.triggerRefreshReuseRevocation(
        existingSession.userId,
        existingSession.tokenFamilyId,
        meta
      );
      throw new UnauthorizedError('Refresh token reuse detected; all sessions revoked');
    }

    const refreshedUser = txResult.user;

    // Issue fresh access token AFTER commit using live DB roles & tokenVersion.
    const signedAccess = await signAccessToken(
      {
        sub: refreshedUser._id.toString(),
        roles: refreshedUser.roles,
        tokenVersion: refreshedUser.tokenVersion,
      },
      createJwtConfigFromEnv(this.env)
    );

    const publicUser = toPublicUserDto(refreshedUser);
    const permissions = await resolveRuntimePermissionsForRoles(
      publicUser.roles,
      this.connection
    );

    return {
      response: {
        user: publicUser,
        permissions,
        token: {
          accessToken: signedAccess.accessToken,
          tokenType: signedAccess.tokenType,
          expiresIn: signedAccess.expiresIn,
        },
      },
      rawRefreshToken: nextRawRefreshToken,
      refreshMaxAgeMs: txResult.refreshMaxAgeMs,
    };
  }

  async logout(
    rawRefreshToken: string | null,
    auth: AuthContext,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const now = new Date();
    const userObjectId = new Types.ObjectId(auth.userId);

    if (
      typeof rawRefreshToken === 'string' &&
      rawRefreshToken.trim().length >= 16 &&
      rawRefreshToken.length <= 4_096
    ) {
      const tokenHash = hashToken(rawRefreshToken);
      await withTransaction<void>(
        async (session) => {
          const target = await this.RefreshSessionModel.findOne({
            tokenHash,
            userId: userObjectId,
          })
            .session(session)
            .exec();

          if (target) {
            await this.RefreshSessionModel.updateMany(
              {
                userId: userObjectId,
                tokenFamilyId: target.tokenFamilyId,
                revokedAt: null,
              },
              { $set: { revokedAt: now, revokedReason: 'logout' } },
              { session }
            ).exec();
          }

          await this.auditService.record({
            actorId: userObjectId,
            actorRoles: auth.roles,
            action: 'auth.logout',
            resourceType: 'user',
            resourceId: userObjectId,
            after: {
              sessionFamilyId: target?.tokenFamilyId ?? null,
            },
            ipAddress: meta.ipAddress ?? null,
            requestId: meta.requestId ?? null,
            session,
          });
        },
        { connection: this.connection }
      );
    } else {
      await this.auditService.record({
        actorId: userObjectId,
        actorRoles: auth.roles,
        action: 'auth.logout',
        resourceType: 'user',
        resourceId: userObjectId,
        after: { sessionFamilyId: null },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
    }

    return { message: 'Signed out successfully.' };
  }

  async logoutAll(
    auth: AuthContext,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const now = new Date();
    const userObjectId = new Types.ObjectId(auth.userId);

    await withTransaction<void>(
      async (session) => {
        await this.revokeAllUserSessionsInTx(
          userObjectId,
          'logout_all',
          now,
          session
        );
        await this.UserModel.updateOne(
          { _id: userObjectId },
          { $inc: { tokenVersion: 1 } },
          { session }
        ).exec();

        await this.auditService.record({
          actorId: userObjectId,
          actorRoles: auth.roles,
          action: 'auth.logout_all',
          resourceType: 'user',
          resourceId: userObjectId,
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });
      },
      { connection: this.connection }
    );

    return { message: 'Signed out from all devices successfully.' };
  }

  async forgotPassword(
    dto: ForgotPasswordRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const genericResponse: AuthMessageResponseDto = {
      message:
        'If an account exists for this email, password reset instructions have been sent.',
    };

    const user = await this.UserModel.findOne({
      email: dto.email,
      deletedAt: null,
    })
      .select('_id email firstName preferredLanguage status isEmailVerified roles')
      .lean()
      .exec();

    if (!user || user.status !== 'active' || !user.isEmailVerified) {
      // Equalize lightweight token-generation CPU work without performing SMTP I/O.
      hashToken(generateSecureToken(32));
      return genericResponse;
    }

    const rawResetToken = generateSecureToken(32);
    const resetTokenHash = hashToken(rawResetToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

    await this.runTransaction<void>(
      async (session) => {
        // Invalidate previous outstanding reset tokens for this user.
        await this.AuthTokenModel.updateMany(
          {
            userId: user._id,
            purpose: 'password_reset',
            usedAt: null,
            revokedAt: null,
          },
          { $set: { revokedAt: now } },
          { session }
        ).exec();

        await this.AuthTokenModel.create(
          [
            {
              userId: user._id,
              purpose: 'password_reset',
              email: user.email,
              tokenHash: resetTokenHash,
              expiresAt,
              usedAt: null,
              revokedAt: null,
            },
          ],
          { session }
        );

        await this.auditService.record({
          actorId: user._id,
          actorRoles: user.roles,
          action: 'auth.password_reset_requested',
          resourceType: 'user',
          resourceId: user._id,
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });
      },
      { connection: this.connection }
    );

    // Dispatch email strictly AFTER DB commit without stalling HTTP response on SMTP RTT.
    this.dispatchPostCommitEmail(
      buildPasswordResetEmail({
        to: user.email,
        firstName: user.firstName,
        token: rawResetToken,
        appWebUrl: this.env.appWebUrl,
        expiresMinutes: PASSWORD_RESET_TTL_MINUTES,
        language: user.preferredLanguage,
      }),
      {
        flow: 'forgot_password',
        userId: user._id.toString(),
        ...(meta.requestId !== undefined ? { requestId: meta.requestId } : {}),
      }
    );

    return genericResponse;
  }

  async resetPassword(
    dto: ResetPasswordRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    // Hash password and token digest OUTSIDE transaction.
    const tokenHash = hashToken(dto.token);
    const newPasswordHash = await hashPassword(dto.newPassword);
    const now = new Date();

    await withTransaction<void>(
      async (session) => {
        // Atomic single-use claim prevents concurrent reset replay.
        const claimedToken = await this.AuthTokenModel.findOneAndUpdate(
          {
            tokenHash,
            purpose: 'password_reset',
            usedAt: null,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          { $set: { usedAt: now } },
          { returnDocument: 'after', session }
        ).exec();

        if (claimedToken === null) {
          throw new ApplicationError(
            'Password reset token is invalid or has expired',
            400,
            API_ERROR_CODES.BAD_REQUEST
          );
        }

        const user = await this.UserModel.findOne({
          _id: claimedToken.userId,
          email: claimedToken.email,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!user || user.status !== 'active' || !user.isEmailVerified) {
          throw new ApplicationError(
            'Password reset token is invalid or has expired',
            400,
            API_ERROR_CODES.BAD_REQUEST
          );
        }

        await this.UserModel.updateOne(
          { _id: user._id },
          {
            $set: { passwordHash: newPasswordHash },
            $inc: { tokenVersion: 1 },
          },
          { session }
        ).exec();

        await this.revokeAllUserSessionsInTx(
          user._id,
          'password_reset',
          now,
          session
        );

        await this.AuthTokenModel.updateMany(
          {
            userId: user._id,
            purpose: 'password_reset',
            _id: { $ne: claimedToken._id },
            usedAt: null,
            revokedAt: null,
          },
          { $set: { revokedAt: now } },
          { session }
        ).exec();

        await this.auditService.record({
          actorId: user._id,
          actorRoles: user.roles,
          action: 'auth.password_reset_completed',
          resourceType: 'user',
          resourceId: user._id,
          ipAddress: meta.ipAddress ?? null,
          requestId: meta.requestId ?? null,
          session,
        });
      },
      { connection: this.connection }
    );

    return {
      message: 'Password has been reset successfully. Please sign in again.',
    };
  }

  async getMe(auth: AuthContext): Promise<AuthUserMeDto> {
    const user = await this.UserModel.findOne({
      _id: new Types.ObjectId(auth.userId),
      deletedAt: null,
    })
      .lean()
      .exec();

    if (!user) {
      throw new NotFoundError('User account not found');
    }

    const effectivePermissions = await resolveRuntimePermissionsForRoles(
      user.roles,
      this.connection
    );

    return toAuthUserMeDto(user, effectivePermissions);
  }
}
