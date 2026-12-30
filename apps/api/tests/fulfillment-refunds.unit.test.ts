import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { OrderDto } from '@robotics-platform/shared';
import { generateOrderInvoicePdf } from '../src/modules/orders/invoice-pdf.js';
import { buildShippingNotificationEmail } from '../src/modules/orders/order.service.js';
import { MockPaymentProvider } from '../src/providers/payments/mock.provider.js';

describe('Phase 6 Fulfillment, PDF Invoice & Refund Provider (unit)', () => {
  const sampleOrder: OrderDto = {
    id: '507f1f77bcf86cd799439200',
    orderNumber: 'ORD-2026-INV001',
    userId: '507f1f77bcf86cd799439011',
    hasPhysicalItems: true,
    hasDigitalItems: true,
    items: [
      {
        itemType: 'product_variant',
        productId: '507f1f77bcf86cd799439020',
        variantId: '507f1f77bcf86cd799439021',
        courseId: null,
        bundleCourseIds: [],
        title: 'STM32F407 Discovery Board (Rev C)',
        titleAr: null,
        sku: 'STM32-F407-DISC',
        imageUrl: null,
        quantity: 2,
        unitPrice: 85_000,
        discountAllocated: 10_000,
        lineTotal: 170_000,
        fulfillmentStatus: 'shipped',
      },
      {
        itemType: 'course',
        productId: null,
        variantId: null,
        courseId: '507f1f77bcf86cd799439030',
        bundleCourseIds: [],
        title: 'RTOS & Motor Control',
        titleAr: null,
        sku: null,
        imageUrl: null,
        quantity: 1,
        unitPrice: 120_000,
        discountAllocated: 0,
        lineTotal: 120_000,
        fulfillmentStatus: 'delivered',
      },
    ],
    pricing: {
      currency: 'EGP',
      subtotal: 290_000,
      discountTotal: 10_000,
      shippingTotal: 7_500,
      taxTotal: 0,
      grandTotal: 287_500,
    },
    couponSnapshot: {
      couponId: '507f1f77bcf86cd799439099',
      code: 'LAB100',
      discountType: 'fixed_amount',
      discountAmount: 10_000,
    },
    shippingAddress: {
      recipientName: 'Salma Ali',
      phone: '+201001234567',
      country: 'Egypt',
      city: 'Cairo',
      line1: '12 Engineering St, Nasr City',
      line2: null,
      postalCode: null,
    },
    shippingMethod: {
      code: 'standard_egypt',
      label: 'Standard Shipping',
      carrier: 'Aramex Egypt',
      trackingNumber: 'ARX-998877',
      shippedAt: '2026-12-29T08:00:00.000Z',
      deliveredAt: null,
    },
    paymentProvider: 'instapay',
    paymentMethod: 'instapay_manual',
    paymentStatus: 'partially_refunded',
    fulfillmentStatus: 'shipped',
    refundedTotal: 85_000,
    reservationExpiresAt: null,
    statusHistory: [],
    createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-29T08:00:00.000Z',
  };

  it('generates a valid PDF 1.4 binary buffer with escaped strings, EGP totals, tracking & refund breakdown', () => {
    const pdf = generateOrderInvoicePdf(sampleOrder, {
      fullName: 'Salma Ali',
      email: 'salma@robotics.test',
    });

    assert.ok(Buffer.isBuffer(pdf));
    const text = pdf.toString('utf8');
    assert.ok(text.startsWith('%PDF-1.4\n'));
    assert.ok(text.includes('/Count 1'));
    assert.ok(text.trimEnd().endsWith('%%EOF'));
    assert.ok(text.includes('ORD-2026-INV001'));
    assert.ok(text.includes('ARX-998877'));
    assert.ok(text.includes('STM32F407 Discovery Board \\(Rev C\\)'));
    assert.ok(text.includes('EGP 2875.00'));
    assert.ok(text.includes('REFUNDED TOTAL: -EGP 850.00'));
  });

  it('paginates large BOM orders across multiple PDF pages without dropping any line items', () => {
    const manyItems = Array.from({ length: 45 }, (_, idx) => ({
      ...sampleOrder.items[0]!,
      title: `Component SKU Item ${idx + 1}`,
      sku: `BOM-${String(idx + 1).padStart(3, '0')}`,
    }));
    const largeOrder: OrderDto = { ...sampleOrder, items: manyItems };
    const pdf = generateOrderInvoicePdf(largeOrder, {
      fullName: 'Salma Ali',
      email: 'salma@robotics.test',
    });
    const text = pdf.toString('utf8');
    assert.ok(text.includes('/Count 2'));
    assert.ok(text.includes('BOM-001'));
    assert.ok(text.includes('BOM-045'));
    assert.ok(text.includes('GRAND TOTAL:'));
  });

  it('buildShippingNotificationEmail HTML-escapes carrier and tracking strings to prevent injection', () => {
    const msg = buildShippingNotificationEmail({
      to: 'buyer@robotics.test',
      orderNumber: 'ORD-2026-XSS',
      carrier: '<script>alert(1)</script> & Co',
      trackingNumber: '"TRK" <a href="evil">',
    });
    assert.equal(msg.html.includes('<script>'), false);
    assert.equal(msg.html.includes('<a href'), false);
    assert.ok(msg.html.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; Co'));
    assert.ok(msg.html.includes('&quot;TRK&quot; &lt;a href=&quot;evil&quot;&gt;'));
  });

  it('MockPaymentProvider.refundPayment works in non-production and hard-fails in production', async () => {
    const devMock = new MockPaymentProvider({
      isProduction: false,
      webhookSecret: 'dev-secret',
    });
    const res = await devMock.refundPayment({
      orderId: sampleOrder.id,
      orderNumber: sampleOrder.orderNumber,
      paymentMethod: 'mock',
      providerTransactionId: 'tx_1',
      amount: 50_000,
      currency: 'EGP',
      reason: 'Partial hardware return',
      idempotencyKey: '11111111-1111-4111-8111-111111111111',
    });
    assert.equal(res.status, 'refunded');
    assert.equal(res.mode, 'gateway');
    assert.ok(res.providerRefundId?.includes('ORD-2026-INV001'));

    const prodMock = new MockPaymentProvider({
      isProduction: true,
      webhookSecret: 'prod-secret',
    });
    await assert.rejects(
      () =>
        prodMock.refundPayment({
          orderId: sampleOrder.id,
          orderNumber: sampleOrder.orderNumber,
          paymentMethod: 'mock',
          providerTransactionId: 'tx_1',
          amount: 50_000,
          currency: 'EGP',
          reason: 'Should fail in prod',
          idempotencyKey: '22222222-2222-4222-8222-222222222222',
        }),
      /permanently disabled in production/i
    );
  });
});
