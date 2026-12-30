import type {
  AvailabilityStatus,
  InventoryMovementDto,
  InventoryRecordDto,
} from '@robotics-platform/shared';
import type { InventoryMovementRecord } from './inventory-movement.model.js';
import type { InventoryRecord } from './inventory.model.js';

export function computePublicAvailability(
  record: Pick<
    InventoryRecord,
    'onHand' | 'reserved' | 'lowStockThreshold' | 'allowBackorder'
  > | null
): { availability: AvailabilityStatus; inStock: boolean } {
  if (!record) {
    return { availability: 'out_of_stock', inStock: false };
  }

  const available = Math.max(0, record.onHand - record.reserved);
  if (available <= 0) {
    return record.allowBackorder
      ? { availability: 'low_stock', inStock: true }
      : { availability: 'out_of_stock', inStock: false };
  }

  if (available <= record.lowStockThreshold) {
    return { availability: 'low_stock', inStock: true };
  }

  return { availability: 'in_stock', inStock: true };
}

export function toInventoryRecordDto(
  record: InventoryRecord,
  enrichment?: { productName?: string | null; variantTitle?: string | null }
): InventoryRecordDto {
  const available = record.onHand - record.reserved;
  return {
    id: record._id.toString(),
    variantId: record.variantId.toString(),
    productId: record.productId.toString(),
    ...(enrichment?.productName !== undefined
      ? { productName: enrichment.productName }
      : {}),
    ...(enrichment?.variantTitle !== undefined
      ? { variantTitle: enrichment.variantTitle }
      : {}),
    sku: record.sku,
    onHand: record.onHand,
    reserved: record.reserved,
    available,
    lowStockThreshold: record.lowStockThreshold,
    isLowStock: available <= record.lowStockThreshold,
    warehouseLocation: record.warehouseLocation,
    allowBackorder: record.allowBackorder,
    version: record.version,
    updatedAt: record.updatedAt.toISOString(),
  };
}

export function toInventoryMovementDto(
  record: InventoryMovementRecord
): InventoryMovementDto {
  return {
    id: record._id.toString(),
    variantId: record.variantId.toString(),
    sku: record.sku,
    type: record.type,
    quantityDelta: record.quantityDelta,
    onHandAfter: record.onHandAfter,
    reservedAfter: record.reservedAfter,
    referenceType: record.referenceType,
    referenceId: record.referenceId ?? null,
    reason: record.reason,
    actorId: record.actorId ? record.actorId.toString() : null,
    createdAt: record.createdAt.toISOString(),
  };
}
