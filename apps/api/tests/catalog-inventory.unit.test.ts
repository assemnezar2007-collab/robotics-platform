import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { Types } from 'mongoose';
import { PERMISSIONS, type Permission } from '@robotics-platform/shared';
import { createErrorHandler } from '../src/middleware/error-handler.middleware.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger } from '../src/logger/logger.js';
import {
  buildCategoryTree,
  toCategoryDetailDto,
} from '../src/modules/categories/category.dto.js';
import type { CategoryRecord } from '../src/modules/categories/category.model.js';
import { getInventoryMovementModel } from '../src/modules/inventory/inventory-movement.model.js';
import { computePublicAvailability } from '../src/modules/inventory/inventory.service.js';
import { createStorageRouter } from '../src/modules/storage/storage.routes.js';
import {
  toAdminVariantDto,
  toPublicVariantDto,
} from '../src/modules/variants/variant.dto.js';
import type { ProductVariantRecord } from '../src/modules/variants/product-variant.model.js';
import {
  LocalStorageProvider,
  S3StorageProvider,
  assertSafeStorageKey,
} from '../src/providers/storage/index.js';

describe('Phase 2 Storage Provider & Catalog DTOs (unit)', () => {
  let tempRoot: string;
  let storageProvider: LocalStorageProvider;
  let server: http.Server;
  let baseUrl: string;
  let activePermissions: Permission[] = [PERMISSIONS.PRODUCTS_MANAGE_ANY];

  before(async () => {
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'rp-storage-test-'));
    storageProvider = new LocalStorageProvider({
      rootDir: tempRoot,
      signingSecret: 'unit-test-storage-signing-secret-min-32-chars',
    });

    const env = parseEnv({ NODE_ENV: 'test' });
    const logger = createLogger(env);

    const app = express();
    app.use(express.json());
    app.use(
      '/api/v1/storage',
      createStorageRouter({
        storageProvider,
        authenticate: (req, _res, next) => {
          req.auth = {
            userId: new Types.ObjectId().toString(),
            roles: activePermissions.includes(PERMISSIONS.PRODUCTS_MANAGE_ANY)
              ? ['admin']
              : ['instructor'],
            permissions: [...activePermissions],
            tokenVersion: 0,
            jti: 'unit-test-jti',
          };
          next();
        },
      })
    );
    app.use(createErrorHandler(env, logger));

    server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind test HTTP server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('rejects path-traversal storage keys and fails closed when S3 credentials are absent', async () => {
    assert.throws(() => assertSafeStorageKey('../etc/passwd'));
    assert.throws(() => assertSafeStorageKey('products/../../secret.env'));
    assert.throws(() => assertSafeStorageKey('a//b.png'));
    assert.equal(
      assertSafeStorageKey('/products/images/esp32.png'),
      'products/images/esp32.png'
    );

    const unconfiguredS3 = new S3StorageProvider({});
    await assert.rejects(() =>
      unconfiguredS3.createSignedUploadUrl({
        storageKey: 'products/images/test.png',
        mimeType: 'image/png',
        sizeBytes: 1024,
        visibility: 'public',
      })
    );
  });

  it('issues short-lived signed upload/download URLs, enforces private publicUrl === null, and serves roundtrip bytes safely', async () => {
    // 1. Public product datasheet upload intent via HTTP endpoint
    const intentRes = await fetch(`${baseUrl}/api/v1/storage/upload-intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        purpose: 'product_datasheet',
        fileName: 'ESP32-S3 Datasheet.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 4096,
      }),
    });
    assert.equal(intentRes.status, 201);
    const intentJson = (await intentRes.json()) as {
      data: { uploadUrl: string; publicUrl: string | null; storageKey: string };
    };
    assert.ok(intentJson.data.publicUrl);

    const pdfBytes = Buffer.from('%PDF-1.7 mock datasheet payload', 'utf8');
    const putRes = await fetch(`${baseUrl}${intentJson.data.uploadUrl}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: pdfBytes,
    });
    assert.equal(putRes.status, 200);

    const pubRes = await fetch(`${baseUrl}${intentJson.data.publicUrl}`);
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(pubRes.headers.get('content-type'), 'application/pdf');
    const fetchedBuf = Buffer.from(await pubRes.arrayBuffer());
    assert.deepEqual(fetchedBuf, pdfBytes);

    // Reject spoofed magic bytes on PDF upload
    const badMagicRes = await fetch(`${baseUrl}${intentJson.data.uploadUrl}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: Buffer.from('NOT-A-PDF-HEADER', 'utf8'),
    });
    assert.equal(badMagicRes.status, 400);

    // Enforce per-purpose RBAC: instructor cannot mint product_image upload intent
    activePermissions = [PERMISSIONS.COURSES_CREATE];
    const forbiddenPurposeRes = await fetch(
      `${baseUrl}/api/v1/storage/upload-intent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          purpose: 'product_image',
          fileName: 'board.png',
          mimeType: 'image/png',
          sizeBytes: 1024,
        }),
      }
    );
    assert.equal(forbiddenPurposeRes.status, 403);
    activePermissions = [PERMISSIONS.PRODUCTS_MANAGE_ANY];

    // Enforce InventoryMovement bulkWrite immutability guard
    const MovementModel = getInventoryMovementModel();
    await assert.rejects(() =>
      MovementModel.bulkWrite([
        { updateOne: { filter: {}, update: { $set: { reason: 'tampered' } } } },
      ])
    );

    // 2. Private object strictly omits publicUrl and downloads with attachment header
    const privateIntent = await storageProvider.createSignedUploadUrl({
      storageKey: 'receipts/order-123/proof.png',
      mimeType: 'image/png',
      sizeBytes: 1024,
      visibility: 'private',
    });
    assert.equal(privateIntent.publicUrl, null);
    await storageProvider.writeObject(
      privateIntent.storageKey,
      'private',
      Buffer.from('png-binary')
    );

    const dl = await storageProvider.createSignedDownloadUrl({
      storageKey: privateIntent.storageKey,
      fileName: 'receipt.png',
    });
    const dlRes = await fetch(`${baseUrl}${dl.downloadUrl}`);
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.match(
      dlRes.headers.get('content-disposition') ?? '',
      /attachment; filename="receipt\.png"/
    );
  });

  it('builds hierarchical category trees and breadcrumb details cleanly', () => {
    const now = new Date('2026-12-28T10:00:00.000Z');
    const rootId = new Types.ObjectId();
    const childId = new Types.ObjectId();

    const rootRec: CategoryRecord = {
      _id: rootId,
      type: 'product',
      name: 'Microcontrollers',
      nameAr: 'المتحكمات الدقيقة',
      slug: 'microcontrollers',
      description: null,
      descriptionAr: null,
      iconUrl: null,
      parentId: null,
      ancestors: [],
      sortOrder: 1,
      isActive: true,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const childRec: CategoryRecord = {
      _id: childId,
      type: 'product',
      name: 'ESP32',
      nameAr: 'شرائح ESP32',
      slug: 'esp32',
      description: null,
      descriptionAr: null,
      iconUrl: null,
      parentId: rootId,
      ancestors: [rootId],
      sortOrder: 0,
      isActive: true,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const detail = toCategoryDetailDto(childRec, [rootRec]);
    assert.equal(detail.breadcrumbs.length, 1);
    assert.equal(detail.breadcrumbs[0]?.slug, 'microcontrollers');

    const tree = buildCategoryTree([
      {
        id: rootId.toString(),
        type: 'product',
        name: 'Microcontrollers',
        nameAr: 'المتحكمات الدقيقة',
        slug: 'microcontrollers',
        description: null,
        descriptionAr: null,
        iconUrl: null,
        parentId: null,
        ancestors: [],
        sortOrder: 1,
        isActive: true,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
      {
        id: childId.toString(),
        type: 'product',
        name: 'ESP32',
        nameAr: 'شرائح ESP32',
        slug: 'esp32',
        description: null,
        descriptionAr: null,
        iconUrl: null,
        parentId: rootId.toString(),
        ancestors: [rootId.toString()],
        sortOrder: 0,
        isActive: true,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      },
    ]);

    assert.equal(tree.length, 1);
    assert.equal(tree[0]?.children.length, 1);
    assert.equal(tree[0]?.children[0]?.slug, 'esp32');
  });

  it('strictly strips costPrice and raw warehouse counts from public variant DTOs while preserving them for admins', () => {
    const now = new Date('2026-12-28T10:00:00.000Z');
    const variantRec: ProductVariantRecord = {
      _id: new Types.ObjectId(),
      productId: new Types.ObjectId(),
      sku: 'ESP32-S3-16MB',
      barcode: null,
      title: '16MB Pre-soldered',
      attributes: { Flash: '16MB', Headers: 'Pre-soldered' },
      price: 55000,
      compareAtPrice: 60000,
      costPrice: 31000,
      weightGrams: 35,
      dimensionsCm: null,
      imageUrl: null,
      isDefault: true,
      isActive: true,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    const inv = {
      variantId: variantRec._id.toString(),
      productId: variantRec.productId.toString(),
      sku: variantRec.sku,
      onHand: 10,
      reserved: 7,
      lowStockThreshold: 5,
      warehouseLocation: 'A-12',
      allowBackorder: false,
      isActive: true,
    };

    const pub = toPublicVariantDto(variantRec, inv);
    assert.equal(pub.availability, 'low_stock');
    assert.equal(pub.inStock, true);
    assert.equal('costPrice' in pub, false);
    assert.equal('onHand' in pub, false);
    assert.equal('reserved' in pub, false);

    const admin = toAdminVariantDto(variantRec, inv);
    assert.equal(admin.costPrice, 31000);
    assert.equal(admin.onHand, 10);
    assert.equal(admin.reserved, 7);
    assert.equal(admin.available, 3);

    assert.deepEqual(
      computePublicAvailability({
        onHand: 2,
        reserved: 2,
        lowStockThreshold: 5,
        allowBackorder: false,
      }),
      { availability: 'out_of_stock', inStock: false }
    );
    assert.deepEqual(
      computePublicAvailability({
        onHand: 2,
        reserved: 2,
        lowStockThreshold: 5,
        allowBackorder: true,
      }),
      { availability: 'low_stock', inStock: true }
    );
  });
});
