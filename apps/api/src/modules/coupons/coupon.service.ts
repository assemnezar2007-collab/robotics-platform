import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import {
  API_ERROR_CODES,
  type AuthMessageResponseDto,
  type CouponAnalyticsDto,
  type CouponDto,
  type CreateCouponRequestDto,
  type UpdateCouponRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import { getCouponRedemptionModel } from './coupon-redemption.model.js';
import { getCouponModel, type CouponRecord } from './coupon.model.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface CouponLineItemInput {
  itemType: 'product_variant' | 'course';
  productId: string | null;
  courseId: string | null;
  categoryId: string;
  lineTotal: number;
}

export interface CouponEvaluationResult {
  couponId: string;
  code: string;
  discountType: CouponRecord['discountType'];
  discountAmount: number;
  freeShipping: boolean;
}

export interface UserOrderHistoryChecker {
  hasPriorPaidOrder(userId: string): Promise<boolean>;
}

function toCouponDto(record: CouponRecord): CouponDto {
  return {
    id: record._id.toString(),
    code: record.code,
    description: record.description ?? null,
    discountType: record.discountType,
    discountValue: record.discountValue,
    maxDiscountAmount: record.maxDiscountAmount ?? null,
    minOrderAmount: record.minOrderAmount,
    scope: record.scope,
    applicableIds: (record.applicableIds ?? []).map((id) => id.toString()),
    startsAt: record.startsAt ? record.startsAt.toISOString() : null,
    expiresAt: record.expiresAt ? record.expiresAt.toISOString() : null,
    maxTotalUses: record.maxTotalUses ?? null,
    usedCount: record.usedCount,
    maxUsesPerUser: record.maxUsesPerUser,
    firstOrderOnly: record.firstOrderOnly,
    isActive: record.isActive,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export interface CouponsServiceDeps {
  auditService: AuditService;
  connection?: Connection;
}

export class CouponsService {
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private orderHistoryChecker: UserOrderHistoryChecker | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: CouponsServiceDeps) {
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  setOrderHistoryChecker(checker: UserOrderHistoryChecker): void {
    this.orderHistoryChecker = checker;
  }

  private get CouponModel() {
    return getCouponModel(this.connection);
  }

  private get RedemptionModel() {
    return getCouponRedemptionModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = Promise.all([
        this.CouponModel.init(),
        this.RedemptionModel.init(),
      ])
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async listCoupons(): Promise<CouponDto[]> {
    await this.ensureModelsReady();
    const records = await this.CouponModel.find({ deletedAt: null })
      .sort({ createdAt: -1 })
      .lean<CouponRecord[]>()
      .exec();
    return records.map(toCouponDto);
  }

  async getCouponAnalytics(fromDate?: Date): Promise<CouponAnalyticsDto[]> {
    await this.ensureModelsReady();
    const redemptionPipeline: mongoose.PipelineStage[] = [];
    if (fromDate) {
      redemptionPipeline.push({ $match: { redeemedAt: { $gte: fromDate } } });
    }
    redemptionPipeline.push({
      $group: {
        _id: '$couponId',
        redemptionsCount: { $sum: 1 },
        totalDiscountGranted: { $sum: '$discountApplied' },
        users: { $addToSet: '$userId' },
      },
    });

    const [coupons, agg] = await Promise.all([
      this.CouponModel.find({ deletedAt: null })
        .sort({ usedCount: -1, createdAt: -1 })
        .lean<CouponRecord[]>()
        .exec(),
      this.RedemptionModel.aggregate<{
        _id: Types.ObjectId;
        redemptionsCount: number;
        totalDiscountGranted: number;
        users: Types.ObjectId[];
      }>(redemptionPipeline).exec(),
    ]);

    const aggMap = new Map(
      agg.map((row) => [
        row._id.toString(),
        {
          redemptionsCount: row.redemptionsCount ?? 0,
          totalDiscountGranted: row.totalDiscountGranted ?? 0,
          uniqueUsers: row.users?.length ?? 0,
        },
      ])
    );

    return coupons.map((c) => {
      const stats = aggMap.get(c._id.toString());
      return {
        couponId: c._id.toString(),
        code: c.code,
        discountType: c.discountType,
        isActive: c.isActive,
        usedCount: fromDate ? (stats?.redemptionsCount ?? 0) : c.usedCount,
        maxTotalUses: c.maxTotalUses ?? null,
        totalDiscountGranted: stats?.totalDiscountGranted ?? 0,
        uniqueUsers: stats?.uniqueUsers ?? 0,
      };
    });
  }

  async createCoupon(
    auth: AuthContext,
    dto: CreateCouponRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CouponDto> {
    await this.ensureModelsReady();
    try {
      const created = await this.CouponModel.create({
        code: dto.code,
        description: dto.description ?? null,
        discountType: dto.discountType,
        discountValue: dto.discountValue,
        maxDiscountAmount: dto.maxDiscountAmount ?? null,
        minOrderAmount: dto.minOrderAmount,
        scope: dto.scope,
        applicableIds: dto.applicableIds.map((id) => new Types.ObjectId(id)),
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        maxTotalUses: dto.maxTotalUses ?? null,
        usedCount: 0,
        maxUsesPerUser: dto.maxUsesPerUser,
        firstOrderOnly: dto.firstOrderOnly,
        isActive: dto.isActive,
        deletedAt: null,
      });

      const result = toCouponDto(created.toObject());
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'coupons.created',
        resourceType: 'coupon',
        resourceId: result.id,
        after: { code: result.code, discountType: result.discountType },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });
      return result;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(`Coupon code "${dto.code}" already exists`);
      }
      throw error;
    }
  }

  async updateCoupon(
    auth: AuthContext,
    couponId: string,
    dto: UpdateCouponRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CouponDto> {
    await this.ensureModelsReady();
    const existing = await this.CouponModel.findOne({
      _id: new Types.ObjectId(couponId),
      deletedAt: null,
    }).exec();
    if (!existing) {
      throw new NotFoundError('Coupon not found');
    }

    const nextType = dto.discountType ?? existing.discountType;
    const nextValue = dto.discountValue ?? existing.discountValue;
    if (
      (nextType === 'percentage' && (nextValue < 1 || nextValue > 100)) ||
      (nextType === 'fixed_amount' && nextValue < 100) ||
      (nextType === 'free_shipping' && nextValue !== 0)
    ) {
      throw new UnprocessableEntityError(
        'Invalid discountValue for coupon discountType'
      );
    }

    if (dto.description !== undefined) existing.description = dto.description;
    existing.discountType = nextType;
    existing.discountValue = nextValue;
    if (dto.maxDiscountAmount !== undefined) {
      existing.maxDiscountAmount = dto.maxDiscountAmount;
    }
    if (dto.minOrderAmount !== undefined) {
      existing.minOrderAmount = dto.minOrderAmount;
    }
    if (dto.scope !== undefined) existing.scope = dto.scope;
    if (dto.applicableIds !== undefined) {
      existing.applicableIds = dto.applicableIds.map(
        (id) => new Types.ObjectId(id)
      );
    }
    if (dto.startsAt !== undefined) {
      existing.startsAt = dto.startsAt ? new Date(dto.startsAt) : null;
    }
    if (dto.expiresAt !== undefined) {
      existing.expiresAt = dto.expiresAt ? new Date(dto.expiresAt) : null;
    }
    if (
      existing.startsAt &&
      existing.expiresAt &&
      existing.startsAt.getTime() >= existing.expiresAt.getTime()
    ) {
      throw new UnprocessableEntityError('expiresAt must be after startsAt');
    }
    if (dto.maxTotalUses !== undefined) existing.maxTotalUses = dto.maxTotalUses;
    if (dto.maxUsesPerUser !== undefined) {
      existing.maxUsesPerUser = dto.maxUsesPerUser;
    }
    if (dto.firstOrderOnly !== undefined) {
      existing.firstOrderOnly = dto.firstOrderOnly;
    }
    if (dto.isActive !== undefined) existing.isActive = dto.isActive;

    await existing.save();
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'coupons.updated',
      resourceType: 'coupon',
      resourceId: couponId,
      after: { updatedFields: Object.keys(dto) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });
    return toCouponDto(existing.toObject());
  }

  async deleteCoupon(
    auth: AuthContext,
    couponId: string,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();
    const updated = await this.CouponModel.findOneAndUpdate(
      { _id: new Types.ObjectId(couponId), deletedAt: null },
      { $set: { deletedAt: new Date(), isActive: false } },
      { returnDocument: 'before' }
    )
      .lean<CouponRecord | null>()
      .exec();
    if (!updated) {
      throw new NotFoundError('Coupon not found');
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'coupons.deleted',
      resourceType: 'coupon',
      resourceId: couponId,
      before: { code: updated.code },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });
    return { message: 'Coupon deleted successfully' };
  }

  async evaluateCoupon(params: {
    code: string;
    userId: string | null;
    items: readonly CouponLineItemInput[];
    subtotal: number;
    shippingTotal: number;
  }): Promise<CouponEvaluationResult> {
    await this.ensureModelsReady();
    const normalizedCode = params.code.trim().toUpperCase();
    const coupon = await this.CouponModel.findOne({
      code: normalizedCode,
      deletedAt: null,
    })
      .lean<CouponRecord | null>()
      .exec();

    if (!coupon || !coupon.isActive) {
      throw new UnprocessableEntityError(
        'Coupon code is invalid or inactive',
        API_ERROR_CODES.COUPON_INVALID
      );
    }

    const now = Date.now();
    if (coupon.startsAt && coupon.startsAt.getTime() > now) {
      throw new UnprocessableEntityError(
        'Coupon is not active yet',
        API_ERROR_CODES.COUPON_INVALID
      );
    }
    if (coupon.expiresAt && coupon.expiresAt.getTime() < now) {
      throw new UnprocessableEntityError(
        'Coupon has expired',
        API_ERROR_CODES.COUPON_INVALID
      );
    }
    if (
      coupon.maxTotalUses !== null &&
      coupon.usedCount >= coupon.maxTotalUses
    ) {
      throw new UnprocessableEntityError(
        'Coupon usage limit has been reached',
        API_ERROR_CODES.COUPON_INVALID
      );
    }

    if (params.userId) {
      const userUses = await this.RedemptionModel.countDocuments({
        couponId: coupon._id,
        userId: new Types.ObjectId(params.userId),
      }).exec();
      if (userUses >= coupon.maxUsesPerUser) {
        throw new UnprocessableEntityError(
          'You have already reached the usage limit for this coupon',
          API_ERROR_CODES.COUPON_INVALID
        );
      }

      if (coupon.firstOrderOnly && this.orderHistoryChecker) {
        const hasPrior = await this.orderHistoryChecker.hasPriorPaidOrder(
          params.userId
        );
        if (hasPrior) {
          throw new UnprocessableEntityError(
            'This coupon is valid for first orders only',
            API_ERROR_CODES.COUPON_INVALID
          );
        }
      }
    }

    if (params.subtotal < coupon.minOrderAmount) {
      throw new UnprocessableEntityError(
        'Order subtotal does not meet the minimum amount for this coupon',
        API_ERROR_CODES.COUPON_INVALID
      );
    }

    const applicableSet = new Set(
      (coupon.applicableIds ?? []).map((id) => id.toString())
    );
    const eligibleSubtotal = params.items.reduce((sum, item) => {
      switch (coupon.scope) {
        case 'all':
          return sum + item.lineTotal;
        case 'courses_only':
          return item.itemType === 'course' ? sum + item.lineTotal : sum;
        case 'products_only':
          return item.itemType === 'product_variant'
            ? sum + item.lineTotal
            : sum;
        case 'categories':
          return applicableSet.has(item.categoryId)
            ? sum + item.lineTotal
            : sum;
        case 'courses':
          return item.courseId && applicableSet.has(item.courseId)
            ? sum + item.lineTotal
            : sum;
        case 'products':
          return item.productId && applicableSet.has(item.productId)
            ? sum + item.lineTotal
            : sum;
        default:
          return sum;
      }
    }, 0);

    if (eligibleSubtotal <= 0) {
      throw new UnprocessableEntityError(
        'Coupon does not apply to any items in your cart',
        API_ERROR_CODES.COUPON_INVALID
      );
    }

    let discountAmount = 0;
    let freeShipping = false;
    if (coupon.discountType === 'percentage') {
      discountAmount = Math.floor(
        (eligibleSubtotal * coupon.discountValue) / 100
      );
      if (
        coupon.maxDiscountAmount !== null &&
        discountAmount > coupon.maxDiscountAmount
      ) {
        discountAmount = coupon.maxDiscountAmount;
      }
    } else if (coupon.discountType === 'fixed_amount') {
      discountAmount = Math.min(coupon.discountValue, eligibleSubtotal);
    } else if (coupon.discountType === 'free_shipping') {
      freeShipping = true;
      discountAmount = params.shippingTotal;
    }

    return {
      couponId: coupon._id.toString(),
      code: coupon.code,
      discountType: coupon.discountType,
      discountAmount,
      freeShipping,
    };
  }

  /**
   * Atomically claims coupon usage inside the checkout transaction so parallel
   * checkouts can NEVER bypass `maxTotalUses` or `maxUsesPerUser` (FR-CPN-04 / R-04).
   */
  async claimCouponForOrder(
    params: {
      couponId: Types.ObjectId;
      userId: Types.ObjectId;
      orderId: Types.ObjectId;
      discountApplied: number;
    },
    session: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();

    const alreadyRecorded = await this.RedemptionModel.exists({
      couponId: params.couponId,
      orderId: params.orderId,
    })
      .session(session)
      .exec();
    if (alreadyRecorded) {
      return;
    }

    const now = new Date();
    const claimed = await this.CouponModel.findOneAndUpdate(
      {
        _id: params.couponId,
        deletedAt: null,
        isActive: true,
        $and: [
          {
            $or: [{ startsAt: null }, { startsAt: { $lte: now } }],
          },
          {
            $or: [{ expiresAt: null }, { expiresAt: { $gte: now } }],
          },
          {
            $or: [
              { maxTotalUses: null },
              { $expr: { $lt: ['$usedCount', '$maxTotalUses'] } },
            ],
          },
        ],
      },
      { $inc: { usedCount: 1 } },
      { returnDocument: 'after', session }
    )
      .lean<CouponRecord | null>()
      .exec();

    if (!claimed) {
      throw new UnprocessableEntityError(
        'Coupon is no longer available or has reached its maximum usage limit',
        API_ERROR_CODES.COUPON_INVALID
      );
    }

    const userUses = await this.RedemptionModel.countDocuments({
      couponId: params.couponId,
      userId: params.userId,
    })
      .session(session)
      .exec();

    if (userUses >= claimed.maxUsesPerUser) {
      throw new UnprocessableEntityError(
        'You have already reached the usage limit for this coupon',
        API_ERROR_CODES.COUPON_INVALID
      );
    }

    await this.RedemptionModel.create(
      [
        {
          couponId: params.couponId,
          userId: params.userId,
          orderId: params.orderId,
          discountApplied: params.discountApplied,
          redeemedAt: now,
        },
      ],
      { session }
    );
  }

  /**
   * Releases a claimed coupon redemption when an unpaid order is cancelled, failed, or expired.
   */
  async releaseCouponForOrder(
    params: {
      couponId: Types.ObjectId;
      orderId: Types.ObjectId;
    },
    session: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();

    const deleted = await this.RedemptionModel.findOneAndDelete(
      {
        couponId: params.couponId,
        orderId: params.orderId,
      },
      { session }
    ).exec();

    if (deleted) {
      await this.CouponModel.updateOne(
        { _id: params.couponId, usedCount: { $gt: 0 } },
        { $inc: { usedCount: -1 } },
        { session }
      ).exec();
    }
  }

  /**
   * Idempotently ensures coupon redemption is recorded upon payment confirmation.
   */
  async recordRedemption(
    params: {
      couponId: Types.ObjectId;
      userId: Types.ObjectId;
      orderId: Types.ObjectId;
      discountApplied: number;
    },
    session: ClientSession
  ): Promise<void> {
    await this.claimCouponForOrder(params, session);
  }
}
