import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import type {
  AdminProductDto,
  AuthMessageResponseDto,
  CreateProductRequestDto,
  ListProductsQueryDto,
  PaginationMeta,
  PublicProductDto,
  UpdateProductRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import { ConflictError, NotFoundError } from '../../errors/index.js';
import { withTransaction } from '../../utils/transaction.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type {
  CategoriesService,
  CategoryReferenceChecker,
} from '../categories/category.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type {
  ProductPriceSyncHandler,
  VariantsService,
} from '../variants/variant.service.js';
import { toAdminProductDto, toPublicProductDto } from './product.dto.js';
import { getProductModel, type ProductRecord } from './product.model.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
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

function parseProductSort(
  sort: ListProductsQueryDto['sort']
): Record<string, 1 | -1> {
  switch (sort) {
    case 'price':
      return { minPrice: 1, createdAt: -1 };
    case '-price':
      return { maxPrice: -1, createdAt: -1 };
    case 'name':
      return { name: 1 };
    case '-name':
      return { name: -1 };
    case '-totalSold':
      return { 'stats.totalSold': -1, createdAt: -1 };
    case 'createdAt':
      return { createdAt: 1 };
    case '-createdAt':
    default:
      return { createdAt: -1 };
  }
}

export interface ProductsServiceDeps {
  categoriesService: CategoriesService;
  variantsService: VariantsService;
  inventoryService: InventoryService;
  auditService: AuditService;
  connection?: Connection;
}

export class ProductsService
  implements ProductPriceSyncHandler, CategoryReferenceChecker
{
  private readonly categoriesService: CategoriesService;
  private readonly variantsService: VariantsService;
  private readonly inventoryService: InventoryService;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: ProductsServiceDeps) {
    this.categoriesService = deps.categoriesService;
    this.variantsService = deps.variantsService;
    this.inventoryService = deps.inventoryService;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;

    this.variantsService.setProductSyncHandler(this);
    this.categoriesService.registerReferenceChecker(this);
  }

  private get ProductModel() {
    return getProductModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.ProductModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async hasActiveReferences(categoryId: Types.ObjectId): Promise<boolean> {
    await this.ensureModelsReady();
    const count = await this.ProductModel.countDocuments({
      categoryId,
      deletedAt: null,
    }).exec();
    return count > 0;
  }

  async updateProductRatingStats(
    productId: Types.ObjectId,
    averageRating: number,
    reviewCount: number
  ): Promise<void> {
    await this.ensureModelsReady();
    await this.ProductModel.updateOne(
      { _id: productId },
      {
        $set: {
          'stats.averageRating': averageRating,
          'stats.reviewCount': reviewCount,
        },
      }
    ).exec();
  }

  async getProductCheckoutInfo(productId: string): Promise<{
    id: string;
    slug: string;
    name: string;
    nameAr: string | null;
    categoryId: string;
    productType: 'physical' | 'kit' | 'bundle';
    status: string;
    bundleCourseIds: string[];
    imageUrl: string | null;
  } | null> {
    await this.ensureModelsReady();
    const rec = await this.ProductModel.findOne({
      _id: new Types.ObjectId(productId),
      deletedAt: null,
    })
      .select(
        '_id slug name nameAr categoryId productType status bundleCourseIds images'
      )
      .lean<ProductRecord | null>()
      .exec();
    if (!rec) return null;
    const primaryImg =
      rec.images?.find((img) => img.isPrimary)?.url ??
      rec.images?.[0]?.url ??
      null;
    return {
      id: rec._id.toString(),
      slug: rec.slug,
      name: rec.name,
      nameAr: rec.nameAr ?? null,
      categoryId: rec.categoryId.toString(),
      productType: rec.productType,
      status: rec.status,
      bundleCourseIds: (rec.bundleCourseIds ?? []).map((id) => id.toString()),
      imageUrl: primaryImg,
    };
  }

  async assertProductExists(
    productId: Types.ObjectId,
    session?: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    const query = this.ProductModel.exists({
      _id: productId,
      deletedAt: null,
    });
    if (session) {
      query.session(session);
    }
    const found = await query.exec();
    if (!found) {
      throw new NotFoundError('Product not found');
    }
  }

  async syncProductPriceRange(
    productId: Types.ObjectId,
    prices: readonly number[],
    session?: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
    const maxPrice = prices.length > 0 ? Math.max(...prices) : 0;
    await this.ProductModel.updateOne(
      { _id: productId },
      { $set: { minPrice, maxPrice } },
      session ? { session } : undefined
    ).exec();
  }

  private async buildListFilter(
    query: ListProductsQueryDto,
    isAdminView: boolean
  ): Promise<Record<string, unknown> | null> {
    const filter: Record<string, unknown> = { deletedAt: null };

    if (isAdminView) {
      if (query.status) {
        filter.status = query.status;
      }
    } else {
      filter.status = 'active';
    }

    if (query.productType) {
      filter.productType = query.productType;
    }

    if (query.brand) {
      filter.brand = {
        $regex: `^${escapeRegexLiteral(query.brand)}$`,
        $options: 'i',
      };
    }

    if (query.tag) {
      filter.tags = query.tag;
    }

    if (query.categoryId || query.categorySlug) {
      let targetCatId: Types.ObjectId | null = null;
      if (query.categoryId) {
        targetCatId = new Types.ObjectId(query.categoryId);
      } else if (query.categorySlug) {
        targetCatId = await this.categoriesService.resolveCategoryIdBySlug(
          query.categorySlug,
          'product'
        );
      }

      if (!targetCatId) {
        return null; // Requested category does not exist -> empty result
      }

      const subtreeIds = await this.categoriesService.getSubtreeCategoryIds(
        targetCatId,
        'product'
      );
      if (subtreeIds.length === 0) {
        return null;
      }
      filter.categoryId = { $in: subtreeIds };
    }

    if (query.minPrice !== undefined) {
      filter.maxPrice = { $gte: query.minPrice };
    }
    if (query.maxPrice !== undefined) {
      filter.minPrice = { $lte: query.maxPrice };
    }

    if (query.specKey && query.specValue) {
      filter.specs = {
        $elemMatch: {
          key: {
            $regex: `^${escapeRegexLiteral(query.specKey)}$`,
            $options: 'i',
          },
          value: {
            $regex: escapeRegexLiteral(query.specValue),
            $options: 'i',
          },
        },
      };
    } else if (query.specKey) {
      filter['specs.key'] = {
        $regex: `^${escapeRegexLiteral(query.specKey)}$`,
        $options: 'i',
      };
    }

    if (query.inStock !== undefined) {
      const inStockProductIds =
        await this.inventoryService.getInStockProductIds();
      if (query.inStock === true) {
        if (inStockProductIds.length === 0) {
          return null;
        }
        filter._id = { $in: inStockProductIds };
      } else if (inStockProductIds.length > 0) {
        filter._id = { $nin: inStockProductIds };
      }
    }

    if (query.q) {
      const escaped = escapeRegexLiteral(query.q);
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { nameAr: { $regex: escaped, $options: 'i' } },
        { brand: { $regex: escaped, $options: 'i' } },
        { mpn: { $regex: escaped, $options: 'i' } },
        { shortDescription: { $regex: escaped, $options: 'i' } },
        { tags: { $regex: escaped, $options: 'i' } },
      ];
    }

    return filter;
  }

  async listProducts(
    query: ListProductsQueryDto,
    options: { isAdmin?: boolean } = {}
  ): Promise<{ items: PublicProductDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();

    const isAdminView = options.isAdmin === true;
    const filter = await this.buildListFilter(query, isAdminView);
    if (filter === null) {
      return {
        items: [],
        pagination: buildPagination(query.page, query.limit, 0),
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      this.ProductModel.find(filter)
        .sort(parseProductSort(query.sort))
        .skip(skip)
        .limit(query.limit)
        .lean<ProductRecord[]>()
        .exec(),
      this.ProductModel.countDocuments(filter).exec(),
    ]);

    const variantsByProduct =
      await this.variantsService.listActiveVariantsForProducts(
        records.map((r) => r._id)
      );

    return {
      items: records.map((rec) =>
        toPublicProductDto(rec, variantsByProduct.get(rec._id.toString()) ?? [])
      ),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  async getPublicProductBySlug(slug: string): Promise<PublicProductDto> {
    await this.ensureModelsReady();

    const record = await this.ProductModel.findOne({
      slug: slug.trim().toLowerCase(),
      status: 'active',
      deletedAt: null,
    })
      .lean<ProductRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Product not found');
    }

    const variants = await this.variantsService.listPublicVariantsForProduct(
      record._id
    );
    return toPublicProductDto(record, variants);
  }

  async adminGetProductById(id: string): Promise<AdminProductDto> {
    await this.ensureModelsReady();

    const record = await this.ProductModel.findOne({
      _id: new Types.ObjectId(id),
      deletedAt: null,
    })
      .lean<ProductRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Product not found');
    }

    const variants = await this.variantsService.listAdminVariantsForProduct(
      record._id
    );
    return toAdminProductDto(record, variants);
  }

  async createProduct(
    auth: AuthContext,
    dto: CreateProductRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AdminProductDto> {
    await this.ensureModelsReady();

    await this.categoriesService.assertCategoryExists(
      dto.categoryId,
      'product'
    );

    try {
      const created = await this.ProductModel.create({
        name: dto.name,
        nameAr: dto.nameAr ?? null,
        slug: dto.slug,
        productType: dto.productType,
        brand: dto.brand,
        mpn: dto.mpn ?? null,
        categoryId: new Types.ObjectId(dto.categoryId),
        shortDescription: dto.shortDescription,
        shortDescriptionAr: dto.shortDescriptionAr ?? null,
        description: dto.description,
        descriptionAr: dto.descriptionAr ?? null,
        images: dto.images,
        datasheetUrl: dto.datasheetUrl ?? null,
        pinoutImageUrl: dto.pinoutImageUrl ?? null,
        specs: dto.specs,
        bundleCourseIds: dto.bundleCourseIds.map((id) => new Types.ObjectId(id)),
        relatedCourseIds: dto.relatedCourseIds.map(
          (id) => new Types.ObjectId(id)
        ),
        optionDefinitions: dto.optionDefinitions,
        minPrice: 0,
        maxPrice: 0,
        status: dto.status,
        tags: dto.tags,
        deletedAt: null,
      });

      const dtoOut = toAdminProductDto(created.toObject(), []);
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'products.created',
        resourceType: 'product',
        resourceId: dtoOut.id,
        after: { slug: dtoOut.slug, name: dtoOut.name, status: dtoOut.status },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });

      return dtoOut;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(`Product slug "${dto.slug}" already exists`);
      }
      throw error;
    }
  }

  async updateProduct(
    auth: AuthContext,
    id: string,
    dto: UpdateProductRequestDto,
    meta: RequestMetadata = {}
  ): Promise<AdminProductDto> {
    await this.ensureModelsReady();

    if (dto.categoryId !== undefined) {
      await this.categoriesService.assertCategoryExists(
        dto.categoryId,
        'product'
      );
    }

    const setFields: Record<string, unknown> = {};
    if (dto.name !== undefined) setFields.name = dto.name;
    if (dto.nameAr !== undefined) setFields.nameAr = dto.nameAr;
    if (dto.slug !== undefined) setFields.slug = dto.slug;
    if (dto.productType !== undefined) setFields.productType = dto.productType;
    if (dto.brand !== undefined) setFields.brand = dto.brand;
    if (dto.mpn !== undefined) setFields.mpn = dto.mpn;
    if (dto.categoryId !== undefined) {
      setFields.categoryId = new Types.ObjectId(dto.categoryId);
    }
    if (dto.shortDescription !== undefined) {
      setFields.shortDescription = dto.shortDescription;
    }
    if (dto.shortDescriptionAr !== undefined) {
      setFields.shortDescriptionAr = dto.shortDescriptionAr;
    }
    if (dto.description !== undefined) setFields.description = dto.description;
    if (dto.descriptionAr !== undefined) {
      setFields.descriptionAr = dto.descriptionAr;
    }
    if (dto.images !== undefined) setFields.images = dto.images;
    if (dto.datasheetUrl !== undefined) {
      setFields.datasheetUrl = dto.datasheetUrl;
    }
    if (dto.pinoutImageUrl !== undefined) {
      setFields.pinoutImageUrl = dto.pinoutImageUrl;
    }
    if (dto.specs !== undefined) setFields.specs = dto.specs;
    if (dto.bundleCourseIds !== undefined) {
      setFields.bundleCourseIds = dto.bundleCourseIds.map(
        (cid) => new Types.ObjectId(cid)
      );
    }
    if (dto.relatedCourseIds !== undefined) {
      setFields.relatedCourseIds = dto.relatedCourseIds.map(
        (cid) => new Types.ObjectId(cid)
      );
    }
    if (dto.optionDefinitions !== undefined) {
      setFields.optionDefinitions = dto.optionDefinitions;
    }
    if (dto.status !== undefined) setFields.status = dto.status;
    if (dto.tags !== undefined) setFields.tags = dto.tags;

    try {
      const updated = await this.ProductModel.findOneAndUpdate(
        { _id: new Types.ObjectId(id), deletedAt: null },
        { $set: setFields },
        { returnDocument: 'after', runValidators: true }
      )
        .lean<ProductRecord | null>()
        .exec();

      if (!updated) {
        throw new NotFoundError('Product not found');
      }

      const variants = await this.variantsService.listAdminVariantsForProduct(
        updated._id
      );
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'products.updated',
        resourceType: 'product',
        resourceId: id,
        after: { updatedFields: Object.keys(setFields) },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });

      return toAdminProductDto(updated, variants);
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          `Product slug "${dto.slug ?? ''}" already exists`
        );
      }
      throw error;
    }
  }

  async deleteProduct(
    auth: AuthContext,
    id: string,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const productObjectId = new Types.ObjectId(id);

    const previous = await withTransaction<ProductRecord>(
      async (session) => {
        const existing = await this.ProductModel.findOne({
          _id: productObjectId,
          deletedAt: null,
        })
          .session(session)
          .lean<ProductRecord | null>()
          .exec();

        if (!existing) {
          throw new NotFoundError('Product not found');
        }

        const deletedAt = new Date();
        await this.variantsService.softDeleteVariantsForProduct(
          productObjectId,
          deletedAt,
          session
        );

        await this.ProductModel.updateOne(
          { _id: productObjectId, deletedAt: null },
          {
            $set: {
              deletedAt,
              status: 'archived',
              minPrice: 0,
              maxPrice: 0,
            },
          },
          { session }
        ).exec();

        return existing;
      },
      { connection: this.connection }
    );

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'products.deleted',
      resourceType: 'product',
      resourceId: id,
      before: { slug: previous.slug, name: previous.name },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return { message: 'Product deleted successfully' };
  }
}
