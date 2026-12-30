import { z } from 'zod';
import { CURRENCY_EGP, piastersSchema } from '../utils/money.js';
import { slugSchema } from '../utils/slug.js';
import { objectIdParamSchema } from './user.schema.js';

export const PRODUCT_TYPES = ['physical', 'kit', 'bundle'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];
export const productTypeSchema = z.enum(PRODUCT_TYPES);

export const PRODUCT_STATUSES = ['draft', 'active', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];
export const productStatusSchema = z.enum(PRODUCT_STATUSES);

export const AVAILABILITY_STATUSES = [
  'in_stock',
  'low_stock',
  'out_of_stock',
] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];
export const availabilityStatusSchema = z.enum(AVAILABILITY_STATUSES);

export const INVENTORY_MOVEMENT_TYPES = [
  'restock',
  'reservation',
  'reservation_release',
  'sale_deduction',
  'return_restock',
  'damage_writeoff',
  'manual_adjustment',
] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];
export const inventoryMovementTypeSchema = z.enum(INVENTORY_MOVEMENT_TYPES);

export const ADMIN_ADJUSTMENT_MOVEMENT_TYPES = [
  'restock',
  'return_restock',
  'damage_writeoff',
  'manual_adjustment',
] as const;
export type AdminAdjustmentMovementType =
  (typeof ADMIN_ADJUSTMENT_MOVEMENT_TYPES)[number];
export const adminAdjustmentMovementTypeSchema = z.enum(
  ADMIN_ADJUSTMENT_MOVEMENT_TYPES
);

export const INVENTORY_REFERENCE_TYPES = [
  'order',
  'manual',
  'expiry_job',
] as const;
export type InventoryReferenceType = (typeof INVENTORY_REFERENCE_TYPES)[number];
export const inventoryReferenceTypeSchema = z.enum(INVENTORY_REFERENCE_TYPES);

const safeHttpOrRelativeUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (url) =>
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      (url.startsWith('/') && !url.startsWith('//')),
    'URL must be an http(s) URL or a relative path'
  );

export const skuSchema = z
  .string()
  .trim()
  .min(2, 'SKU must be at least 2 characters')
  .max(64, 'SKU must be at most 64 characters')
  .transform((value) => value.toUpperCase())
  .refine(
    (value) => /^[A-Z0-9][A-Z0-9._-]*$/.test(value),
    'SKU must contain only uppercase letters, numbers, dots, underscores, and hyphens'
  );

export const productImageSchema = z
  .object({
    url: safeHttpOrRelativeUrlSchema,
    alt: z.string().trim().max(200).default(''),
    isPrimary: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(1000).default(0),
  })
  .strict();

export type ProductImageDto = z.infer<typeof productImageSchema>;

export const productSpecSchema = z
  .object({
    group: z.string().trim().min(1).max(80),
    key: z.string().trim().min(1).max(80),
    value: z.string().trim().min(1).max(200),
    unit: z.string().trim().max(32).optional(),
  })
  .strict();

export type ProductSpecDto = z.infer<typeof productSpecSchema>;

export const productOptionDefinitionSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    values: z.array(z.string().trim().min(1).max(80)).min(1).max(50),
  })
  .strict();

export type ProductOptionDefinitionDto = z.infer<
  typeof productOptionDefinitionSchema
>;

export const variantDimensionsSchema = z
  .object({
    length: z.number().min(0).max(1000),
    width: z.number().min(0).max(1000),
    height: z.number().min(0).max(1000),
  })
  .strict();

export type VariantDimensionsDto = z.infer<typeof variantDimensionsSchema>;

// --- Product Request Schemas ---

export const createProductRequestSchema = z
  .object({
    name: z.string().trim().min(2, 'Product name is required').max(180),
    nameAr: z.string().trim().min(2).max(180).optional(),
    slug: slugSchema,
    productType: productTypeSchema.default('physical'),
    brand: z.string().trim().min(1, 'Brand is required').max(100),
    mpn: z.string().trim().max(100).optional(),
    categoryId: objectIdParamSchema,
    shortDescription: z.string().trim().min(1).max(500),
    shortDescriptionAr: z.string().trim().max(500).optional(),
    description: z.string().trim().min(1).max(10_000),
    descriptionAr: z.string().trim().max(10_000).optional(),
    images: z.array(productImageSchema).max(20).default([]),
    datasheetUrl: safeHttpOrRelativeUrlSchema.nullable().optional(),
    pinoutImageUrl: safeHttpOrRelativeUrlSchema.nullable().optional(),
    specs: z.array(productSpecSchema).max(100).default([]),
    bundleCourseIds: z.array(objectIdParamSchema).max(20).default([]),
    relatedCourseIds: z.array(objectIdParamSchema).max(20).default([]),
    optionDefinitions: z.array(productOptionDefinitionSchema).max(10).default([]),
    status: productStatusSchema.default('draft'),
    tags: z.array(z.string().trim().min(1).max(50)).max(30).default([]),
  })
  .strict();

export type CreateProductRequestDto = z.infer<
  typeof createProductRequestSchema
>;

export const updateProductRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(180).optional(),
    nameAr: z.string().trim().min(2).max(180).nullable().optional(),
    slug: slugSchema.optional(),
    productType: productTypeSchema.optional(),
    brand: z.string().trim().min(1).max(100).optional(),
    mpn: z.string().trim().max(100).nullable().optional(),
    categoryId: objectIdParamSchema.optional(),
    shortDescription: z.string().trim().min(1).max(500).optional(),
    shortDescriptionAr: z.string().trim().max(500).nullable().optional(),
    description: z.string().trim().min(1).max(10_000).optional(),
    descriptionAr: z.string().trim().max(10_000).nullable().optional(),
    images: z.array(productImageSchema).max(20).optional(),
    datasheetUrl: safeHttpOrRelativeUrlSchema.nullable().optional(),
    pinoutImageUrl: safeHttpOrRelativeUrlSchema.nullable().optional(),
    specs: z.array(productSpecSchema).max(100).optional(),
    bundleCourseIds: z.array(objectIdParamSchema).max(20).optional(),
    relatedCourseIds: z.array(objectIdParamSchema).max(20).optional(),
    optionDefinitions: z.array(productOptionDefinitionSchema).max(10).optional(),
    status: productStatusSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one product field must be provided',
  });

export type UpdateProductRequestDto = z.infer<
  typeof updateProductRequestSchema
>;

const PRODUCT_SORT_OPTIONS = [
  'createdAt',
  '-createdAt',
  'price',
  '-price',
  'name',
  '-name',
  '-totalSold',
] as const;

const booleanOptionalQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true')
  .optional();

export const listProductsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().min(1).max(120).optional(),
    categoryId: objectIdParamSchema.optional(),
    categorySlug: slugSchema.optional(),
    brand: z.string().trim().min(1).max(100).optional(),
    productType: productTypeSchema.optional(),
    status: productStatusSchema.optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    inStock: booleanOptionalQuerySchema,
    specKey: z.string().trim().min(1).max(80).optional(),
    specValue: z.string().trim().min(1).max(200).optional(),
    tag: z.string().trim().min(1).max(50).optional(),
    sort: z.enum(PRODUCT_SORT_OPTIONS).default('-createdAt'),
  })
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      q.minPrice <= q.maxPrice,
    {
      path: ['maxPrice'],
      message: 'maxPrice must be greater than or equal to minPrice',
    }
  );

export type ListProductsQueryDto = z.infer<typeof listProductsQuerySchema>;

// --- Variant Request Schemas ---

export const createVariantRequestSchema = z
  .object({
    sku: skuSchema,
    barcode: z.string().trim().max(64).nullable().optional(),
    title: z.string().trim().min(1, 'Variant title is required').max(180),
    attributes: z.record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120)).default({}),
    price: piastersSchema,
    compareAtPrice: piastersSchema.nullable().optional(),
    costPrice: piastersSchema.default(0),
    weightGrams: z.number().int().min(0).max(500_000).default(0),
    dimensionsCm: variantDimensionsSchema.nullable().optional(),
    imageUrl: safeHttpOrRelativeUrlSchema.nullable().optional(),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
    initialStock: z.number().int().min(0).max(1_000_000).default(0),
    lowStockThreshold: z.number().int().min(0).max(100_000).default(5),
    warehouseLocation: z.string().trim().max(64).default('MAIN'),
    allowBackorder: z.boolean().default(false),
  })
  .strict()
  .refine(
    (data) =>
      data.compareAtPrice === undefined ||
      data.compareAtPrice === null ||
      data.compareAtPrice >= data.price,
    {
      path: ['compareAtPrice'],
      message: 'Compare-at price must be greater than or equal to price',
    }
  );

export type CreateVariantRequestDto = z.infer<
  typeof createVariantRequestSchema
>;

export const updateVariantRequestSchema = z
  .object({
    sku: skuSchema.optional(),
    barcode: z.string().trim().max(64).nullable().optional(),
    title: z.string().trim().min(1).max(180).optional(),
    attributes: z
      .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(120))
      .optional(),
    price: piastersSchema.optional(),
    compareAtPrice: piastersSchema.nullable().optional(),
    costPrice: piastersSchema.optional(),
    weightGrams: z.number().int().min(0).max(500_000).optional(),
    dimensionsCm: variantDimensionsSchema.nullable().optional(),
    imageUrl: safeHttpOrRelativeUrlSchema.nullable().optional(),
    isDefault: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one variant field must be provided',
  });

export type UpdateVariantRequestDto = z.infer<
  typeof updateVariantRequestSchema
>;

// --- Inventory Request Schemas ---

export const adjustInventoryRequestSchema = z
  .object({
    type: adminAdjustmentMovementTypeSchema,
    quantityDelta: z
      .number()
      .int('Quantity delta must be an integer')
      .refine((n) => n !== 0, 'Quantity delta cannot be zero'),
    reason: z.string().trim().min(2, 'Adjustment reason is required').max(300),
    lowStockThreshold: z.number().int().min(0).max(100_000).optional(),
    warehouseLocation: z.string().trim().min(1).max(64).optional(),
    allowBackorder: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.type === 'restock' || data.type === 'return_restock') {
        return data.quantityDelta > 0;
      }
      if (data.type === 'damage_writeoff') {
        return data.quantityDelta < 0;
      }
      return true;
    },
    {
      path: ['quantityDelta'],
      message:
        'Restock/return must have positive delta; damage write-off must have negative delta',
    }
  );

export type AdjustInventoryRequestDto = z.infer<
  typeof adjustInventoryRequestSchema
>;

export const listInventoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().min(1).max(100).optional(),
  productId: objectIdParamSchema.optional(),
  lowStockOnly: booleanOptionalQuerySchema,
});

export type ListInventoryQueryDto = z.infer<typeof listInventoryQuerySchema>;

export const listInventoryMovementsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: inventoryMovementTypeSchema.optional(),
});

export type ListInventoryMovementsQueryDto = z.infer<
  typeof listInventoryMovementsQuerySchema
>;

// --- Storage Upload Intent Schemas ---

export const STORAGE_UPLOAD_PURPOSES = [
  'product_image',
  'product_datasheet',
  'product_pinout',
  'category_icon',
  'course_thumbnail',
  'lesson_resource',
] as const;

export type StorageUploadPurpose = (typeof STORAGE_UPLOAD_PURPOSES)[number];

export const createStorageUploadIntentSchema = z
  .object({
    purpose: z.enum(STORAGE_UPLOAD_PURPOSES),
    fileName: z.string().trim().min(1).max(200),
    mimeType: z.string().trim().min(3).max(120),
    sizeBytes: z.number().int().min(1).max(50 * 1024 * 1024),
  })
  .strict();

export type CreateStorageUploadIntentDto = z.infer<
  typeof createStorageUploadIntentSchema
>;

// --- Response DTO Schemas ---

/**
 * Public variant representation.
 * Strictly forbids `costPrice` and exact warehouse counts (`onHand`, `reserved`).
 */
export const publicProductVariantSchema = z
  .object({
    id: z.string().min(1),
    productId: z.string().min(1),
    sku: z.string().min(1),
    barcode: z.string().nullable(),
    title: z.string().min(1),
    attributes: z.record(z.string(), z.string()),
    price: piastersSchema,
    compareAtPrice: piastersSchema.nullable(),
    currency: z.literal(CURRENCY_EGP),
    weightGrams: z.number().int().min(0),
    dimensionsCm: variantDimensionsSchema.nullable(),
    imageUrl: z.string().nullable(),
    isDefault: z.boolean(),
    isActive: z.boolean(),
    availability: availabilityStatusSchema,
    inStock: z.boolean(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type PublicProductVariantDto = z.infer<
  typeof publicProductVariantSchema
>;

export const adminProductVariantSchema = publicProductVariantSchema
  .extend({
    costPrice: piastersSchema,
    onHand: z.number().int().min(0),
    reserved: z.number().int().min(0),
    available: z.number().int(),
    lowStockThreshold: z.number().int().min(0),
    warehouseLocation: z.string(),
    allowBackorder: z.boolean(),
  })
  .strict();

export type AdminProductVariantDto = z.infer<typeof adminProductVariantSchema>;

const productStatsSchema = z
  .object({
    averageRating: z.number().min(0).max(5),
    reviewCount: z.number().int().min(0),
    totalSold: z.number().int().min(0),
  })
  .strict();

export const publicProductSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    nameAr: z.string().nullable(),
    slug: z.string().min(1),
    productType: productTypeSchema,
    brand: z.string().min(1),
    mpn: z.string().nullable(),
    categoryId: z.string().min(1),
    shortDescription: z.string(),
    shortDescriptionAr: z.string().nullable(),
    description: z.string(),
    descriptionAr: z.string().nullable(),
    images: z.array(productImageSchema),
    datasheetUrl: z.string().nullable(),
    pinoutImageUrl: z.string().nullable(),
    specs: z.array(productSpecSchema),
    bundleCourseIds: z.array(z.string()),
    relatedCourseIds: z.array(z.string()),
    optionDefinitions: z.array(productOptionDefinitionSchema),
    minPrice: piastersSchema,
    maxPrice: piastersSchema,
    currency: z.literal(CURRENCY_EGP),
    status: productStatusSchema,
    availability: availabilityStatusSchema,
    inStock: z.boolean(),
    stats: productStatsSchema,
    tags: z.array(z.string()),
    variants: z.array(publicProductVariantSchema).optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type PublicProductDto = z.infer<typeof publicProductSchema>;

export const adminProductSchema = publicProductSchema
  .extend({
    variants: z.array(adminProductVariantSchema).optional(),
  })
  .strict();

export type AdminProductDto = z.infer<typeof adminProductSchema>;

export const inventoryRecordDtoSchema = z
  .object({
    id: z.string().min(1),
    variantId: z.string().min(1),
    productId: z.string().min(1),
    productName: z.string().nullable().optional(),
    variantTitle: z.string().nullable().optional(),
    sku: z.string().min(1),
    onHand: z.number().int().min(0),
    reserved: z.number().int().min(0),
    available: z.number().int(),
    lowStockThreshold: z.number().int().min(0),
    isLowStock: z.boolean(),
    warehouseLocation: z.string(),
    allowBackorder: z.boolean(),
    version: z.number().int().min(0),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type InventoryRecordDto = z.infer<typeof inventoryRecordDtoSchema>;

export const inventoryMovementDtoSchema = z
  .object({
    id: z.string().min(1),
    variantId: z.string().min(1),
    sku: z.string().min(1),
    type: inventoryMovementTypeSchema,
    quantityDelta: z.number().int(),
    onHandAfter: z.number().int().min(0),
    reservedAfter: z.number().int().min(0),
    referenceType: inventoryReferenceTypeSchema,
    referenceId: z.string().nullable(),
    reason: z.string(),
    actorId: z.string().nullable(),
    createdAt: z.string().datetime(),
  })
  .strict();

export type InventoryMovementDto = z.infer<typeof inventoryMovementDtoSchema>;
