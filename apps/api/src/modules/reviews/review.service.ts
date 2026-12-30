import mongoose, { Types, type Connection } from 'mongoose';
import {
  API_ERROR_CODES,
  PERMISSIONS,
  type CreateReviewRequestDto,
  type PaginationMeta,
  type ReviewDto,
  type ReviewTargetType,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../errors/index.js';
import type { CoursesService } from '../courses/course.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { OrdersService } from '../orders/order.service.js';
import type { ProductsService } from '../products/product.service.js';
import type { UsersService } from '../users/users.service.js';
import { toReviewDto } from './review.dto.js';
import { getReviewModel, type ReviewRecord } from './review.model.js';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

export interface ReviewsServiceDeps {
  coursesService: CoursesService;
  enrollmentsService: EnrollmentsService;
  productsService: ProductsService;
  ordersService: OrdersService;
  usersService: UsersService;
  connection?: Connection;
}

export class ReviewsService {
  private readonly coursesService: CoursesService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly productsService: ProductsService;
  private readonly ordersService: OrdersService;
  private readonly usersService: UsersService;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: ReviewsServiceDeps) {
    this.coursesService = deps.coursesService;
    this.enrollmentsService = deps.enrollmentsService;
    this.productsService = deps.productsService;
    this.ordersService = deps.ordersService;
    this.usersService = deps.usersService;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get ReviewModel() {
    return getReviewModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.ReviewModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private async recomputeRatingStats(
    targetType: ReviewTargetType,
    targetId: Types.ObjectId
  ): Promise<void> {
    const agg = await this.ReviewModel.aggregate<{
      _id: null;
      avg: number;
      count: number;
    }>([
      { $match: { targetType, targetId, status: 'published' } },
      {
        $group: {
          _id: null,
          avg: { $avg: '$rating' },
          count: { $sum: 1 },
        },
      },
    ]).exec();

    const rawAvg = agg[0]?.avg ?? 0;
    const count = agg[0]?.count ?? 0;
    const averageRating = Math.round(rawAvg * 100) / 100;

    if (targetType === 'course') {
      await this.coursesService.updateCourseRatingStats(
        targetId,
        averageRating,
        count
      );
    } else {
      await this.productsService.updateProductRatingStats(
        targetId,
        averageRating,
        count
      );
    }
  }

  async listReviews(
    targetType: ReviewTargetType,
    targetId: string,
    page: number,
    limit: number
  ): Promise<{ items: ReviewDto[]; pagination: PaginationMeta }> {
    await this.ensureModelsReady();

    const filter = {
      targetType,
      targetId: new Types.ObjectId(targetId),
      status: 'published' as const,
    };
    const skip = (page - 1) * limit;

    const [records, total] = await Promise.all([
      this.ReviewModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean<ReviewRecord[]>()
        .exec(),
      this.ReviewModel.countDocuments(filter).exec(),
    ]);

    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: records.map(toReviewDto),
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    };
  }

  async createCourseReview(
    auth: AuthContext,
    courseId: string,
    dto: CreateReviewRequestDto
  ): Promise<ReviewDto> {
    await this.ensureModelsReady();

    const courseMeta =
      await this.coursesService.getCourseCertificateMeta(courseId);
    if (!courseMeta || courseMeta.status !== 'published') {
      throw new NotFoundError('Published course not found');
    }

    // Critical guardrail (docs/06-rbac-matrix.md §4 #2): instructors cannot review own courses
    if (courseMeta.instructorId === auth.userId) {
      throw new ForbiddenError(
        'Instructors cannot submit public reviews on their own courses',
        API_ERROR_CODES.SELF_REVIEW_FORBIDDEN
      );
    }

    const isAdmin = auth.permissions.includes(PERMISSIONS.COURSES_UPDATE_ANY);
    const enrolled = await this.enrollmentsService.hasActiveEnrollment(
      auth.userId,
      courseId
    );
    if (!isAdmin && !enrolled) {
      throw new ForbiddenError(
        'Active course enrollment is required to submit a course review',
        API_ERROR_CODES.NOT_ENROLLED
      );
    }

    const author = await this.usersService.getUserContactSummary(auth.userId);
    const targetObjectId = new Types.ObjectId(courseId);

    try {
      const created = await this.ReviewModel.create({
        targetType: 'course',
        targetId: targetObjectId,
        userId: new Types.ObjectId(auth.userId),
        authorName: author?.fullName || 'Learner',
        rating: dto.rating,
        title: dto.title,
        comment: dto.comment,
        isVerifiedPurchase: enrolled,
        status: 'published',
      });

      await this.recomputeRatingStats('course', targetObjectId);
      return toReviewDto(created.toObject());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('You have already reviewed this course');
      }
      throw error;
    }
  }

  async createProductReview(
    auth: AuthContext,
    productId: string,
    dto: CreateReviewRequestDto
  ): Promise<ReviewDto> {
    await this.ensureModelsReady();

    const productInfo =
      await this.productsService.getProductCheckoutInfo(productId);
    if (!productInfo || productInfo.status !== 'active') {
      throw new NotFoundError('Active product not found');
    }

    const isAdmin = auth.permissions.includes(PERMISSIONS.PRODUCTS_MANAGE_ANY);
    const hasPurchased = await this.ordersService.hasVerifiedProductPurchase(
      auth.userId,
      productId
    );
    if (!isAdmin && !hasPurchased) {
      throw new ForbiddenError(
        'A verified paid purchase is required to review this product',
        API_ERROR_CODES.NOT_VERIFIED_PURCHASE
      );
    }

    const author = await this.usersService.getUserContactSummary(auth.userId);
    const targetObjectId = new Types.ObjectId(productId);

    try {
      const created = await this.ReviewModel.create({
        targetType: 'product',
        targetId: targetObjectId,
        userId: new Types.ObjectId(auth.userId),
        authorName: author?.fullName || 'Customer',
        rating: dto.rating,
        title: dto.title,
        comment: dto.comment,
        isVerifiedPurchase: hasPurchased,
        status: 'published',
      });

      await this.recomputeRatingStats('product', targetObjectId);
      return toReviewDto(created.toObject());
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictError('You have already reviewed this product');
      }
      throw error;
    }
  }
}
