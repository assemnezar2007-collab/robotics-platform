import crypto from 'node:crypto';
import mongoose, {
  Types,
  type ClientSession,
  type Connection,
} from 'mongoose';
import {
  API_ERROR_CODES,
  CURRENCY_EGP,
  type AddCartItemRequestDto,
  type HydratedCartDto,
  type HydratedCartItemDto,
  type UpdateCartItemRequestDto,
} from '@robotics-platform/shared';
import type { AuthContext } from '../../authorization/index.js';
import {
  ConflictError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/index.js';
import type {
  CouponLineItemInput,
  CouponsService,
} from '../coupons/coupon.service.js';
import type { CoursesService } from '../courses/course.service.js';
import type { EnrollmentsService } from '../enrollments/enrollment.service.js';
import type { InventoryService } from '../inventory/inventory.service.js';
import type { ProductsService } from '../products/product.service.js';
import type { VariantsService } from '../variants/variant.service.js';
import { getCartModel, type CartDocument } from './cart.model.js';

const GUEST_CART_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
export const DEFAULT_FLAT_SHIPPING_PIASTERS = 6_000; // EGP 60
export const DEFAULT_FREE_SHIPPING_THRESHOLD_PIASTERS = 200_000; // EGP 2,000

export interface CartActor {
  userId?: string;
  guestToken?: string;
}

export interface HydratedCheckoutItem extends HydratedCartItemDto {
  categoryId: string;
  costPriceSnapshot: number;
  bundleCourseIds: string[];
}

export interface HydratedCartInternal {
  cart: HydratedCartDto;
  checkoutItems: HydratedCheckoutItem[];
  couponId: string | null;
  couponDiscountType: 'percentage' | 'fixed_amount' | 'free_shipping' | null;
}

export interface CartServiceDeps {
  productsService: ProductsService;
  variantsService: VariantsService;
  inventoryService: InventoryService;
  coursesService: CoursesService;
  enrollmentsService: EnrollmentsService;
  couponsService: CouponsService;
  flatShippingPiasters?: number;
  freeShippingThresholdPiasters?: number;
  taxRateBps?: number; // basis points, e.g. 0 in V1 default (configurable)
  connection?: Connection;
}

export class CartService {
  private readonly productsService: ProductsService;
  private readonly variantsService: VariantsService;
  private readonly inventoryService: InventoryService;
  private readonly coursesService: CoursesService;
  private readonly enrollmentsService: EnrollmentsService;
  private readonly couponsService: CouponsService;
  private readonly flatShippingPiasters: number;
  private readonly freeShippingThresholdPiasters: number;
  private readonly taxRateBps: number;
  private readonly connection: Connection;
  private initPromise: Promise<void> | null = null;

  constructor(deps: CartServiceDeps) {
    this.productsService = deps.productsService;
    this.variantsService = deps.variantsService;
    this.inventoryService = deps.inventoryService;
    this.coursesService = deps.coursesService;
    this.enrollmentsService = deps.enrollmentsService;
    this.couponsService = deps.couponsService;
    this.flatShippingPiasters =
      deps.flatShippingPiasters ?? DEFAULT_FLAT_SHIPPING_PIASTERS;
    this.freeShippingThresholdPiasters =
      deps.freeShippingThresholdPiasters ??
      DEFAULT_FREE_SHIPPING_THRESHOLD_PIASTERS;
    this.taxRateBps = deps.taxRateBps ?? 0;
    this.connection = deps.connection ?? mongoose.connection;
  }

  private get CartModel() {
    return getCartModel(this.connection);
  }

  private async ensureModelsReady(): Promise<void> {
    if (this.initPromise === null) {
      this.initPromise = this.CartModel.init()
        .then(() => undefined)
        .catch((err) => {
          this.initPromise = null;
          throw err;
        });
    }
    await this.initPromise;
  }

  private async getOrCreateCartDoc(actor: CartActor): Promise<CartDocument> {
    await this.ensureModelsReady();

    if (actor.userId) {
      const userObjId = new Types.ObjectId(actor.userId);
      const doc = await this.CartModel.findOneAndUpdate(
        { userId: userObjId },
        {
          $setOnInsert: {
            userId: userObjId,
            guestToken: null,
            items: [],
            couponCode: null,
            expiresAt: null,
          },
        },
        { upsert: true, returnDocument: 'after' }
      ).exec();
      if (!doc) throw new Error('Failed to initialize user cart');
      return doc;
    }

    const token =
      actor.guestToken && actor.guestToken.trim().length >= 16
        ? actor.guestToken.trim()
        : `gst_${crypto.randomBytes(20).toString('hex')}`;

    const doc = await this.CartModel.findOneAndUpdate(
      { guestToken: token },
      {
        $set: { expiresAt: new Date(Date.now() + GUEST_CART_TTL_MS) },
        $setOnInsert: {
          userId: null,
          guestToken: token,
          items: [],
          couponCode: null,
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).exec();
    if (!doc) throw new Error('Failed to initialize guest cart');
    return doc;
  }

  async hydrateCartInternal(
    actor: CartActor,
    options: { couponOverride?: string | null } = {}
  ): Promise<HydratedCartInternal> {
    const doc = await this.getOrCreateCartDoc(actor);
    const checkoutItems: HydratedCheckoutItem[] = [];
    const couponLineInputs: CouponLineItemInput[] = [];

    for (const rawItem of doc.items) {
      if (rawItem.itemType === 'product_variant' && rawItem.variantId) {
        const variant = await this.variantsService.getVariantCheckoutInfo(
          rawItem.variantId.toString()
        );
        if (!variant || !variant.isActive) continue;

        const product = await this.productsService.getProductCheckoutInfo(
          variant.productId
        );
        if (!product || product.status !== 'active') continue;

        const inv = await this.inventoryService.getByVariantId(
          new Types.ObjectId(variant.id)
        );
        const available = inv
          ? Math.max(0, inv.onHand - inv.reserved)
          : 0;
        const stockWarning =
          inv && !inv.allowBackorder && available < rawItem.quantity
            ? available === 0
              ? 'Out of stock'
              : `Only ${available} units available`
            : null;

        const isBundleWithCourses =
          product.productType === 'bundle' &&
          product.bundleCourseIds.length > 0;
        const lineTotal = variant.price * rawItem.quantity;

        const hydrated: HydratedCheckoutItem = {
          id: rawItem._id.toString(),
          itemType: 'product_variant',
          productId: product.id,
          variantId: variant.id,
          courseId: null,
          slug: product.slug,
          title: `${product.name} — ${variant.title}`,
          titleAr: product.nameAr ? `${product.nameAr} — ${variant.title}` : null,
          sku: variant.sku,
          imageUrl: variant.imageUrl ?? product.imageUrl,
          quantity: rawItem.quantity,
          unitPrice: variant.price,
          lineTotal,
          isPhysical: true,
          isDigital: isBundleWithCourses,
          stockWarning,
          availableQuantity: inv?.allowBackorder ? null : available,
          categoryId: product.categoryId,
          costPriceSnapshot: variant.costPrice,
          bundleCourseIds: isBundleWithCourses ? product.bundleCourseIds : [],
        };
        checkoutItems.push(hydrated);
        couponLineInputs.push({
          itemType: 'product_variant',
          productId: product.id,
          courseId: null,
          categoryId: product.categoryId,
          lineTotal,
        });
      } else if (rawItem.itemType === 'course' && rawItem.courseId) {
        const course = await this.coursesService.getCourseCheckoutInfo(
          rawItem.courseId.toString()
        );
        if (!course || course.status !== 'published') continue;

        const unitPrice =
          course.pricingType === 'free'
            ? 0
            : (course.salePrice ?? course.price);

        const hydrated: HydratedCheckoutItem = {
          id: rawItem._id.toString(),
          itemType: 'course',
          productId: null,
          variantId: null,
          courseId: course.id,
          slug: course.slug,
          title: course.title,
          titleAr: course.titleAr,
          sku: null,
          imageUrl: course.thumbnailUrl,
          quantity: 1,
          unitPrice,
          lineTotal: unitPrice,
          isPhysical: false,
          isDigital: true,
          stockWarning: null,
          availableQuantity: null,
          categoryId: course.categoryId,
          costPriceSnapshot: 0,
          bundleCourseIds: [],
        };
        checkoutItems.push(hydrated);
        couponLineInputs.push({
          itemType: 'course',
          productId: null,
          courseId: course.id,
          categoryId: course.categoryId,
          lineTotal: unitPrice,
        });
      }
    }

    const hasPhysicalItems = checkoutItems.some((i) => i.isPhysical);
    const hasDigitalItems = checkoutItems.some((i) => i.isDigital);
    const subtotal = checkoutItems.reduce((sum, i) => sum + i.lineTotal, 0);

    let shippingTotal = 0;
    if (hasPhysicalItems) {
      const physicalSubtotal = checkoutItems
        .filter((i) => i.isPhysical)
        .reduce((sum, i) => sum + i.lineTotal, 0);
      shippingTotal =
        physicalSubtotal >= this.freeShippingThresholdPiasters
          ? 0
          : this.flatShippingPiasters;
    }

    const activeCouponCode =
      options.couponOverride !== undefined
        ? options.couponOverride
        : doc.couponCode;

    let discountTotal = 0;
    let couponWarning: string | null = null;
    let appliedCouponCode: string | null = null;
    let couponId: string | null = null;
    let couponDiscountType:
      | 'percentage'
      | 'fixed_amount'
      | 'free_shipping'
      | null = null;

    if (activeCouponCode && checkoutItems.length > 0) {
      try {
        const evaluated = await this.couponsService.evaluateCoupon({
          code: activeCouponCode,
          userId: actor.userId ?? null,
          items: couponLineInputs,
          subtotal,
          shippingTotal,
        });
        appliedCouponCode = evaluated.code;
        couponId = evaluated.couponId;
        couponDiscountType = evaluated.discountType;
        if (evaluated.freeShipping) {
          shippingTotal = 0;
          discountTotal = 0;
        } else {
          discountTotal = Math.min(evaluated.discountAmount, subtotal);
        }
      } catch (error) {
        couponWarning =
          error instanceof Error ? error.message : 'Coupon is not eligible';
      }
    }

    const taxableAmount = Math.max(0, subtotal - discountTotal);
    const taxTotal =
      this.taxRateBps > 0
        ? Math.round((taxableAmount * this.taxRateBps) / 10_000)
        : 0;
    const grandTotal = Math.max(
      0,
      subtotal - discountTotal + shippingTotal + taxTotal
    );

    const publicItems: HydratedCartItemDto[] = checkoutItems.map(
      ({
        categoryId: _c,
        costPriceSnapshot: _cost,
        bundleCourseIds: _b,
        ...dto
      }) => dto
    );

    return {
      cart: {
        id: doc._id.toString(),
        guestToken: doc.guestToken ?? null,
        items: publicItems,
        couponCode: appliedCouponCode,
        hasPhysicalItems,
        hasDigitalItems,
        currency: CURRENCY_EGP,
        subtotal,
        discountTotal,
        estimatedShippingTotal: shippingTotal,
        estimatedTaxTotal: taxTotal,
        estimatedGrandTotal: grandTotal,
        couponWarning,
      },
      checkoutItems,
      couponId,
      couponDiscountType,
    };
  }

  async getHydratedCart(actor: CartActor): Promise<HydratedCartDto> {
    const res = await this.hydrateCartInternal(actor);
    return res.cart;
  }

  async addItem(
    actor: CartActor,
    dto: AddCartItemRequestDto
  ): Promise<HydratedCartDto> {
    const doc = await this.getOrCreateCartDoc(actor);

    if (dto.itemType === 'product_variant' && dto.variantId) {
      const variant = await this.variantsService.getVariantCheckoutInfo(
        dto.variantId
      );
      if (!variant || !variant.isActive) {
        throw new NotFoundError('Active product variant not found');
      }
      const product = await this.productsService.getProductCheckoutInfo(
        variant.productId
      );
      if (!product || product.status !== 'active') {
        throw new NotFoundError('Active product not found');
      }

      const existing = doc.items.find(
        (i) =>
          i.itemType === 'product_variant' &&
          i.variantId?.toString() === variant.id
      );
      if (existing) {
        existing.quantity = Math.min(100, existing.quantity + dto.quantity);
      } else {
        doc.items.push({
          _id: new Types.ObjectId(),
          itemType: 'product_variant',
          productId: new Types.ObjectId(product.id),
          variantId: new Types.ObjectId(variant.id),
          courseId: null,
          quantity: dto.quantity,
          addedAt: new Date(),
        });
      }
    } else if (dto.itemType === 'course' && dto.courseId) {
      const course = await this.coursesService.getCourseCheckoutInfo(
        dto.courseId
      );
      if (!course || course.status !== 'published') {
        throw new NotFoundError('Published course not found');
      }

      // FR-CART-03 / R-12: Prevent authenticated users from adding already-enrolled courses
      if (actor.userId) {
        const alreadyEnrolled =
          await this.enrollmentsService.hasActiveEnrollment(
            actor.userId,
            course.id
          );
        if (alreadyEnrolled) {
          throw new ConflictError(
            'You are already enrolled in this course',
            API_ERROR_CODES.ALREADY_ENROLLED
          );
        }
      }

      const alreadyInCart = doc.items.some(
        (i) => i.itemType === 'course' && i.courseId?.toString() === course.id
      );
      if (!alreadyInCart) {
        doc.items.push({
          _id: new Types.ObjectId(),
          itemType: 'course',
          productId: null,
          variantId: null,
          courseId: new Types.ObjectId(course.id),
          quantity: 1,
          addedAt: new Date(),
        });
      }
    }

    await doc.save();
    return this.getHydratedCart(
      actor.userId
        ? actor
        : doc.guestToken
          ? { guestToken: doc.guestToken }
          : actor
    );
  }

  async updateItem(
    actor: CartActor,
    itemId: string,
    dto: UpdateCartItemRequestDto
  ): Promise<HydratedCartDto> {
    const doc = await this.getOrCreateCartDoc(actor);
    const target = doc.items.find((i) => i._id.toString() === itemId);
    if (!target) {
      throw new NotFoundError('Cart item not found');
    }
    if (target.itemType === 'course' && dto.quantity !== 1) {
      throw new UnprocessableEntityError(
        'Course cart items must have quantity 1'
      );
    }
    target.quantity = dto.quantity;
    await doc.save();
    return this.getHydratedCart(
      actor.userId
        ? actor
        : doc.guestToken
          ? { guestToken: doc.guestToken }
          : actor
    );
  }

  async removeItem(actor: CartActor, itemId: string): Promise<HydratedCartDto> {
    const doc = await this.getOrCreateCartDoc(actor);
    const beforeLen = doc.items.length;
    doc.items = doc.items.filter((i) => i._id.toString() !== itemId);
    if (doc.items.length === beforeLen) {
      throw new NotFoundError('Cart item not found');
    }
    await doc.save();
    return this.getHydratedCart(
      actor.userId
        ? actor
        : doc.guestToken
          ? { guestToken: doc.guestToken }
          : actor
    );
  }

  async mergeGuestCart(
    auth: AuthContext,
    guestToken: string
  ): Promise<HydratedCartDto> {
    await this.ensureModelsReady();
    const guestCart = await this.CartModel.findOne({
      guestToken: guestToken.trim(),
    }).exec();
    const userCart = await this.getOrCreateCartDoc({ userId: auth.userId });

    if (guestCart) {
      for (const gItem of guestCart.items) {
        if (gItem.itemType === 'product_variant' && gItem.variantId) {
          const match = userCart.items.find(
            (u) =>
              u.itemType === 'product_variant' &&
              u.variantId?.toString() === gItem.variantId?.toString()
          );
          if (match) {
            match.quantity = Math.min(100, match.quantity + gItem.quantity);
          } else {
            userCart.items.push(gItem);
          }
        } else if (gItem.itemType === 'course' && gItem.courseId) {
          const match = userCart.items.some(
            (u) =>
              u.itemType === 'course' &&
              u.courseId?.toString() === gItem.courseId?.toString()
          );
          if (!match) {
            userCart.items.push(gItem);
          }
        }
      }
      if (!userCart.couponCode && guestCart.couponCode) {
        userCart.couponCode = guestCart.couponCode;
      }
      await userCart.save();
      await this.CartModel.deleteOne({ _id: guestCart._id }).exec();
    }

    return this.getHydratedCart({ userId: auth.userId });
  }

  async applyCoupon(
    actor: CartActor,
    code: string
  ): Promise<HydratedCartDto> {
    const doc = await this.getOrCreateCartDoc(actor);
    const resolvedActor: CartActor = actor.userId
      ? actor
      : doc.guestToken
        ? { guestToken: doc.guestToken }
        : actor;
    // Validate against current cart contents strictly before persisting
    const hydrated = await this.hydrateCartInternal(resolvedActor, {
      couponOverride: code,
    });
    if (hydrated.checkoutItems.length === 0) {
      throw new UnprocessableEntityError(
        'Add at least one item to your cart before applying a coupon',
        API_ERROR_CODES.COUPON_INVALID
      );
    }
    if (hydrated.cart.couponWarning) {
      throw new UnprocessableEntityError(
        hydrated.cart.couponWarning,
        API_ERROR_CODES.COUPON_INVALID
      );
    }
    doc.couponCode = code.trim().toUpperCase();
    await doc.save();
    return hydrated.cart;
  }

  async removeCoupon(actor: CartActor): Promise<HydratedCartDto> {
    const doc = await this.getOrCreateCartDoc(actor);
    doc.couponCode = null;
    await doc.save();
    return this.getHydratedCart(
      actor.userId
        ? actor
        : doc.guestToken
          ? { guestToken: doc.guestToken }
          : actor
    );
  }

  async clearUserCart(
    userId: Types.ObjectId,
    session?: ClientSession
  ): Promise<void> {
    await this.ensureModelsReady();
    await this.CartModel.updateOne(
      { userId },
      { $set: { items: [], couponCode: null } },
      session ? { session } : undefined
    ).exec();
  }
}
