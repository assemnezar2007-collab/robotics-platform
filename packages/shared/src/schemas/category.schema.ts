import { z } from 'zod';
import { slugSchema } from '../utils/slug.js';
import { objectIdParamSchema } from './user.schema.js';

export const CATEGORY_TYPES = ['course', 'product'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];
export const categoryTypeSchema = z.enum(CATEGORY_TYPES);

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .max(2048)
  .refine(
    (url) => url.startsWith('https://') || url.startsWith('http://'),
    'URL must use http:// or https://'
  );

export const createCategoryRequestSchema = z
  .object({
    type: categoryTypeSchema,
    name: z.string().trim().min(2, 'Category name is required').max(120),
    nameAr: z.string().trim().min(2).max(120).optional(),
    slug: slugSchema,
    description: z.string().trim().max(500).optional(),
    descriptionAr: z.string().trim().max(500).optional(),
    iconUrl: safeHttpUrlSchema.nullable().optional(),
    parentId: objectIdParamSchema.nullable().optional(),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
    isActive: z.boolean().default(true),
  })
  .strict();

export type CreateCategoryRequestDto = z.infer<
  typeof createCategoryRequestSchema
>;

export const updateCategoryRequestSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    nameAr: z.string().trim().min(2).max(120).nullable().optional(),
    slug: slugSchema.optional(),
    description: z.string().trim().max(500).nullable().optional(),
    descriptionAr: z.string().trim().max(500).nullable().optional(),
    iconUrl: safeHttpUrlSchema.nullable().optional(),
    parentId: objectIdParamSchema.nullable().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one category field must be provided',
  });

export type UpdateCategoryRequestDto = z.infer<
  typeof updateCategoryRequestSchema
>;

const booleanQuerySchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true');

export const listCategoriesQuerySchema = z.object({
  type: categoryTypeSchema.optional(),
  tree: booleanQuerySchema.default(false),
  includeInactive: booleanQuerySchema.default(false),
});

export type ListCategoriesQueryDto = z.infer<typeof listCategoriesQuerySchema>;

export const categoryDtoSchema = z
  .object({
    id: z.string().min(1),
    type: categoryTypeSchema,
    name: z.string().min(1),
    nameAr: z.string().nullable(),
    slug: z.string().min(1),
    description: z.string().nullable(),
    descriptionAr: z.string().nullable(),
    iconUrl: z.string().nullable(),
    parentId: z.string().nullable(),
    ancestors: z.array(z.string()),
    sortOrder: z.number().int(),
    isActive: z.boolean(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();

export type CategoryDto = z.infer<typeof categoryDtoSchema>;

export interface CategoryTreeNodeDto extends CategoryDto {
  children: CategoryTreeNodeDto[];
}

export const categoryDetailDtoSchema = categoryDtoSchema
  .extend({
    breadcrumbs: z.array(
      z
        .object({
          id: z.string().min(1),
          name: z.string().min(1),
          nameAr: z.string().nullable(),
          slug: z.string().min(1),
        })
        .strict()
    ),
  })
  .strict();

export type CategoryDetailDto = z.infer<typeof categoryDetailDtoSchema>;
