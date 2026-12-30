import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose, { type Connection } from 'mongoose';
import { API_ERROR_CODES, PERMISSIONS } from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger, type AppLogger } from '../src/logger/logger.js';
import { getInventoryMovementModel } from '../src/modules/inventory/inventory-movement.model.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import { seedInitialAdmin } from '../src/seeds/admin.seed.js';
import { signAccessToken, createJwtConfigFromEnv } from '../src/utils/jwt.js';

describe('Phase 2 Catalog, Variants & Concurrency-Safe Inventory (MongoDB Replica Set integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let studentToken: string;
  const dbName = `rp_test_phase2_${Date.now()}`;

  before(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: 'phase2-integration-test-jwt-secret-at-least-32-chars',
      SEED_ADMIN_ENABLED: 'true',
      SEED_ADMIN_EMAIL: 'admin@robotics.test',
      SEED_ADMIN_PASSWORD: 'AdminPassword123!',
    });

    logger = createLogger(env);
    await connectDatabase({ uri: env.mongodbUri, logger });
    connection = mongoose.connection;

    const seedRes = await seedInitialAdmin(
      {
        confirm: true,
        email: 'admin@robotics.test',
        password: 'AdminPassword123!',
        firstName: 'Admin',
        lastName: 'P2',
      },
      { connection, logger }
    );

    const UserModel = getUserModel(connection);
    const student = await UserModel.create({
      email: 'student@robotics.test',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
      firstName: 'Salma',
      lastName: 'Ali',
      roles: ['student', 'customer'],
      preferredLanguage: 'ar',
      status: 'active',
      isEmailVerified: true,
      tokenVersion: 0,
      addresses: [],
      deletedAt: null,
    });

    const jwtConfig = createJwtConfigFromEnv(env);
    const adminSigned = await signAccessToken(
      {
        sub: seedRes.adminUserId,
        roles: ['admin'],
        tokenVersion: 0,
      },
      jwtConfig
    );
    adminToken = adminSigned.accessToken;

    const studentSigned = await signAccessToken(
      {
        sub: student._id.toString(),
        roles: ['student', 'customer'],
        tokenVersion: 0,
      },
      jwtConfig
    );
    studentToken = studentSigned.accessToken;

    const app = createApp({ env, logger, connection });
    server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind server');
    }
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (connection) {
      await connection.dropDatabase();
      await disconnectDatabase(logger);
    }
  });

  it('enforces RBAC, category tree cycles & delete protection, faceted product search, costPrice stripping, and zero-negative-stock concurrent adjustments', async () => {
    // 1. Non-admin cannot create category (403)
    const forbiddenRes = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`,
      },
      body: JSON.stringify({
        type: 'product',
        name: 'Microcontrollers',
        slug: 'microcontrollers',
      }),
    });
    assert.equal(forbiddenRes.status, 403);

    // 2. Admin creates parent + child categories
    const parentRes = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        type: 'product',
        name: 'Microcontrollers',
        nameAr: 'المتحكمات الدقيقة',
        slug: 'microcontrollers',
      }),
    });
    assert.equal(parentRes.status, 201);
    const parentCat = ((await parentRes.json()) as { data: { id: string } }).data;

    const childRes = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        type: 'product',
        name: 'ESP32 Boards',
        nameAr: 'لوحات ESP32',
        slug: 'esp32-boards',
        parentId: parentCat.id,
      }),
    });
    assert.equal(childRes.status, 201);
    const childCat = ((await childRes.json()) as { data: { id: string; ancestors: string[] } }).data;
    assert.deepEqual(childCat.ancestors, [parentCat.id]);

    // Cycle protection: parent cannot be moved under its own child
    const cycleRes = await fetch(`${baseUrl}/api/v1/categories/${parentCat.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ parentId: childCat.id }),
    });
    assert.equal(cycleRes.status, 422);

    // 3. Admin creates product + variant with costPrice & initial stock = 5
    const prodRes = await fetch(`${baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'ESP32-S3 DevKitC',
        nameAr: 'لوحة تطوير ESP32-S3',
        slug: 'esp32-s3-devkitc',
        productType: 'physical',
        brand: 'Espressif',
        mpn: 'ESP32-S3-DEVKITC-1',
        categoryId: childCat.id,
        shortDescription: 'Dual-core Wi-Fi & BLE board',
        description: 'Production development kit with 16MB flash.',
        specs: [
          { group: 'MCU', key: 'Voltage', value: '3.3V', unit: 'V' },
          { group: 'Memory', key: 'Flash', value: '16MB' },
        ],
        status: 'active',
        tags: ['esp32', 'wifi', 'ble'],
      }),
    });
    assert.equal(prodRes.status, 201);
    const product = ((await prodRes.json()) as { data: { id: string } }).data;

    // Deleting category referenced by active product must fail with 409
    const delInUseRes = await fetch(`${baseUrl}/api/v1/categories/${childCat.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(delInUseRes.status, 409);

    const varRes = await fetch(`${baseUrl}/api/v1/products/${product.id}/variants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        sku: 'ESP32-S3-16MB-PRE',
        title: '16MB Flash / Pre-soldered',
        attributes: { Flash: '16MB', Headers: 'Pre-soldered' },
        price: 55000,
        compareAtPrice: 62000,
        costPrice: 32000,
        weightGrams: 40,
        initialStock: 5,
        lowStockThreshold: 2,
      }),
    });
    assert.equal(varRes.status, 201);
    const variant = ((await varRes.json()) as {
      data: { id: string; costPrice: number; onHand: number };
    }).data;
    assert.equal(variant.costPrice, 32000);
    assert.equal(variant.onHand, 5);

    // 4. Public faceted search by parent category + technical spec + inStock strips costPrice
    const searchRes = await fetch(
      `${baseUrl}/api/v1/products?categorySlug=microcontrollers&specKey=Flash&specValue=16MB&inStock=true`
    );
    assert.equal(searchRes.status, 200);
    const searchJson = (await searchRes.json()) as {
      data: Array<{
        slug: string;
        minPrice: number;
        variants: Array<Record<string, unknown>>;
      }>;
    };
    assert.equal(searchJson.data.length, 1);
    assert.equal(searchJson.data[0]?.slug, 'esp32-s3-devkitc');
    assert.equal(searchJson.data[0]?.minPrice, 55000);
    assert.equal('costPrice' in (searchJson.data[0]?.variants[0] ?? {}), false);
    assert.equal('onHand' in (searchJson.data[0]?.variants[0] ?? {}), false);

    // 5. Concurrent negative stock adjustments: 5 units onHand, fire 4 concurrent -2 write-offs -> max 2 succeed, zero negative stock!
    const concurrentAdjustments = await Promise.all(
      Array.from({ length: 4 }, (_, idx) =>
        fetch(`${baseUrl}/api/v1/inventory/${variant.id}/adjust`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            type: 'damage_writeoff',
            quantityDelta: -2,
            reason: `Concurrent damage batch #${idx + 1}`,
          }),
        })
      )
    );

    const statuses = concurrentAdjustments.map((r) => r.status);
    const successes = statuses.filter((s) => s === 200).length;
    const conflicts = statuses.filter((s) => s === 409).length;
    assert.equal(successes, 2);
    assert.equal(conflicts, 2);

    // Verify final stock is exactly 1 (>= 0) and movement ledger is immutable
    const invRes = await fetch(
      `${baseUrl}/api/v1/inventory?productId=${product.id}`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(invRes.status, 200);
    const invJson = (await invRes.json()) as {
      data: Array<{ onHand: number; available: number }>;
    };
    assert.equal(invJson.data[0]?.onHand, 1);
    assert.equal(invJson.data[0]?.available, 1);

    const movRes = await fetch(
      `${baseUrl}/api/v1/inventory/${variant.id}/movements`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(movRes.status, 200);
    const movJson = (await movRes.json()) as { data: unknown[] };
    assert.equal(movJson.data.length, 3); // 1 initial restock + 2 succeeded write-offs

    const MovementModel = getInventoryMovementModel(connection);
    await assert.rejects(() =>
      MovementModel.updateMany({}, { $set: { reason: 'tampered' } }).exec()
    );
    assert.ok(API_ERROR_CODES.INSUFFICIENT_STOCK);
    assert.ok(PERMISSIONS.INVENTORY_ADJUST);
  });
});

// Keep mongoose imported cleanly for type safety across test runners
void mongoose;
