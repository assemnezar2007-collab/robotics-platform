import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import {
  API_ERROR_CODES,
  type AdjustInventoryRequestDto,
  type InventoryMovementDto,
  type InventoryRecordDto,
  type ListInventoryMovementsQueryDto,
  type ListInventoryQueryDto,
  type PaginationMeta,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../errors/index.js';
import { withTransaction } from '../../utils/transaction.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import {
  getInventoryMovementModel,
  type InventoryMovementRecord,
} from './inventory-movement.model.js';
import {
  computePublicAvailability,
  toInventoryMovementDto,
  toInventoryRecordDto,
} from './inventory.dto.js';
import { getInventoryModel, type InventoryRecord } from './inventory.model.js';

export { computePublicAvailability };

/**
 * Public cross-module inventory snapshot type exported by InventoryService
 * so sibling modules (e.g., `variants`) never import `inventory.model.ts`.
 */
export interface InventorySnapshot {
  variantId: string;
  productId: string;
  sku: string;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
  warehouseLocation: string;
  allowBackorder: boolean;
  isActive: boolean;
}

function toSnapshot(record: InventoryRecord): InventorySnapshot {
  return {
    variantId: record.variantId.toString(),
    productId: record.productId.toString(),
    sku: record.sku,
    onHand: record.onHand,
    reserved: record.reserved,
    lowStockThreshold: record.lowStockThreshold,
    warehouseLocation: record.warehouseLocation,
    allowBackorder: record.allowBackorder,
    isActive: record.isActive,
  };
}

function escapeRegexLiteral(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildPagination(
  page: number,
  limit: number,
  total: number
): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1,
  };
}

export interface InventoryServiceDeps {
  auditService: AuditService;
  connection?: Connection;
}

export class InventoryService {
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: InventoryServiceDeps) {
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get InventoryModel() {
    return getInventoryModel(this.connection);
  }

  private get MovementModel() {
    return getInventoryMovementModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = Promise.all([
        this.InventoryModel.init(),
        this.MovementModel.init(),
      ])
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async initializeForVariant(
    params: {
      variantId: Types.ObjectId;
      productId: Types.ObjectId;
      sku: string;
      initialStock: number;
      lowStockThreshold: number;
      warehouseLocation: string;
      allowBackorder: boolean;
      isActive?: boolean;
      actorId: string;
    },
    session?: ClientSession
  ): Promise<InventorySnapshot> {
    await this.ensureModelsReady();

    const [created] = await this.InventoryModel.create(
      [
        {
          variantId: params.variantId,
          productId: params.productId,
          sku: params.sku,
          onHand: params.initialStock,
          reserved: 0,
          lowStockThreshold: params.lowStockThreshold,
          warehouseLocation: params.warehouseLocation,
          allowBackorder: params.allowBackorder,
          isActive: params.isActive ?? true,
          deletedAt: null,
          version: 0,
        },
      ],
      session ? { session } : undefined
    );

    if (!created) {
      throw new Error('Failed to initialize inventory record');
    }

    if (params.initialStock > 0) {
      await this.MovementModel.create(
        [
          {
            variantId: params.variantId,
            sku: params.sku,
            type: 'restock',
            quantityDelta: params.initialStock,
            onHandAfter: params.initialStock,
            reservedAfter: 0,
            referenceType: 'manual',
            referenceId: null,
            reason: 'Initial stock upon variant creation',
            actorId: new Types.ObjectId(params.actorId),
          },
        ],
        session ? { session } : undefined
      );
    }

    return toSnapshot(created.toObject());
  }

  async syncSkuForVariant(
    variantId: Types.ObjectId,
    sku: string,
    session?: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    await this.InventoryModel.updateOne(
      { variantId, deletedAt: null },
      { $set: { sku } },
      session ? { session } : undefined
    ).exec();
  }

  async syncVariantState(
    variantId: Types.ObjectId,
    state: { isActive?: boolean; deletedAt?: Date | null },
    session?: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    const setFields: Record<string, unknown> = {};
    if (state.isActive !== undefined) setFields.isActive = state.isActive;
    if (state.deletedAt !== undefined) setFields.deletedAt = state.deletedAt;
    if (Object.keys(setFields).length === 0) return;

    await this.InventoryModel.updateOne(
      { variantId },
      { $set: setFields },
      session ? { session } : undefined
    ).exec();
  }

  async softDeleteByProductId(
    productId: Types.ObjectId,
    deletedAt: Date,
    session: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();

    const reservedCount = await this.InventoryModel.countDocuments({
      productId,
      deletedAt: null,
      reserved: { $gt: 0 },
    })
      .session(session)
      .exec();

    if (reservedCount > 0) {
      throw new ConflictError(
        'Cannot delete product while active checkout stock reservations exist'
      );
    }

    await this.InventoryModel.updateMany(
      { productId, deletedAt: null },
      { $set: { deletedAt, isActive: false } },
      { session }
    ).exec();
  }

  async getByVariantId(
    variantId: Types.ObjectId,
    session?: ClientSession
  ): Promise<InventorySnapshot | null> {
    await this.ensureModelsReady();
    const query = this.InventoryModel.findOne({ variantId, deletedAt: null });
    if (session) {
      query.session(session);
    }
    const rec = await query.lean<InventoryRecord | null>().exec();
    return rec ? toSnapshot(rec) : null;
  }

  async getByVariantIds(
    variantIds: readonly Types.ObjectId[]
  ): Promise<Map<string, InventorySnapshot>> {
    await this.ensureModelsReady();
    if (variantIds.length === 0) {
      return new Map();
    }
    const records = await this.InventoryModel.find({
      variantId: { $in: [...variantIds] },
      deletedAt: null,
    })
      .lean<InventoryRecord[]>()
      .exec();

    return new Map(records.map((rec) => [rec.variantId.toString(), toSnapshot(rec)]));
  }

  async getInStockProductIds(): Promise<Types.ObjectId[]> {
    await this.ensureModelsReady();
    const rows = await this.InventoryModel.find({
      deletedAt: null,
      isActive: true,
      $or: [
        { allowBackorder: true },
        { $expr: { $gt: [{ $subtract: ['$onHand', '$reserved'] }, 0] } },
      ],
    })
      .distinct('productId')
      .exec();

    return rows as Types.ObjectId[];
  }

  /**
   * Concurrency-safe atomic stock adjustment.
   * Uses a conditional MongoDB update guard inside a transaction so `onHand`
   * can NEVER drop below `reserved` or `0` even under concurrent adjustments.
   */
  async adjustStock(
    auth: AuthContext,
    variantId: string,
    dto: AdjustInventoryRequestDto,
    meta: RequestMetadata = {}
  ): Promise<InventoryRecordDto> {
    await this.ensureModelsReady();

    const variantObjectId = new Types.ObjectId(variantId);

    const updated = await withTransaction<InventoryRecord>(
      async (session) => {
        const existing = await this.InventoryModel.findOne({
          variantId: variantObjectId,
          deletedAt: null,
        })
          .session(session)
          .lean<InventoryRecord | null>()
          .exec();

        if (!existing) {
          throw new NotFoundError('Inventory record not found for variant');
        }

        const setFields: Record<string, unknown> = {};
        if (dto.lowStockThreshold !== undefined) {
          setFields.lowStockThreshold = dto.lowStockThreshold;
        }
        if (dto.warehouseLocation !== undefined) {
          setFields.warehouseLocation = dto.warehouseLocation;
        }
        if (dto.allowBackorder !== undefined) {
          setFields.allowBackorder = dto.allowBackorder;
        }

        const filter: Record<string, unknown> = {
          variantId: variantObjectId,
          deletedAt: null,
        };

        // Atomic non-negative & >= reserved invariant guard for negative deltas
        if (dto.quantityDelta < 0) {
          const absDelta = Math.abs(dto.quantityDelta);
          filter.$expr = {
            $gte: [{ $subtract: ['$onHand', '$reserved'] }, absDelta],
          };
        }

        const updateDoc: Record<string, unknown> = {
          $inc: { onHand: dto.quantityDelta, version: 1 },
        };
        if (Object.keys(setFields).length > 0) {
          updateDoc.$set = setFields;
        }

        const result = await this.InventoryModel.findOneAndUpdate(
          filter,
          updateDoc,
          { returnDocument: 'after', session }
        )
          .lean<InventoryRecord | null>()
          .exec();

        if (!result) {
          throw new ConflictError(
            `Insufficient available stock for SKU ${existing.sku} to apply delta ${dto.quantityDelta}`,
            API_ERROR_CODES.INSUFFICIENT_STOCK
          );
        }

        await this.MovementModel.create(
          [
            {
              variantId: result.variantId,
              sku: result.sku,
              type: dto.type,
              quantityDelta: dto.quantityDelta,
              onHandAfter: result.onHand,
              reservedAfter: result.reserved,
              referenceType: 'manual',
              referenceId: null,
              reason: dto.reason,
              actorId: new Types.ObjectId(auth.userId),
            },
          ],
          { session }
        );

        return result;
      },
      { connection: this.connection }
    );

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'inventory.adjusted',
      resourceType: 'inventory',
      resourceId: updated.variantId.toString(),
      after: {
        sku: updated.sku,
        type: dto.type,
        quantityDelta: dto.quantityDelta,
        onHandAfter: updated.onHand,
        reservedAfter: updated.reserved,
        reason: dto.reason,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toInventoryRecordDto(updated);
  }

  /**
   * Atomic reservation helper ready for Phase 4 Checkout.
   */
  async reserveStock(
    params: {
      variantId: Types.ObjectId;
      quantity: number;
      orderId: string;
      actorId?: string | null;
      reason?: string;
    },
    session: ClientSession
  ): Promise<InventorySnapshot> {
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new ValidationError(
        [{ field: 'quantity', issue: 'Reservation quantity must be a positive integer' }],
        'Reservation quantity must be a positive integer'
      );
    }

    await this.ensureModelsReady();

    const updated = await this.InventoryModel.findOneAndUpdate(
      {
        variantId: params.variantId,
        deletedAt: null,
        isActive: true,
        $or: [
          { allowBackorder: true },
          {
            $expr: {
              $gte: [{ $subtract: ['$onHand', '$reserved'] }, params.quantity],
            },
          },
        ],
      },
      {
        $inc: { reserved: params.quantity, version: 1 },
      },
      { returnDocument: 'after', session }
    )
      .lean<InventoryRecord | null>()
      .exec();

    if (!updated) {
      throw new ConflictError(
        'Insufficient available stock for reservation',
        API_ERROR_CODES.INSUFFICIENT_STOCK
      );
    }

    await this.MovementModel.create(
      [
        {
          variantId: updated.variantId,
          sku: updated.sku,
          type: 'reservation',
          quantityDelta: -params.quantity,
          onHandAfter: updated.onHand,
          reservedAfter: updated.reserved,
          referenceType: 'order',
          referenceId: params.orderId,
          reason: params.reason ?? `Checkout reservation for order ${params.orderId}`,
          actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
        },
      ],
      { session }
    );

    return toSnapshot(updated);
  }

  /**
   * Commits previously reserved stock upon server-verified payment capture.
   * Atomically decrements both `onHand` and `reserved` and appends an immutable `sale_deduction` ledger record.
   */
  async commitReservedStock(
    params: {
      variantId: Types.ObjectId;
      quantity: number;
      orderId: string;
      actorId?: string | null;
      reason?: string;
    },
    session: ClientSession
  ): Promise<InventorySnapshot> {
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new ValidationError(
        [{ field: 'quantity', issue: 'Commit quantity must be a positive integer' }],
        'Commit quantity must be a positive integer'
      );
    }

    await this.ensureModelsReady();

    const updated = await this.InventoryModel.findOneAndUpdate(
      {
        variantId: params.variantId,
        reserved: { $gte: params.quantity },
        onHand: { $gte: params.quantity },
      },
      {
        $inc: { onHand: -params.quantity, reserved: -params.quantity, version: 1 },
      },
      { returnDocument: 'after', session }
    )
      .lean<InventoryRecord | null>()
      .exec();

    if (!updated) {
      throw new ConflictError(
        'Unable to commit reserved stock: reservation or on-hand balance mismatch',
        API_ERROR_CODES.INSUFFICIENT_STOCK
      );
    }

    await this.MovementModel.create(
      [
        {
          variantId: updated.variantId,
          sku: updated.sku,
          type: 'sale_deduction',
          quantityDelta: -params.quantity,
          onHandAfter: updated.onHand,
          reservedAfter: updated.reserved,
          referenceType: 'order',
          referenceId: params.orderId,
          reason: params.reason ?? `Payment confirmed sale deduction for order ${params.orderId}`,
          actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
        },
      ],
      { session }
    );

    return toSnapshot(updated);
  }

  /**
   * Releases previously reserved stock upon order cancellation, payment rejection, or reservation expiry.
   */
  async releaseReservedStock(
    params: {
      variantId: Types.ObjectId;
      quantity: number;
      orderId: string;
      referenceType?: 'order' | 'expiry_job';
      actorId?: string | null;
      reason?: string;
    },
    session: ClientSession
  ): Promise<InventorySnapshot> {
    if (!Number.isInteger(params.quantity) || params.quantity <= 0) {
      throw new ValidationError(
        [{ field: 'quantity', issue: 'Release quantity must be a positive integer' }],
        'Release quantity must be a positive integer'
      );
    }

    await this.ensureModelsReady();

    const updated = await this.InventoryModel.findOneAndUpdate(
      {
        variantId: params.variantId,
        reserved: { $gte: params.quantity },
      },
      {
        $inc: { reserved: -params.quantity, version: 1 },
      },
      { returnDocument: 'after', session }
    )
      .lean<InventoryRecord | null>()
      .exec();

    if (!updated) {
      throw new ConflictError(
        'Unable to release reserved stock: reserved balance is lower than requested quantity',
        API_ERROR_CODES.INSUFFICIENT_STOCK
      );
    }

    await this.MovementModel.create(
      [
        {
          variantId: updated.variantId,
          sku: updated.sku,
          type: 'reservation_release',
          quantityDelta: params.quantity,
          onHandAfter: updated.onHand,
          reservedAfter: updated.reserved,
          referenceType: params.referenceType ?? 'order',
          referenceId: params.orderId,
          reason: params.reason ?? `Stock reservation released for order ${params.orderId}`,
          actorId: params.actorId ? new Types.ObjectId(params.actorId) : null,
        },
      ],
      { session }
    );

    return toSnapshot(updated);
  }

  /**
   * Restocks committed physical items back into inventory during an audited order refund.
   */
  async restockReturn(
    params: {
      variantId: Types.ObjectId;
      quantity: number;
      orderId: string;
      actorId: string;
      reason: string;
    },
    session: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    if (params.quantity <= 0) return;

    const updated = await this.InventoryModel.findOneAndUpdate(
      {
        variantId: params.variantId,
        deletedAt: null,
      },
      {
        $inc: { onHand: params.quantity, version: 1 },
      },
      { returnDocument: 'after', session }
    )
      .lean<InventoryRecord | null>()
      .exec();

    if (!updated) {
      return;
    }

    await this.MovementModel.create(
      [
        {
          variantId: updated.variantId,
          sku: updated.sku,
          type: 'return_restock',
          quantityDelta: params.quantity,
          onHandAfter: updated.onHand,
          reservedAfter: updated.reserved,
          referenceType: 'order',
          referenceId: params.orderId,
          reason: params.reason,
          actorId: new Types.ObjectId(params.actorId),
        },
      ],
      { session }
    );
  }

  async listInventory(
    query: ListInventoryQueryDto
  ): Promise<{ items: InventoryRecordDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();

    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.productId) {
      filter.productId = new Types.ObjectId(query.productId);
    }
    if (query.q) {
      const escaped = escapeRegexLiteral(query.q);
      filter.$or = [
        { sku: { $regex: escaped, $options: 'i' } },
        { warehouseLocation: { $regex: escaped, $options: 'i' } },
      ];
    }
    if (query.lowStockOnly) {
      filter.$expr = {
        $lte: [{ $subtract: ['$onHand', '$reserved'] }, '$lowStockThreshold'],
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      this.InventoryModel.find(filter)
        .sort({ updatedAt: -1, sku: 1 })
        .skip(skip)
        .limit(query.limit)
        .lean<InventoryRecord[]>()
        .exec(),
      this.InventoryModel.countDocuments(filter).exec(),
    ]);

    return {
      items: records.map((rec) => toInventoryRecordDto(rec)),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  async listMovements(
    variantId: string,
    query: ListInventoryMovementsQueryDto
  ): Promise<{ items: InventoryMovementDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();

    const variantObjectId = new Types.ObjectId(variantId);
    const exists = await this.InventoryModel.exists({
      variantId: variantObjectId,
    }).exec();
    if (!exists) {
      throw new NotFoundError('Inventory record not found for variant');
    }

    const filter: Record<string, unknown> = { variantId: variantObjectId };
    if (query.type) {
      filter.type = query.type;
    }

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      this.MovementModel.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(query.limit)
        .lean<InventoryMovementRecord[]>()
        .exec(),
      this.MovementModel.countDocuments(filter).exec(),
    ]);

    return {
      items: records.map(toInventoryMovementDto),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  async getLowStockCount(): Promise<number> {
    await this.ensureModelsReady();
    return this.InventoryModel.countDocuments({
      deletedAt: null,
      $expr: {
        $lte: [{ $subtract: ['$onHand', '$reserved'] }, '$lowStockThreshold'],
      },
    }).exec();
  }

  async listInventoryReportRows(limit: number): Promise<
    Array<{
      sku: string;
      warehouseLocation: string;
      onHand: number;
      reserved: number;
      available: number;
      lowStockThreshold: number;
      isLowStock: boolean;
    }>
  > {
    await this.ensureModelsReady();
    const records = await this.InventoryModel.find({ deletedAt: null })
      .sort({ onHand: 1, sku: 1 })
      .limit(limit)
      .lean<InventoryRecord[]>()
      .exec();
    return records.map((r) => {
      const available = Math.max(0, r.onHand - r.reserved);
      return {
        sku: r.sku,
        warehouseLocation: r.warehouseLocation ?? 'Main',
        onHand: r.onHand,
        reserved: r.reserved,
        available,
        lowStockThreshold: r.lowStockThreshold,
        isLowStock: available <= r.lowStockThreshold,
      };
    });
  }
}
