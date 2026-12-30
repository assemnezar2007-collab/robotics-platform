import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import type {
  AdminProductVariantDto,
  AuthMessageResponseDto,
  CreateVariantRequestDto,
  PublicProductVariantDto,
  UpdateVariantRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import { withTransaction } from '../../utils/transaction.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import {
  getProductVariantModel,
  type ProductVariantRecord,
} from './product-variant.model.js';
import { toAdminVariantDto, toPublicVariantDto } from './variant.dto.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface ProductPriceSyncHandler {
  assertProductExists(
    productId: Types.ObjectId,
    session?: ClientSession
  ): Promise<void>;
  syncProductPriceRange(
    productId: Types.ObjectId,
    prices: readonly number[],
    session?: ClientSession
  ): Promise<void>;
}

export interface VariantsServiceDeps {
  inventoryService: InventoryService;
  auditService: AuditService;
  connection?: Connection;
}

export class VariantsService {
  private readonly inventoryService: InventoryService;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private productSyncHandler: ProductPriceSyncHandler | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(deps: VariantsServiceDeps) {
    this.inventoryService = deps.inventoryService;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  setProductSyncHandler(handler: ProductPriceSyncHandler): void {
    this.productSyncHandler = handler;
  }

  private get VariantModel() {
    return getProductVariantModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.VariantModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private async syncPriceRange(
    productId: Types.ObjectId,
    session?: ClientSession
  ): Promise<void> {
    if (!this.productSyncHandler) {
      return;
    }
    const query = this.VariantModel.find({
      productId,
      deletedAt: null,
      isActive: true,
    }).select('price');

    if (session) {
      query.session(session);
    }

    const activeVariants = await query
      .lean<Array<{ price: number }>>()
      .exec();
    await this.productSyncHandler.syncProductPriceRange(
      productId,
      activeVariants.map((v) => v.price),
      session
    );
  }

  async getVariantCheckoutInfo(variantId: string): Promise<{
    id: string;
    productId: string;
    sku: string;
    title: string;
    price: number;
    costPrice: number;
    imageUrl: string | null;
    isActive: boolean;
  } | null> {
    await this.ensureModelsReady();
    const rec = await this.VariantModel.findOne({
      _id: new Types.ObjectId(variantId),
      deletedAt: null,
    })
      .select('+costPrice')
      .lean<ProductVariantRecord | null>()
      .exec();
    if (!rec) return null;
    return {
      id: rec._id.toString(),
      productId: rec.productId.toString(),
      sku: rec.sku,
      title: rec.title,
      price: rec.price,
      costPrice: rec.costPrice ?? 0,
      imageUrl: rec.imageUrl ?? null,
      isActive: rec.isActive,
    };
  }

  async listPublicVariantsForProduct(
    productId: Types.ObjectId
  ): Promise<PublicProductVariantDto[]> {
    await this.ensureModelsReady();

    const records = await this.VariantModel.find({
      productId,
      deletedAt: null,
      isActive: true,
    })
      .sort({ isDefault: -1, price: 1, createdAt: 1 })
      .lean<ProductVariantRecord[]>()
      .exec();

    const inventoryMap = await this.inventoryService.getByVariantIds(
      records.map((r) => r._id)
    );

    return records.map((rec) =>
      toPublicVariantDto(rec, inventoryMap.get(rec._id.toString()) ?? null)
    );
  }

  async listAdminVariantsForProduct(
    productId: Types.ObjectId
  ): Promise<AdminProductVariantDto[]> {
    await this.ensureModelsReady();

    const records = await this.VariantModel.find({
      productId,
      deletedAt: null,
    })
      .select('+costPrice')
      .sort({ isDefault: -1, price: 1, createdAt: 1 })
      .lean<ProductVariantRecord[]>()
      .exec();

    const inventoryMap = await this.inventoryService.getByVariantIds(
      records.map((r) => r._id)
    );

    return records.map((rec) =>
      toAdminVariantDto(rec, inventoryMap.get(rec._id.toString()) ?? null)
    );
  }

  async listActiveVariantsForProducts(
    productIds: readonly Types.ObjectId[]
  ): Promise<Map<string, PublicProductVariantDto[]>> {
    await this.ensureModelsReady();

    if (productIds.length === 0) {
      return new Map();
    }

    const records = await this.VariantModel.find({
      productId: { $in: [...productIds] },
      deletedAt: null,
      isActive: true,
    })
      .sort({ isDefault: -1, price: 1 })
      .lean<ProductVariantRecord[]>()
      .exec();

    const inventoryMap = await this.inventoryService.getByVariantIds(
      records.map((r) => r._id)
    );

    const grouped = new Map<string, PublicProductVariantDto[]>();
    for (const rec of records) {
      const pid = rec.productId.toString();
      const dto = toPublicVariantDto(
        rec,
        inventoryMap.get(rec._id.toString()) ?? null
      );
      const list = grouped.get(pid);
      if (list) {
        list.push(dto);
      } else {
        grouped.set(pid, [dto]);
      }
    }

    return grouped;
  }

  async createVariant(
    auth: AuthContext,
    productId: string,
    dto: CreateVariantRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AdminProductVariantDto> {
    await this.ensureModelsReady();

    const productObjectId = new Types.ObjectId(productId);

    const { variant, inventory } = await withTransaction(
      async (session) => {
        if (this.productSyncHandler) {
          await this.productSyncHandler.assertProductExists(
            productObjectId,
            session
          );
        }

        const existingCount = await this.VariantModel.countDocuments({
          productId: productObjectId,
          deletedAt: null,
        })
          .session(session)
          .exec();

        const shouldBeDefault = dto.isDefault || existingCount === 0;
        if (shouldBeDefault && existingCount > 0) {
          await this.VariantModel.updateMany(
            { productId: productObjectId, deletedAt: null, isDefault: true },
            { $set: { isDefault: false } },
            { session }
          ).exec();
        }

        let createdDoc;
        try {
          const createdArr = await this.VariantModel.create(
            [
              {
                productId: productObjectId,
                sku: dto.sku,
                barcode: dto.barcode ?? null,
                title: dto.title,
                attributes: dto.attributes,
                price: dto.price,
                compareAtPrice: dto.compareAtPrice ?? null,
                costPrice: dto.costPrice,
                weightGrams: dto.weightGrams,
                dimensionsCm: dto.dimensionsCm ?? null,
                imageUrl: dto.imageUrl ?? null,
                isDefault: shouldBeDefault,
                isActive: dto.isActive,
                deletedAt: null,
              },
            ],
            { session }
          );
          createdDoc = createdArr[0];
        } catch (error) {
          if (isDuplicateKeyError(error)) {
            throw new ConflictError(`SKU "${dto.sku}" already exists`);
          }
          throw error;
        }

        if (!createdDoc) {
          throw new Error('Failed to create variant');
        }

        const inv = await this.inventoryService.initializeForVariant(
          {
            variantId: createdDoc._id,
            productId: productObjectId,
            sku: dto.sku,
            initialStock: dto.initialStock,
            lowStockThreshold: dto.lowStockThreshold,
            warehouseLocation: dto.warehouseLocation,
            allowBackorder: dto.allowBackorder,
            isActive: dto.isActive,
            actorId: auth.userId,
          },
          session
        );

        await this.syncPriceRange(productObjectId, session);

        return {
          variant: createdDoc.toObject() as ProductVariantRecord,
          inventory: inv,
        };
      },
      { connection: this.connection }
    );

    const dtoOut = toAdminVariantDto(variant, inventory);
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'variants.created',
      resourceType: 'product_variant',
      resourceId: dtoOut.id,
      after: {
        productId: dtoOut.productId,
        sku: dtoOut.sku,
        price: dtoOut.price,
        initialStock: dto.initialStock,
      },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return dtoOut;
  }

  async updateVariant(
    auth: AuthContext,
    variantId: string,
    dto: UpdateVariantRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AdminProductVariantDto> {
    await this.ensureModelsReady();

    const variantObjectId = new Types.ObjectId(variantId);

    const { variant, inventory } = await withTransaction(
      async (session) => {
        const existing = await this.VariantModel.findOne({
          _id: variantObjectId,
          deletedAt: null,
        })
          .select('+costPrice')
          .session(session)
          .exec();

        if (!existing) {
          throw new NotFoundError('Product variant not found');
        }

        const nextPrice = dto.price ?? existing.price;
        const nextCompare =
          dto.compareAtPrice !== undefined
            ? dto.compareAtPrice
            : existing.compareAtPrice;
        if (nextCompare !== null && nextCompare < nextPrice) {
          throw new UnprocessableEntityError(
            'Compare-at price must be greater than or equal to price'
          );
        }

        const skuChanged = dto.sku !== undefined && dto.sku !== existing.sku;
        const activeChanged =
          dto.isActive !== undefined && dto.isActive !== existing.isActive;

        if (dto.sku !== undefined) existing.sku = dto.sku;
        if (dto.barcode !== undefined) existing.barcode = dto.barcode;
        if (dto.title !== undefined) existing.title = dto.title;
        if (dto.attributes !== undefined) existing.attributes = dto.attributes;
        if (dto.price !== undefined) existing.price = dto.price;
        if (dto.compareAtPrice !== undefined) {
          existing.compareAtPrice = dto.compareAtPrice;
        }
        if (dto.costPrice !== undefined) existing.costPrice = dto.costPrice;
        if (dto.weightGrams !== undefined) {
          existing.weightGrams = dto.weightGrams;
        }
        if (dto.dimensionsCm !== undefined) {
          existing.dimensionsCm = dto.dimensionsCm;
        }
        if (dto.imageUrl !== undefined) existing.imageUrl = dto.imageUrl;
        if (dto.isActive !== undefined) existing.isActive = dto.isActive;

        if (dto.isDefault === true) {
          await this.VariantModel.updateMany(
            {
              productId: existing.productId,
              deletedAt: null,
              _id: { $ne: existing._id },
              isDefault: true,
            },
            { $set: { isDefault: false } },
            { session }
          ).exec();
          existing.isDefault = true;
        } else if (dto.isDefault === false && existing.isDefault) {
          const sibling = await this.VariantModel.findOne({
            productId: existing.productId,
            deletedAt: null,
            _id: { $ne: existing._id },
          })
            .sort({ isActive: -1, createdAt: 1 })
            .session(session)
            .exec();
          if (sibling) {
            existing.isDefault = false;
            sibling.isDefault = true;
            await sibling.save({ session });
          }
        }

        try {
          await existing.save({ session });
        } catch (error) {
          if (isDuplicateKeyError(error)) {
            throw new ConflictError(`SKU "${existing.sku}" already exists`);
          }
          throw error;
        }

        if (skuChanged) {
          await this.inventoryService.syncSkuForVariant(
            existing._id,
            existing.sku,
            session
          );
        }

        if (activeChanged) {
          await this.inventoryService.syncVariantState(
            existing._id,
            { isActive: existing.isActive },
            session
          );
        }

        await this.syncPriceRange(existing.productId, session);

        const inv = await this.inventoryService.getByVariantId(
          existing._id,
          session
        );
        return {
          variant: existing.toObject() as ProductVariantRecord,
          inventory: inv,
        };
      },
      { connection: this.connection }
    );

    const dtoOut = toAdminVariantDto(variant, inventory);
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'variants.updated',
      resourceType: 'product_variant',
      resourceId: dtoOut.id,
      after: { updatedFields: Object.keys(dto) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return dtoOut;
  }

  async deleteVariant(
    auth: AuthContext,
    variantId: string,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const variantObjectId = new Types.ObjectId(variantId);

    const deletedSku = await withTransaction<string>(
      async (session) => {
        const existing = await this.VariantModel.findOne({
          _id: variantObjectId,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!existing) {
          throw new NotFoundError('Product variant not found');
        }

        const inventory = await this.inventoryService.getByVariantId(
          existing._id,
          session
        );
        if (inventory && inventory.reserved > 0) {
          throw new ConflictError(
            'Cannot delete variant while active checkout reservations exist'
          );
        }

        const wasDefault = existing.isDefault;
        const deletedAt = new Date();
        existing.deletedAt = deletedAt;
        existing.isActive = false;
        existing.isDefault = false;
        await existing.save({ session });

        await this.inventoryService.syncVariantState(
          existing._id,
          { isActive: false, deletedAt },
          session
        );

        if (wasDefault) {
          const replacement = await this.VariantModel.findOne({
            productId: existing.productId,
            deletedAt: null,
          })
            .sort({ isActive: -1, createdAt: 1 })
            .session(session)
            .exec();
          if (replacement) {
            replacement.isDefault = true;
            await replacement.save({ session });
          }
        }

        await this.syncPriceRange(existing.productId, session);
        return existing.sku;
      },
      { connection: this.connection }
    );

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'variants.deleted',
      resourceType: 'product_variant',
      resourceId: variantId,
      before: { sku: deletedSku },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return { message: 'Product variant deleted successfully' };
  }

  async softDeleteVariantsForProduct(
    productId: Types.ObjectId,
    deletedAt: Date,
    session: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();

    await this.inventoryService.softDeleteByProductId(
      productId,
      deletedAt,
      session
    );

    await this.VariantModel.updateMany(
      { productId, deletedAt: null },
      { $set: { deletedAt, isActive: false, isDefault: false } },
      { session }
    ).exec();
  }
}
