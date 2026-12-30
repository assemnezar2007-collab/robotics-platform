import {
  CURRENCY_EGP,
  type AdminProductVariantDto,
  type PublicProductVariantDto,
} from '@robotics-platform/shared';
import {
  computePublicAvailability,
  type InventorySnapshot,
} from '../inventory/inventory.service.js';
import type { ProductVariantRecord } from './product-variant.model.js';

function normalizeAttributes(
  raw: Record<string, string> | Map<string, string> | undefined
): Record<string, string> {
  if (!raw) return {};
  if (raw instanceof Map) {
    return Object.fromEntries(raw.entries());
  }
  return { ...raw };
}

/**
 * Explicit allowlist serializer for public responses.
 * NEVER exposes `costPrice` or exact warehouse counts (`onHand`, `reserved`).
 */
export function toPublicVariantDto(
  record: ProductVariantRecord,
  inventory: InventorySnapshot | null
): PublicProductVariantDto {
  const { availability, inStock } = computePublicAvailability(inventory);

  return {
    id: record._id.toString(),
    productId: record.productId.toString(),
    sku: record.sku,
    barcode: record.barcode ?? null,
    title: record.title,
    attributes: normalizeAttributes(record.attributes),
    price: record.price,
    compareAtPrice: record.compareAtPrice ?? null,
    currency: CURRENCY_EGP,
    weightGrams: record.weightGrams,
    dimensionsCm: record.dimensionsCm
      ? {
          length: record.dimensionsCm.length,
          width: record.dimensionsCm.width,
          height: record.dimensionsCm.height,
        }
      : null,
    imageUrl: record.imageUrl ?? null,
    isDefault: record.isDefault,
    isActive: record.isActive,
    availability,
    inStock,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toAdminVariantDto(
  record: ProductVariantRecord,
  inventory: InventorySnapshot | null
): AdminProductVariantDto {
  const pub = toPublicVariantDto(record, inventory);
  const onHand = inventory?.onHand ?? 0;
  const reserved = inventory?.reserved ?? 0;

  return {
    ...pub,
    costPrice: record.costPrice ?? 0,
    onHand,
    reserved,
    available: onHand - reserved,
    lowStockThreshold: inventory?.lowStockThreshold ?? 5,
    warehouseLocation: inventory?.warehouseLocation ?? 'MAIN',
    allowBackorder: inventory?.allowBackorder ?? false,
  };
}
