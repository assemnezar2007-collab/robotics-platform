import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CURRENCY_EGP,
  adjustInventoryRequestSchema,
  createCategoryRequestSchema,
  createProductRequestSchema,
  createVariantRequestSchema,
  egpToPiasters,
  listProductsQuerySchema,
  piastersToEgp,
  publicProductVariantSchema,
  skuSchema,
  toSlug,
  updateProductRequestSchema,
} from '../src/index.js';

describe('Shared E-Commerce money, slug, and catalog contracts', () => {
  it('converts EGP amounts to integer piasters safely without floating-point drift', () => {
    assert.equal(CURRENCY_EGP, 'EGP');
    assert.equal(egpToPiasters(129.5), 12950);
    assert.equal(egpToPiasters(19.99), 1999);
    assert.equal(piastersToEgp(12950), 129.5);
    assert.throws(() => egpToPiasters(-1));
    assert.throws(() => piastersToEgp(12.5));
  });

  it('normalizes URL slugs and uppercase SKUs cleanly', () => {
    assert.equal(toSlug('ESP32-S3 DevKitC (16MB Flash)!'), 'esp32-s3-devkitc-16mb-flash');
    assert.equal(skuSchema.parse('esp32-s3-16mb'), 'ESP32-S3-16MB');
    assert.equal(skuSchema.safeParse('invalid sku!').success, false);
  });

  it('validates category, product, and variant schemas strictly', () => {
    const cat = createCategoryRequestSchema.parse({
      type: 'product',
      name: 'Microcontrollers',
      nameAr: 'المتحكمات الدقيقة',
      slug: 'microcontrollers',
    });
    assert.equal(cat.sortOrder, 0);
    assert.equal(cat.isActive, true);

    const product = createProductRequestSchema.parse({
      name: 'ESP32-S3 DevKitC',
      slug: 'esp32-s3-devkitc',
      brand: 'Espressif',
      categoryId: '507f1f77bcf86cd799439011',
      shortDescription: 'Dual-core Wi-Fi + BLE microcontroller dev board',
      description: 'Full engineering description for ESP32-S3.',
      specs: [{ group: 'MCU', key: 'Flash', value: '16', unit: 'MB' }],
    });
    assert.equal(product.productType, 'physical');
    assert.equal(product.status, 'draft');

    // compareAtPrice < price must fail
    const badVariant = createVariantRequestSchema.safeParse({
      sku: 'ESP32-S3-16M',
      title: '16MB Pre-soldered',
      price: 55000,
      compareAtPrice: 40000,
    });
    assert.equal(badVariant.success, false);
  });

  it('enforces publicProductVariantSchema never exposes costPrice or raw warehouse counts', () => {
    const validPublic = publicProductVariantSchema.safeParse({
      id: '507f1f77bcf86cd799439012',
      productId: '507f1f77bcf86cd799439011',
      sku: 'ESP32-S3-16M',
      barcode: null,
      title: '16MB Flash',
      attributes: { Flash: '16MB' },
      price: 55000,
      compareAtPrice: null,
      currency: 'EGP',
      weightGrams: 45,
      dimensionsCm: null,
      imageUrl: null,
      isDefault: true,
      isActive: true,
      availability: 'in_stock',
      inStock: true,
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    });
    assert.equal(validPublic.success, true);

    const leakedCost = publicProductVariantSchema.safeParse({
      ...(validPublic.success ? validPublic.data : {}),
      costPrice: 30000,
    });
    assert.equal(leakedCost.success, false);
  });

  it('validates inventory adjustment sign rules strictly', () => {
    assert.equal(
      adjustInventoryRequestSchema.safeParse({
        type: 'restock',
        quantityDelta: 20,
        reason: 'Supplier delivery #104',
      }).success,
      true
    );
    assert.equal(
      adjustInventoryRequestSchema.safeParse({
        type: 'restock',
        quantityDelta: -5,
        reason: 'Negative restock invalid',
      }).success,
      false
    );
    assert.equal(
      adjustInventoryRequestSchema.safeParse({
        type: 'damage_writeoff',
        quantityDelta: 5,
        reason: 'Positive writeoff invalid',
      }).success,
      false
    );
    assert.equal(
      adjustInventoryRequestSchema.safeParse({
        type: 'manual_adjustment',
        quantityDelta: 0,
        reason: 'Zero delta invalid',
      }).success,
      false
    );
  });

  it('preserves partial product updates without Zod v4 default clobbering and rejects inverted price bounds', () => {
    const partial = updateProductRequestSchema.parse({ name: 'Renamed Board' });
    assert.deepEqual(partial, { name: 'Renamed Board' });
    assert.equal(updateProductRequestSchema.safeParse({}).success, false);

    assert.equal(
      listProductsQuerySchema.safeParse({ minPrice: 60000, maxPrice: 40000 })
        .success,
      false
    );
    assert.equal(
      listProductsQuerySchema.safeParse({ minPrice: 40000, maxPrice: 60000 })
        .success,
      true
    );
  });
});
