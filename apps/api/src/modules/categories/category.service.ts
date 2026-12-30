import mongoose, { Types, type Connection } from 'mongoose';
import type {
  AuthMessageResponseDto,
  CategoryDetailDto,
  CategoryDto,
  CategoryTreeNodeDto,
  CategoryType,
  CreateCategoryRequestDto,
  ListCategoriesQueryDto,
  UpdateCategoryRequestDto,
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
import {
  buildCategoryTree,
  toCategoryDetailDto,
  toCategoryDto,
} from './category.dto.js';
import { getCategoryModel, type CategoryRecord } from './category.model.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface CategoryReferenceChecker {
  hasActiveReferences(categoryId: Types.ObjectId): Promise<boolean>;
}

export interface CategoriesServiceDeps {
  auditService: AuditService;
  connection?: Connection;
  referenceCheckers?: readonly CategoryReferenceChecker[];
}

export class CategoriesService {
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private readonly referenceCheckers: CategoryReferenceChecker[];
  private initPromise: Promise<void> | null = null;

  constructor(deps: CategoriesServiceDeps) {
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;
    this.referenceCheckers = [...(deps.referenceCheckers ?? [])];
  }

  registerReferenceChecker(checker: CategoryReferenceChecker): void {
    this.referenceCheckers.push(checker);
  }

  private get CategoryModel() {
    return getCategoryModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.CategoryModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  async listCategories(
    query: ListCategoriesQueryDto,
    options: { allowInactive?: boolean } = {}
  ): Promise<CategoryDto[] | CategoryTreeNodeDto[]> {
    await this.ensureModelsReady();

    const filter: Record<string, unknown> = { deletedAt: null };
    if (query.type) {
      filter.type = query.type;
    }
    if (!options.allowInactive || !query.includeInactive) {
      filter.isActive = true;
    }

    const records = await this.CategoryModel.find(filter)
      .sort({ sortOrder: 1, name: 1 })
      .lean<CategoryRecord[]>()
      .exec();

    const flat = records.map(toCategoryDto);
    return query.tree ? buildCategoryTree(flat) : flat;
  }

  async getCategoryBySlug(
    slug: string,
    type?: CategoryType
  ): Promise<CategoryDetailDto> {
    await this.ensureModelsReady();

    const filter: Record<string, unknown> = {
      slug: slug.trim().toLowerCase(),
      deletedAt: null,
      isActive: true,
    };
    if (type) {
      filter.type = type;
    }

    const record = await this.CategoryModel.findOne(filter)
      .lean<CategoryRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Category not found');
    }

    const ancestors =
      record.ancestors.length > 0
        ? await this.CategoryModel.find({
            _id: { $in: record.ancestors },
            deletedAt: null,
          })
            .lean<CategoryRecord[]>()
            .exec()
        : [];

    return toCategoryDetailDto(record, ancestors);
  }

  async getSubtreeCategoryIds(
    categoryId: Types.ObjectId,
    type?: CategoryType
  ): Promise<Types.ObjectId[]> {
    await this.ensureModelsReady();

    const filter: Record<string, unknown> = {
      deletedAt: null,
      $or: [{ _id: categoryId }, { ancestors: categoryId }],
    };
    if (type) {
      filter.type = type;
    }

    const docs = await this.CategoryModel.find(filter)
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();

    return docs.map((d) => d._id);
  }

  async resolveCategoryIdBySlug(
    slug: string,
    type: CategoryType
  ): Promise<Types.ObjectId | null> {
    await this.ensureModelsReady();

    const doc = await this.CategoryModel.findOne({
      slug: slug.trim().toLowerCase(),
      type,
      deletedAt: null,
    })
      .select('_id')
      .lean<{ _id: Types.ObjectId } | null>()
      .exec();

    return doc?._id ?? null;
  }

  async assertCategoryExists(
    categoryId: string,
    expectedType: CategoryType
  ): Promise<CategoryRecord> {
    await this.ensureModelsReady();

    const record = await this.CategoryModel.findOne({
      _id: new Types.ObjectId(categoryId),
      type: expectedType,
      deletedAt: null,
    })
      .lean<CategoryRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError(`Referenced ${expectedType} category not found`);
    }

    return record;
  }

  async createCategory(
    auth: AuthContext,
    dto: CreateCategoryRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CategoryDto> {
    await this.ensureModelsReady();

    let parentObjectId: Types.ObjectId | null = null;
    let ancestors: Types.ObjectId[] = [];

    if (dto.parentId) {
      const parent = await this.CategoryModel.findOne({
        _id: new Types.ObjectId(dto.parentId),
        deletedAt: null,
      })
        .lean<CategoryRecord | null>()
        .exec();

      if (!parent) {
        throw new NotFoundError('Parent category not found');
      }
      if (parent.type !== dto.type) {
        throw new UnprocessableEntityError(
          'Parent category must have the same type'
        );
      }

      parentObjectId = parent._id;
      ancestors = [...parent.ancestors, parent._id];
    }

    try {
      const created = await this.CategoryModel.create({
        type: dto.type,
        name: dto.name,
        nameAr: dto.nameAr ?? null,
        slug: dto.slug,
        description: dto.description ?? null,
        descriptionAr: dto.descriptionAr ?? null,
        iconUrl: dto.iconUrl ?? null,
        parentId: parentObjectId,
        ancestors,
        sortOrder: dto.sortOrder,
        isActive: dto.isActive,
        deletedAt: null,
      });

      const result = toCategoryDto(created.toObject());
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'categories.created',
        resourceType: 'category',
        resourceId: result.id,
        after: { type: result.type, slug: result.slug, name: result.name },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });

      return result;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(
          `Category slug "${dto.slug}" already exists for type "${dto.type}"`
        );
      }
      throw error;
    }
  }

  async updateCategory(
    auth: AuthContext,
    id: string,
    dto: UpdateCategoryRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CategoryDto> {
    await this.ensureModelsReady();

    const categoryObjectId = new Types.ObjectId(id);

    const updated = await withTransaction<CategoryRecord>(
      async (session) => {
        const existing = await this.CategoryModel.findOne({
          _id: categoryObjectId,
          deletedAt: null,
        })
          .session(session)
          .exec();

        if (!existing) {
          throw new NotFoundError('Category not found');
        }

        const parentChanged =
          dto.parentId !== undefined &&
          (dto.parentId ?? null) !==
            (existing.parentId ? existing.parentId.toString() : null);

        let newParentId: Types.ObjectId | null = existing.parentId;
        let newAncestors: Types.ObjectId[] = existing.ancestors;

        if (parentChanged) {
          if (dto.parentId === null) {
            newParentId = null;
            newAncestors = [];
          } else {
            const targetParentId = new Types.ObjectId(dto.parentId!);
            if (targetParentId.equals(existing._id)) {
              throw new UnprocessableEntityError(
                'A category cannot be its own parent'
              );
            }

            const parent = await this.CategoryModel.findOne({
              _id: targetParentId,
              deletedAt: null,
            })
              .session(session)
              .lean<CategoryRecord | null>()
              .exec();

            if (!parent) {
              throw new NotFoundError('Parent category not found');
            }
            if (parent.type !== existing.type) {
              throw new UnprocessableEntityError(
                'Parent category must have the same type'
              );
            }
            if (parent.ancestors.some((anc) => anc.equals(existing._id))) {
              throw new UnprocessableEntityError(
                'Cannot move a category under one of its own descendants'
              );
            }

            newParentId = parent._id;
            newAncestors = [...parent.ancestors, parent._id];
          }
        }

        if (dto.name !== undefined) existing.name = dto.name;
        if (dto.nameAr !== undefined) existing.nameAr = dto.nameAr;
        if (dto.slug !== undefined) existing.slug = dto.slug;
        if (dto.description !== undefined) {
          existing.description = dto.description;
        }
        if (dto.descriptionAr !== undefined) {
          existing.descriptionAr = dto.descriptionAr;
        }
        if (dto.iconUrl !== undefined) existing.iconUrl = dto.iconUrl;
        if (dto.sortOrder !== undefined) existing.sortOrder = dto.sortOrder;
        if (dto.isActive !== undefined) existing.isActive = dto.isActive;

        if (parentChanged) {
          const oldPrefixLen = existing.ancestors.length;
          existing.parentId = newParentId;
          existing.ancestors = newAncestors;

          // Update materialized ancestor paths for every descendant atomically.
          const descendants = await this.CategoryModel.find({
            ancestors: existing._id,
            deletedAt: null,
          })
            .session(session)
            .exec();

          for (const descendant of descendants) {
            const suffix = descendant.ancestors.slice(oldPrefixLen);
            descendant.ancestors = [...newAncestors, ...suffix];
            await descendant.save({ session });
          }
        }

        try {
          await existing.save({ session });
        } catch (error) {
          if (isDuplicateKeyError(error)) {
            throw new ConflictError(
              `Category slug "${existing.slug}" already exists for type "${existing.type}"`
            );
          }
          throw error;
        }

        return existing.toObject();
      },
      { connection: this.connection }
    );

    const dtoOut = toCategoryDto(updated);
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'categories.updated',
      resourceType: 'category',
      resourceId: dtoOut.id,
      after: { updatedFields: Object.keys(dto) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return dtoOut;
  }

  async deleteCategory(
    auth: AuthContext,
    id: string,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();

    const categoryObjectId = new Types.ObjectId(id);
    const existing = await this.CategoryModel.findOne({
      _id: categoryObjectId,
      deletedAt: null,
    })
      .lean<CategoryRecord | null>()
      .exec();

    if (!existing) {
      throw new NotFoundError('Category not found');
    }

    const childCount = await this.CategoryModel.countDocuments({
      parentId: categoryObjectId,
      deletedAt: null,
    }).exec();

    if (childCount > 0) {
      throw new ConflictError(
        'Cannot delete category while it still has child categories'
      );
    }

    for (const checker of this.referenceCheckers) {
      const inUse = await checker.hasActiveReferences(categoryObjectId);
      if (inUse) {
        throw new ConflictError(
          'Cannot delete category while active items reference it'
        );
      }
    }

    await this.CategoryModel.updateOne(
      { _id: categoryObjectId, deletedAt: null },
      { $set: { deletedAt: new Date(), isActive: false } }
    ).exec();

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'categories.deleted',
      resourceType: 'category',
      resourceId: id,
      before: { slug: existing.slug, name: existing.name, type: existing.type },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return { message: 'Category deleted successfully' };
  }
}
