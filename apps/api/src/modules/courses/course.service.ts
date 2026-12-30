import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import {
  PERMISSIONS,
  type AdminUpdateCourseStatusDto,
  type AuthMessageResponseDto,
  type CourseDto,
  type CreateCourseRequestDto,
  type ListCoursesQueryDto,
  type PaginationMeta,
  type UpdateCourseRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type { AuditService } from '../audit/audit.service.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type {
  CategoriesService,
  CategoryReferenceChecker,
} from '../categories/category.service.js';
import type {
  CourseEnrollmentLookup,
  EnrollmentsService,
} from '../enrollments/enrollment.service.js';
import type {
  LessonCourseAccessHelper,
  LessonsService,
} from '../lessons/lesson.service.js';
import type {
  SectionCourseOwnershipHelper,
  SectionsService,
} from '../sections/section.service.js';
import type {
  VideoCourseOwnershipChecker,
  VideoReferenceChecker,
  VideosService,
} from '../videos/video.service.js';
import { toCourseDto } from './course.dto.js';
import { getCourseModel, type CourseRecord } from './course.model.js';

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

function parseCourseSort(
  sort: ListCoursesQueryDto['sort']
): Record<string, 1 | -1> {
  switch (sort) {
    case 'price':
      return { price: 1, createdAt: -1 };
    case '-price':
      return { price: -1, createdAt: -1 };
    case '-enrollments':
      return { 'stats.enrollmentCount': -1, createdAt: -1 };
    case '-rating':
      return { 'stats.averageRating': -1, createdAt: -1 };
    case 'createdAt':
      return { createdAt: 1 };
    case '-createdAt':
    default:
      return { createdAt: -1 };
  }
}

export interface CoursesServiceDeps {
  categoriesService: CategoriesService;
  sectionsService: SectionsService;
  lessonsService: LessonsService;
  videosService: VideosService;
  enrollmentsService: EnrollmentsService;
  auditService: AuditService;
  connection?: Connection;
}

export class CoursesService
  implements
    CategoryReferenceChecker,
    CourseEnrollmentLookup,
    SectionCourseOwnershipHelper,
    LessonCourseAccessHelper,
    VideoCourseOwnershipChecker,
    VideoReferenceChecker
{
  private readonly categoriesService: CategoriesService;
  private readonly sectionsService: SectionsService;
  private readonly lessonsService: LessonsService;
  private readonly videosService: VideosService;
  private readonly auditService: AuditService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: CoursesServiceDeps) {
    this.categoriesService = deps.categoriesService;
    this.sectionsService = deps.sectionsService;
    this.lessonsService = deps.lessonsService;
    this.videosService = deps.videosService;
    this.auditService = deps.auditService;
    this.connection = deps.connection ?? mongoose.connection;

    this.categoriesService.registerReferenceChecker(this);
    deps.enrollmentsService.setCourseLookup(this);
    this.sectionsService.setCourseHelper(this);
    this.lessonsService.setCourseHelper(this);
    this.videosService.setCourseOwnershipChecker(this);
    this.videosService.registerReferenceChecker(this);
  }

  private get CourseModel() {
    return getCourseModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.CourseModel.init()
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
    const count = await this.CourseModel.countDocuments({
      categoryId,
      deletedAt: null,
    }).exec();
    return count > 0;
  }

  async hasVideoAssetReferences(assetId: Types.ObjectId): Promise<boolean> {
    await this.ensureModelsReady();
    const count = await this.CourseModel.countDocuments({
      promoVideoAssetId: assetId,
      deletedAt: null,
    }).exec();
    return count > 0;
  }

  async getCourseCertificateMeta(courseId: string): Promise<{
    id: string;
    title: string;
    instructorId: string;
    status: string;
    completionRules: {
      minVideoWatchPct: number;
      requireAllQuizzesPass: boolean;
      requireAllAssignmentsPass: boolean;
    };
  } | null> {
    await this.ensureModelsReady();
    const rec = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    })
      .select('_id title instructorId status completionRules')
      .lean<CourseRecord | null>()
      .exec();
    if (!rec) return null;
    return {
      id: rec._id.toString(),
      title: rec.title,
      instructorId: rec.instructorId.toString(),
      status: rec.status,
      completionRules: {
        minVideoWatchPct: rec.completionRules?.minVideoWatchPct ?? 85,
        requireAllQuizzesPass:
          rec.completionRules?.requireAllQuizzesPass ?? true,
        requireAllAssignmentsPass:
          rec.completionRules?.requireAllAssignmentsPass ?? true,
      },
    };
  }

  async listInstructorCourseIds(instructorId: string): Promise<string[]> {
    await this.ensureModelsReady();
    const records = await this.CourseModel.find({
      instructorId: new Types.ObjectId(instructorId),
      deletedAt: null,
    })
      .select('_id')
      .lean<Array<{ _id: Types.ObjectId }>>()
      .exec();
    return records.map((r) => r._id.toString());
  }

  async updateCourseRatingStats(
    courseId: Types.ObjectId,
    averageRating: number,
    reviewCount: number
  ): Promise<void> {
    await this.ensureModelsReady();
    await this.CourseModel.updateOne(
      { _id: courseId },
      {
        $set: {
          'stats.averageRating': averageRating,
          'stats.reviewCount': reviewCount,
        },
      }
    ).exec();
  }

  async getCourseCheckoutInfo(courseId: string): Promise<{
    id: string;
    slug: string;
    title: string;
    titleAr: string | null;
    categoryId: string;
    status: string;
    pricingType: 'free' | 'paid';
    price: number;
    salePrice: number | null;
    thumbnailUrl: string | null;
  } | null> {
    await this.ensureModelsReady();
    const rec = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    })
      .select(
        '_id slug title titleAr categoryId status pricingType price salePrice thumbnailUrl'
      )
      .lean<CourseRecord | null>()
      .exec();
    if (!rec) return null;
    return {
      id: rec._id.toString(),
      slug: rec.slug,
      title: rec.title,
      titleAr: rec.titleAr ?? null,
      categoryId: rec.categoryId.toString(),
      status: rec.status,
      pricingType: rec.pricingType,
      price: rec.price,
      salePrice: rec.salePrice ?? null,
      thumbnailUrl: rec.thumbnailUrl ?? null,
    };
  }

  async getCourseEnrollmentInfo(courseId: string): Promise<{
    id: string;
    status: string;
    pricingType: 'free' | 'paid';
  } | null> {
    await this.ensureModelsReady();
    const rec = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    })
      .select('_id status pricingType')
      .lean<{
        _id: Types.ObjectId;
        status: string;
        pricingType: 'free' | 'paid';
      } | null>()
      .exec();

    return rec
      ? { id: rec._id.toString(), status: rec.status, pricingType: rec.pricingType }
      : null;
  }

  async incrementEnrollmentCount(
    courseId: Types.ObjectId,
    delta: number,
    session?: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    await this.CourseModel.updateOne(
      { _id: courseId },
      { $inc: { 'stats.enrollmentCount': delta } },
      session ? { session } : undefined
    ).exec();
  }

  async getCourseAccessContext(courseId: string): Promise<{
    id: string;
    instructorId: string;
    status: string;
    minVideoWatchPct: number;
  } | null> {
    await this.ensureModelsReady();
    const rec = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    })
      .select('_id instructorId status completionRules.minVideoWatchPct')
      .lean<CourseRecord | null>()
      .exec();

    if (!rec) return null;
    return {
      id: rec._id.toString(),
      instructorId: rec.instructorId.toString(),
      status: rec.status,
      minVideoWatchPct: rec.completionRules?.minVideoWatchPct ?? 85,
    };
  }

  async assertCanManageCourse(
    auth: AuthContext,
    courseId: string
  ): Promise<void> {
    await this.ensureModelsReady();
    const rec = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    })
      .select('instructorId')
      .lean<{ instructorId: Types.ObjectId } | null>()
      .exec();

    if (!rec) {
      throw new NotFoundError('Course not found');
    }

    const canUpdateAny = auth.permissions.includes(
      PERMISSIONS.COURSES_UPDATE_ANY
    );
    if (!canUpdateAny && rec.instructorId.toString() !== auth.userId) {
      throw new ForbiddenError('You do not own this course');
    }
  }

  async getSectionCourseId(sectionId: string): Promise<string | null> {
    return this.sectionsService.getSectionCourseId(sectionId);
  }

  async isSectionPublished(sectionId: string): Promise<boolean> {
    return this.sectionsService.isSectionPublished(sectionId);
  }

  async listPublishedSectionIds(
    courseId: Types.ObjectId
  ): Promise<Types.ObjectId[]> {
    return this.sectionsService.listPublishedSectionIds(courseId);
  }

  async syncCourseLessonStats(courseId: Types.ObjectId): Promise<void> {
    await this.ensureModelsReady();
    const { totalLessons, totalDurationSec } =
      await this.lessonsService.computeCourseLessonStats(courseId);
    await this.CourseModel.updateOne(
      { _id: courseId },
      {
        $set: {
          'stats.totalLessons': totalLessons,
          'stats.totalDurationSec': totalDurationSec,
        },
      }
    ).exec();
  }

  async listCourses(
    query: ListCoursesQueryDto,
    options: { isAdmin?: boolean } = {}
  ): Promise<{ items: CourseDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();

    const filter: Record<string, unknown> = { deletedAt: null };
    if (options.isAdmin) {
      if (query.status) filter.status = query.status;
    } else {
      filter.status = 'published';
    }

    if (query.domain) filter.domain = query.domain;
    if (query.level) filter.level = query.level;
    if (query.language) filter.language = query.language;
    if (query.pricingType) filter.pricingType = query.pricingType;
    if (query.tag) filter.tags = query.tag;
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      const priceFilter: Record<string, number> = {};
      if (query.minPrice !== undefined) priceFilter.$gte = query.minPrice;
      if (query.maxPrice !== undefined) priceFilter.$lte = query.maxPrice;
      filter.price = priceFilter;
    }

    if (query.categoryId || query.categorySlug) {
      let targetCatId: Types.ObjectId | null = null;
      if (query.categoryId) {
        targetCatId = new Types.ObjectId(query.categoryId);
      } else if (query.categorySlug) {
        targetCatId = await this.categoriesService.resolveCategoryIdBySlug(
          query.categorySlug,
          'course'
        );
      }
      if (!targetCatId) {
        return {
          items: [],
          pagination: buildPagination(query.page, query.limit, 0),
        };
      }
      const subtreeIds = await this.categoriesService.getSubtreeCategoryIds(
        targetCatId,
        'course'
      );
      if (subtreeIds.length === 0) {
        return {
          items: [],
          pagination: buildPagination(query.page, query.limit, 0),
        };
      }
      filter.categoryId = { $in: subtreeIds };
    }

    if (query.q) {
      const escaped = escapeRegexLiteral(query.q);
      filter.$or = [
        { title: { $regex: escaped, $options: 'i' } },
        { titleAr: { $regex: escaped, $options: 'i' } },
        { subtitle: { $regex: escaped, $options: 'i' } },
        { tags: { $regex: escaped, $options: 'i' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [records, total] = await Promise.all([
      this.CourseModel.find(filter)
        .sort(parseCourseSort(query.sort))
        .skip(skip)
        .limit(query.limit)
        .lean<CourseRecord[]>()
        .exec(),
      this.CourseModel.countDocuments(filter).exec(),
    ]);

    return {
      items: records.map((r) => toCourseDto(r)),
      pagination: buildPagination(query.page, query.limit, total),
    };
  }

  async listInstructorCourses(auth: AuthContext): Promise<CourseDto[]> {
    await this.ensureModelsReady();
    const isAdmin = auth.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY);
    const filter: Record<string, unknown> = { deletedAt: null };
    if (!isAdmin) {
      filter.instructorId = new Types.ObjectId(auth.userId);
    }

    const records = await this.CourseModel.find(filter)
      .sort({ updatedAt: -1 })
      .lean<CourseRecord[]>()
      .exec();

    return records.map((r) => toCourseDto(r));
  }

  async getCourseBySlug(
    slug: string,
    auth?: AuthContext
  ): Promise<CourseDto> {
    await this.ensureModelsReady();

    const record = await this.CourseModel.findOne({
      slug: slug.trim().toLowerCase(),
      deletedAt: null,
    })
      .lean<CourseRecord | null>()
      .exec();

    if (!record) {
      throw new NotFoundError('Course not found');
    }

    const isAdmin =
      auth?.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY) === true;
    const isOwner =
      auth !== undefined && record.instructorId.toString() === auth.userId;

    if (record.status !== 'published' && !isAdmin && !isOwner) {
      throw new NotFoundError('Course not found');
    }

    const sections = await this.sectionsService.listSectionsWithLessons(
      record._id,
      { includeUnpublished: isAdmin || isOwner }
    );
    return toCourseDto(record, sections);
  }

  async createCourse(
    auth: AuthContext,
    dto: CreateCourseRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CourseDto> {
    await this.ensureModelsReady();

    await this.categoriesService.assertCategoryExists(dto.categoryId, 'course');

    if (dto.promoVideoAssetId) {
      await this.videosService.assertAssetBelongsToOwnerOrAdmin(
        auth,
        dto.promoVideoAssetId
      );
    }

    try {
      const created = await this.CourseModel.create({
        title: dto.title,
        titleAr: dto.titleAr ?? null,
        slug: dto.slug,
        subtitle: dto.subtitle,
        subtitleAr: dto.subtitleAr ?? null,
        description: dto.description,
        descriptionAr: dto.descriptionAr ?? null,
        instructorId: new Types.ObjectId(auth.userId),
        categoryId: new Types.ObjectId(dto.categoryId),
        domain: dto.domain,
        level: dto.level,
        language: dto.language,
        thumbnailUrl: dto.thumbnailUrl ?? null,
        promoVideoAssetId: dto.promoVideoAssetId
          ? new Types.ObjectId(dto.promoVideoAssetId)
          : null,
        pricingType: dto.pricingType,
        price: dto.price,
        salePrice: dto.salePrice ?? null,
        status: 'draft',
        prerequisites: dto.prerequisites,
        learningOutcomes: dto.learningOutcomes,
        hardwareRequirements: dto.hardwareRequirements.map((h) => ({
          productId: new Types.ObjectId(h.productId),
          variantId: h.variantId ? new Types.ObjectId(h.variantId) : null,
          quantity: h.quantity,
          isRequired: h.isRequired,
          note: h.note ?? null,
        })),
        completionRules: dto.completionRules ?? {
          minVideoWatchPct: 85,
          requireAllQuizzesPass: true,
          requireAllAssignmentsPass: true,
        },
        tags: dto.tags,
        publishedAt: null,
        deletedAt: null,
      });

      const dtoOut = toCourseDto(created.toObject(), []);
      await this.auditService.record({
        actorId: auth.userId,
        actorRoles: auth.roles,
        action: 'courses.created',
        resourceType: 'course',
        resourceId: dtoOut.id,
        after: { slug: dtoOut.slug, title: dtoOut.title },
        ipAddress: meta.ipAddress ?? null,
        requestId: meta.requestId ?? null,
      });

      return dtoOut;
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(`Course slug "${dto.slug}" already exists`);
      }
      throw error;
    }
  }

  async updateCourse(
    auth: AuthContext,
    courseId: string,
    dto: UpdateCourseRequestDto,
    meta: RequestMetadata = {}
  ): Promise<CourseDto> {
    await this.ensureModelsReady();
    await this.assertCanManageCourse(auth, courseId);

    if (dto.categoryId !== undefined) {
      await this.categoriesService.assertCategoryExists(
        dto.categoryId,
        'course'
      );
    }

    if (dto.promoVideoAssetId) {
      await this.videosService.assertAssetBelongsToOwnerOrAdmin(
        auth,
        dto.promoVideoAssetId
      );
    }

    const existing = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    }).exec();
    if (!existing) {
      throw new NotFoundError('Course not found');
    }

    const nextPricingType = dto.pricingType ?? existing.pricingType;
    const nextPrice = dto.price ?? existing.price;
    const nextSalePrice =
      dto.salePrice !== undefined ? dto.salePrice : existing.salePrice;

    if (nextPricingType === 'free' && nextPrice !== 0) {
      throw new UnprocessableEntityError('Free courses must have price 0');
    }
    if (nextPricingType === 'paid' && nextPrice <= 0) {
      throw new UnprocessableEntityError('Paid courses must have price > 0');
    }
    if (
      nextSalePrice !== null &&
      (nextPricingType !== 'paid' ||
        nextSalePrice <= 0 ||
        nextSalePrice >= nextPrice)
    ) {
      throw new UnprocessableEntityError(
        'Sale price must be greater than 0 and less than base price on paid courses'
      );
    }

    if (dto.title !== undefined) existing.title = dto.title;
    if (dto.titleAr !== undefined) existing.titleAr = dto.titleAr;
    if (dto.slug !== undefined) existing.slug = dto.slug;
    if (dto.subtitle !== undefined) existing.subtitle = dto.subtitle;
    if (dto.subtitleAr !== undefined) existing.subtitleAr = dto.subtitleAr;
    if (dto.description !== undefined) existing.description = dto.description;
    if (dto.descriptionAr !== undefined) {
      existing.descriptionAr = dto.descriptionAr;
    }
    if (dto.categoryId !== undefined) {
      existing.categoryId = new Types.ObjectId(dto.categoryId);
    }
    if (dto.domain !== undefined) existing.domain = dto.domain;
    if (dto.level !== undefined) existing.level = dto.level;
    if (dto.language !== undefined) existing.language = dto.language;
    if (dto.thumbnailUrl !== undefined) {
      existing.thumbnailUrl = dto.thumbnailUrl;
    }
    if (dto.promoVideoAssetId !== undefined) {
      existing.promoVideoAssetId = dto.promoVideoAssetId
        ? new Types.ObjectId(dto.promoVideoAssetId)
        : null;
    }
    existing.pricingType = nextPricingType;
    existing.price = nextPrice;
    existing.salePrice = nextSalePrice;
    if (dto.prerequisites !== undefined) {
      existing.prerequisites = dto.prerequisites;
    }
    if (dto.learningOutcomes !== undefined) {
      existing.learningOutcomes = dto.learningOutcomes;
    }
    if (dto.hardwareRequirements !== undefined) {
      existing.hardwareRequirements = dto.hardwareRequirements.map((h) => ({
        productId: new Types.ObjectId(h.productId),
        variantId: h.variantId ? new Types.ObjectId(h.variantId) : null,
        quantity: h.quantity,
        isRequired: h.isRequired,
        note: h.note ?? null,
      }));
    }
    if (dto.completionRules !== undefined) {
      existing.completionRules = {
        minVideoWatchPct:
          dto.completionRules.minVideoWatchPct ??
          existing.completionRules.minVideoWatchPct,
        requireAllQuizzesPass:
          dto.completionRules.requireAllQuizzesPass ??
          existing.completionRules.requireAllQuizzesPass,
        requireAllAssignmentsPass:
          dto.completionRules.requireAllAssignmentsPass ??
          existing.completionRules.requireAllAssignmentsPass,
      };
    }
    if (dto.tags !== undefined) existing.tags = dto.tags;

    try {
      await existing.save();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError(`Course slug "${existing.slug}" already exists`);
      }
      throw error;
    }

    const sections = await this.sectionsService.listSectionsWithLessons(
      existing._id,
      { includeUnpublished: true }
    );
    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'courses.updated',
      resourceType: 'course',
      resourceId: courseId,
      after: { updatedFields: Object.keys(dto) },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toCourseDto(existing.toObject(), sections);
  }

  async submitForReview(
    auth: AuthContext,
    courseId: string,
    meta: RequestMetadata = {}
  ): Promise<CourseDto> {
    await this.ensureModelsReady();
    await this.assertCanManageCourse(auth, courseId);

    const existing = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    }).exec();
    if (!existing) {
      throw new NotFoundError('Course not found');
    }

    if (existing.status !== 'draft') {
      throw new UnprocessableEntityError(
        'Only draft courses can be submitted for review'
      );
    }

    existing.status = 'pending_review';
    await existing.save();

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'courses.submitted_for_review',
      resourceType: 'course',
      resourceId: courseId,
      after: { status: 'pending_review' },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toCourseDto(existing.toObject());
  }

  async adminUpdateStatus(
    auth: AuthContext,
    courseId: string,
    dto: AdminUpdateCourseStatusDto,
    meta: RequestMetadata = {}
  ): Promise<CourseDto> {
    await this.ensureModelsReady();

    const existing = await this.CourseModel.findOne({
      _id: new Types.ObjectId(courseId),
      deletedAt: null,
    }).exec();
    if (!existing) {
      throw new NotFoundError('Course not found');
    }

    const prevStatus = existing.status;
    existing.status = dto.status;
    if (dto.status === 'published' && !existing.publishedAt) {
      existing.publishedAt = new Date();
    }
    await existing.save();

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'courses.status_updated',
      resourceType: 'course',
      resourceId: courseId,
      before: { status: prevStatus },
      after: { status: dto.status, note: dto.note ?? null },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return toCourseDto(existing.toObject());
  }

  async deleteCourse(
    auth: AuthContext,
    courseId: string,
    meta: RequestMetadata = {}
  ): Promise<AuthMessageResponseDto> {
    await this.ensureModelsReady();
    await this.assertCanManageCourse(auth, courseId);

    const updated = await this.CourseModel.findOneAndUpdate(
      { _id: new Types.ObjectId(courseId), deletedAt: null },
      { $set: { deletedAt: new Date(), status: 'archived' } },
      { returnDocument: 'before' }
    )
      .lean<CourseRecord | null>()
      .exec();

    if (!updated) {
      throw new NotFoundError('Course not found');
    }

    await this.auditService.record({
      actorId: auth.userId,
      actorRoles: auth.roles,
      action: 'courses.deleted',
      resourceType: 'course',
      resourceId: courseId,
      before: { slug: updated.slug, title: updated.title },
      ipAddress: meta.ipAddress ?? null,
      requestId: meta.requestId ?? null,
    });

    return { message: 'Course deleted successfully' };
  }

  async getLmsCourseStats(): Promise<{
    totalPublishedCourses: number;
    pendingReviewCourses: number;
    topCourses: Array<{
      courseId: string;
      title: string;
      titleAr: string | null;
      enrollmentsCount: number;
      averageRating: number;
      reviewCount: number;
    }>;
  }> {
    await this.ensureModelsReady();
    const [totalPublishedCourses, pendingReviewCourses, top] = await Promise.all([
      this.CourseModel.countDocuments({ status: 'published', deletedAt: null }).exec(),
      this.CourseModel.countDocuments({
        status: 'pending_review',
        deletedAt: null,
      }).exec(),
      this.CourseModel.find({ status: 'published', deletedAt: null })
        .sort({ 'stats.enrollmentCount': -1, 'stats.averageRating': -1 })
        .limit(10)
        .select('_id title titleAr stats')
        .lean<CourseRecord[]>()
        .exec(),
    ]);

    return {
      totalPublishedCourses,
      pendingReviewCourses,
      topCourses: top.map((c) => ({
        courseId: c._id.toString(),
        title: c.title,
        titleAr: c.titleAr ?? null,
        enrollmentsCount: c.stats?.enrollmentCount ?? 0,
        averageRating: c.stats?.averageRating ?? 0,
        reviewCount: c.stats?.reviewCount ?? 0,
      })),
    };
  }

  async listInstructorCoursesAnalytics(instructorId: string): Promise<
    Array<{
      courseId: string;
      slug: string;
      title: string;
      titleAr: string | null;
      status: string;
      enrollmentsCount: number;
      averageRating: number;
      reviewCount: number;
    }>
  > {
    await this.ensureModelsReady();
    const records = await this.CourseModel.find({
      instructorId: new Types.ObjectId(instructorId),
      deletedAt: null,
    })
      .sort({ 'stats.enrollmentCount': -1, createdAt: -1 })
      .select('_id slug title titleAr status stats')
      .lean<CourseRecord[]>()
      .exec();

    return records.map((c) => ({
      courseId: c._id.toString(),
      slug: c.slug,
      title: c.title,
      titleAr: c.titleAr ?? null,
      status: c.status,
      enrollmentsCount: c.stats?.enrollmentCount ?? 0,
      averageRating: c.stats?.averageRating ?? 0,
      reviewCount: c.stats?.reviewCount ?? 0,
    }));
  }

  /**
   * Academic/course metrics per instructor (payouts strictly out of scope in V1).
   */
  async listInstructorReportRows(limit: number): Promise<
    Array<{
      instructorId: string;
      coursesCount: number;
      publishedCoursesCount: number;
      totalEnrollments: number;
      averageRating: number;
      totalReviews: number;
    }>
  > {
    await this.ensureModelsReady();
    const agg = await this.CourseModel.aggregate<{
      _id: Types.ObjectId;
      coursesCount: number;
      publishedCoursesCount: number;
      totalEnrollments: number;
      weightedRatingSum: number;
      totalReviews: number;
    }>([
      { $match: { deletedAt: null } },
      {
        $group: {
          _id: '$instructorId',
          coursesCount: { $sum: 1 },
          publishedCoursesCount: {
            $sum: { $cond: [{ $eq: ['$status', 'published'] }, 1, 0] },
          },
          totalEnrollments: { $sum: '$stats.enrollmentCount' },
          weightedRatingSum: {
            $sum: {
              $multiply: [
                { $ifNull: ['$stats.averageRating', 0] },
                { $ifNull: ['$stats.reviewCount', 0] },
              ],
            },
          },
          totalReviews: { $sum: { $ifNull: ['$stats.reviewCount', 0] } },
        },
      },
      { $sort: { totalEnrollments: -1 } },
      { $limit: limit },
    ]).exec();

    return agg.map((r) => {
      const totalReviews = r.totalReviews ?? 0;
      const averageRating =
        totalReviews > 0
          ? Math.round(((r.weightedRatingSum ?? 0) / totalReviews) * 100) / 100
          : 0;
      return {
        instructorId: r._id.toString(),
        coursesCount: r.coursesCount,
        publishedCoursesCount: r.publishedCoursesCount,
        totalEnrollments: r.totalEnrollments ?? 0,
        averageRating,
        totalReviews,
      };
    });
  }
}
