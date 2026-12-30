import type { OrderDto } from '@robotics-platform/shared';
import type { OrderRecord } from './order.model.js';

/**
 * Customer/Admin-safe Order DTO serializer.
 * Explicitly strips `costPriceSnapshot` from line items so wholesale cost never leaks.
 */
export function toOrderDto(record: OrderRecord): OrderDto {
  return {
    id: record._id.toString(),
    orderNumber: record.orderNumber,
    userId: record.userId.toString(),
    hasPhysicalItems: record.hasPhysicalItems,
    hasDigitalItems: record.hasDigitalItems,
    items: record.items.map((item) => ({
      itemType: item.itemType,
      productId: item.productId ? item.productId.toString() : null,
      variantId: item.variantId ? item.variantId.toString() : null,
      courseId: item.courseId ? item.courseId.toString() : null,
      bundleCourseIds: (item.bundleCourseIds ?? []).map((id) => id.toString()),
      title: item.title,
      titleAr: item.titleAr ?? null,
      sku: item.sku ?? null,
      imageUrl: item.imageUrl ?? null,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAllocated: item.discountAllocated,
      lineTotal: item.lineTotal,
      fulfillmentStatus: item.fulfillmentStatus,
    })),
    pricing: {
      currency: record.pricing.currency,
      subtotal: record.pricing.subtotal,
      discountTotal: record.pricing.discountTotal,
      shippingTotal: record.pricing.shippingTotal,
      taxTotal: record.pricing.taxTotal,
      grandTotal: record.pricing.grandTotal,
    },
    couponSnapshot: record.couponSnapshot
      ? {
          couponId: record.couponSnapshot.couponId.toString(),
          code: record.couponSnapshot.code,
          discountType: record.couponSnapshot.discountType,
          discountAmount: record.couponSnapshot.discountAmount,
        }
      : null,
    shippingAddress: record.shippingAddress
      ? {
          recipientName: record.shippingAddress.recipientName,
          phone: record.shippingAddress.phone,
          country: record.shippingAddress.country,
          city: record.shippingAddress.city,
          line1: record.shippingAddress.line1,
          line2: record.shippingAddress.line2 ?? null,
          postalCode: record.shippingAddress.postalCode ?? null,
        }
      : null,
    shippingMethod: record.shippingMethod
      ? {
          code: record.shippingMethod.code,
          label: record.shippingMethod.label,
          carrier: record.shippingMethod.carrier ?? null,
          trackingNumber: record.shippingMethod.trackingNumber ?? null,
          shippedAt: record.shippingMethod.shippedAt
            ? record.shippingMethod.shippedAt.toISOString()
            : null,
          deliveredAt: record.shippingMethod.deliveredAt
            ? record.shippingMethod.deliveredAt.toISOString()
            : null,
        }
      : null,
    paymentProvider: record.paymentProvider,
    paymentMethod: record.paymentMethod,
    paymentStatus: record.paymentStatus,
    fulfillmentStatus: record.fulfillmentStatus,
    refundedTotal: record.refundedTotal ?? 0,
    reservationExpiresAt: record.reservationExpiresAt
      ? record.reservationExpiresAt.toISOString()
      : null,
    statusHistory: (record.statusHistory ?? []).map((entry) => ({
      statusType: entry.statusType,
      from: entry.from ?? null,
      to: entry.to,
      note: entry.note ?? null,
      actorId: entry.actorId ? entry.actorId.toString() : null,
      at: entry.at.toISOString(),
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
