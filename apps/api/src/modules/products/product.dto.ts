import {
  CURRENCY_EGP,
  type AdminProductDto,
  type AdminProductVariantDto,
  type AvailabilityStatus,
  type PublicProductDto,
  type PublicProductVariantDto,
} from '@robotics-platform/shared';
import type { ProductRecord } from './product.model.js';

function summarizeAvailability(
  variants: readonly Pick<PublicProductVariantDto, 'availability' | 'inStock'>[]
): { availability: AvailabilityStatus; inStock: boolean } {
  if (variants.length === 0) {
    return { availability: 'out_of_stock', inStock: false };
  }
  if (variants.some((v) => v.availability === 'in_stock')) {
    return { availability: 'in_stock', inStock: true };
  }
  if (variants.some((v) => v.availability === 'low_stock')) {
    return { availability: 'low_stock', inStock: true };
  }
  return { availability: 'out_of_stock', inStock: false };
}

export function toPublicProductDto(
  record: ProductRecord,
  variants?: readonly PublicProductVariantDto[]
): PublicProductDto {
  const summary = summarizeAvailability(variants ?? []);
  return {
    id: record._id.toString(),
    name: record.name,
    nameAr: record.nameAr ?? null,
    slug: record.slug,
    productType: record.productType,
    brand: record.brand,
    mpn: record.mpn ?? null,
    categoryId: record.categoryId.toString(),
    shortDescription: record.shortDescription,
    shortDescriptionAr: record.shortDescriptionAr ?? null,
    description: record.description,
    descriptionAr: record.descriptionAr ?? null,
    images: record.images.map((img) => ({
      url: img.url,
      alt: img.alt,
      isPrimary: img.isPrimary,
      sortOrder: img.sortOrder,
    })),
    datasheetUrl: record.datasheetUrl ?? null,
    pinoutImageUrl: record.pinoutImageUrl ?? null,
    specs: record.specs.map((spec) => ({
      group: spec.group,
      key: spec.key,
      value: spec.value,
      ...(spec.unit !== undefined ? { unit: spec.unit } : {}),
    })),
    bundleCourseIds: record.bundleCourseIds.map((id) => id.toString()),
    relatedCourseIds: record.relatedCourseIds.map((id) => id.toString()),
    optionDefinitions: record.optionDefinitions.map((opt) => ({
      name: opt.name,
      values: [...opt.values],
    })),
    minPrice: record.minPrice,
    maxPrice: record.maxPrice,
    currency: CURRENCY_EGP,
    status: record.status,
    availability: summary.availability,
    inStock: summary.inStock,
    stats: {
      averageRating: record.stats?.averageRating ?? 0,
      reviewCount: record.stats?.reviewCount ?? 0,
      totalSold: record.stats?.totalSold ?? 0,
    },
    tags: [...record.tags],
    ...(variants !== undefined ? { variants: [...variants] } : {}),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toAdminProductDto(
  record: ProductRecord,
  variants?: readonly AdminProductVariantDto[]
): AdminProductDto {
  const { variants: _publicVariants, ...base } = toPublicProductDto(
    record,
    variants
  );
  return {
    ...base,
    ...(variants !== undefined ? { variants: [...variants] } : {}),
  };
}
