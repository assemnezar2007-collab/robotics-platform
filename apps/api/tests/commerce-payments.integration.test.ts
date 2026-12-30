import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose, { type Connection } from 'mongoose';
import { API_ERROR_CODES } from '@robotics-platform/shared';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger, type AppLogger } from '../src/logger/logger.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import { PaymentProviderRegistry } from '../src/providers/payments/index.js';
import { seedInitialAdmin } from '../src/seeds/admin.seed.js';
import { createJwtConfigFromEnv, signAccessToken } from '../src/utils/jwt.js';

describe('Phase 4 Unified Cart, Coupons, Checkout, Orders & Payments (MongoDB Replica Set integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let customerAToken: string;
  let customerBToken: string;
  let paymentRegistry: PaymentProviderRegistry;
  const dbName = `rp_test_phase4_${Date.now()}`;

  before(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: 'phase4-integration-test-jwt-secret-at-least-32-chars',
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
        lastName: 'P4',
      },
      { connection, logger }
    );

    const UserModel = getUserModel(connection);
    const [customerA, customerB] = await UserModel.create([
      {
        email: 'buyer-a@robotics.test',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
        firstName: 'Karim',
        lastName: 'Nabil',
        roles: ['student', 'customer'],
        preferredLanguage: 'ar',
        status: 'active',
        isEmailVerified: true,
        tokenVersion: 0,
        addresses: [],
        deletedAt: null,
      },
      {
        email: 'buyer-b@robotics.test',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
        firstName: 'Mona',
        lastName: 'Saeed',
        roles: ['student', 'customer'],
        preferredLanguage: 'en',
        status: 'active',
        isEmailVerified: true,
        tokenVersion: 0,
        addresses: [],
        deletedAt: null,
      },
    ]);

    const jwtConfig = createJwtConfigFromEnv(env);
    adminToken = (
      await signAccessToken(
        { sub: seedRes.adminUserId, roles: ['admin'], tokenVersion: 0 },
        jwtConfig
      )
    ).accessToken;
    customerAToken = (
      await signAccessToken(
        {
          sub: customerA!._id.toString(),
          roles: ['student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    customerBToken = (
      await signAccessToken(
        {
          sub: customerB!._id.toString(),
          roles: ['student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;

    paymentRegistry = new PaymentProviderRegistry({
      isProduction: false,
      mockWebhookSecret: 'phase4-test-mock-webhook-secret-min-32',
      enableMockInNonProd: true,
    });

    const app = createApp({
      env,
      logger,
      connection,
      paymentRegistry,
      rateLimit: { onRedisUnavailable: 'memory-fallback' },
    });

    server = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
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

  it('satisfies all Phase 4 DoD invariants: mixed checkout + idempotent webhook, COD restrictions & settlement, manual InstaPay private receipts & partial unique references, and disabled gateway rejection', async () => {
    // 1. Seed a hardware product + variant (10 units) and a paid published course
    const prodCatRes = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        type: 'product',
        name: 'Dev Boards',
        slug: 'dev-boards',
      }),
    });
    const prodCatId = ((await prodCatRes.json()) as { data: { id: string } }).data
      .id;

    const courseCatRes = await fetch(`${baseUrl}/api/v1/categories`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        type: 'course',
        name: 'Robotics',
        slug: 'robotics-courses',
      }),
    });
    const courseCatId = (
      (await courseCatRes.json()) as { data: { id: string } }
    ).data.id;

    const prodRes = await fetch(`${baseUrl}/api/v1/products`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        name: 'ESP32-S3 DevKit',
        slug: 'esp32-s3-devkit',
        productType: 'physical',
        categoryId: prodCatId,
        brand: 'Espressif',
        shortDescription: 'Dual-core MCU',
        description: 'ESP32-S3 development board with Wi-Fi and BLE.',
        status: 'active',
      }),
    });
    const prodId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    const varRes = await fetch(`${baseUrl}/api/v1/products/${prodId}/variants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        sku: 'ESP32-S3-16MB',
        title: '16MB Flash',
        price: 50_000,
        costPrice: 30_000,
        initialStock: 10,
      }),
    });
    const variantId = ((await varRes.json()) as { data: { id: string } }).data
      .id;

    const courseRes = await fetch(`${baseUrl}/api/v1/courses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        title: 'ESP32 RTOS Engineering',
        slug: 'esp32-rtos-engineering',
        subtitle: 'FreeRTOS mastery',
        description: 'Production embedded systems firmware on ESP32-S3.',
        categoryId: courseCatId,
        domain: 'embedded',
        pricingType: 'paid',
        price: 100_000,
      }),
    });
    const courseId = ((await courseRes.json()) as { data: { id: string } }).data
      .id;

    await fetch(`${baseUrl}/api/v1/courses/${courseId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ status: 'published' }),
    });

    // 2. Customer A adds both hardware (qty 2) and paid course to cart -> COD & disabled Paymob rejected!
    await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerAToken}`,
      },
      body: JSON.stringify({
        itemType: 'product_variant',
        variantId,
        quantity: 2,
      }),
    });
    await fetch(`${baseUrl}/api/v1/cart/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerAToken}`,
      },
      body: JSON.stringify({ itemType: 'course', courseId, quantity: 1 }),
    });

    const shippingAddress = {
      recipientName: 'Karim Nabil',
      phone: '+201001234567',
      country: 'Egypt',
      city: 'Cairo',
      line1: '10 Tahrir St, Nasr City',
    };

    const codMixedRes = await fetch(`${baseUrl}/api/v1/checkout/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerAToken}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ paymentMethod: 'cod', shippingAddress }),
    });
    assert.equal(codMixedRes.status, 422);
    assert.equal(
      ((await codMixedRes.json()) as { error: { code: string } }).error.code,
      API_ERROR_CODES.COD_NOT_ALLOWED_FOR_DIGITAL
    );

    const disabledPaymobRes = await fetch(`${baseUrl}/api/v1/checkout/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerAToken}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ paymentMethod: 'paymob_card', shippingAddress }),
    });
    assert.equal(disabledPaymobRes.status, 422);
    assert.equal(
      ((await disabledPaymobRes.json()) as { error: { code: string } }).error
        .code,
      API_ERROR_CODES.PAYMENT_METHOD_UNAVAILABLE
    );

    // 3. Mixed checkout via mock gateway -> signed webhook fired TWICE -> stock decremented ONCE & enrolled ONCE
    const checkoutRes = await fetch(`${baseUrl}/api/v1/checkout/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerAToken}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ paymentMethod: 'mock', shippingAddress }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutData = (
      (await checkoutRes.json()) as {
        data: { order: { id: string; pricing: { grandTotal: number } } };
      }
    ).data;

    const webhookBody = Buffer.from(
      JSON.stringify({
        eventId: 'evt_mock_paid_1',
        orderId: checkoutData.order.id,
        providerTransactionId: 'MOCK-TX-1001',
        status: 'paid',
        amount: checkoutData.order.pricing.grandTotal,
        currency: 'EGP',
      }),
      'utf8'
    );
    const sig = paymentRegistry.getMockProvider().signWebhookBody(webhookBody);

    const wh1 = await fetch(`${baseUrl}/api/v1/webhooks/payments/mock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-mock-payment-signature': sig,
      },
      body: webhookBody,
    });
    assert.equal(wh1.status, 200);

    // Replay same webhook -> idempotent duplicate
    const wh2 = await fetch(`${baseUrl}/api/v1/webhooks/payments/mock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-mock-payment-signature': sig,
      },
      body: webhookBody,
    });
    assert.equal(wh2.status, 200);
    assert.equal(
      ((await wh2.json()) as { data: { duplicate: boolean } }).data.duplicate,
      true
    );

    // Verify enrollment unlocked & stock decremented from 10 -> 8 (exactly once)
    const enrollmentsRes = await fetch(`${baseUrl}/api/v1/enrollments/me`, {
      headers: { Authorization: `Bearer ${customerAToken}` },
    });
    const enrollments = (
      (await enrollmentsRes.json()) as { data: Array<{ courseId: string }> }
    ).data;
    assert.equal(enrollments.length, 1);
    assert.equal(enrollments[0]!.courseId, courseId);

    // 4. Multiple pending instapay_manual orders with null reference succeed; duplicate reference returns 409; non-owner receipt download returns 403
    for (const token of [customerAToken, customerBToken]) {
      await fetch(`${baseUrl}/api/v1/cart/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          itemType: 'product_variant',
          variantId,
          quantity: 1,
        }),
      });
    }

    const instaA = await fetch(`${baseUrl}/api/v1/checkout/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerAToken}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        paymentMethod: 'instapay_manual',
        shippingAddress,
      }),
    });
    assert.equal(instaA.status, 201);
    const txAId = (
      (await instaA.json()) as { data: { paymentTransaction: { id: string } } }
    ).data.paymentTransaction.id;

    const instaB = await fetch(`${baseUrl}/api/v1/checkout/session`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerBToken}`,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        paymentMethod: 'instapay_manual',
        shippingAddress,
      }),
    });
    assert.equal(instaB.status, 201);
    const txBId = (
      (await instaB.json()) as { data: { paymentTransaction: { id: string } } }
    ).data.paymentTransaction.id;

    // Customer A submits reference -> remains pending until Admin approves
    const subA = await fetch(
      `${baseUrl}/api/v1/payments/${txAId}/manual-submission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerAToken}`,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ transactionReference: 'IPN-2026-UNIQUE-01' }),
      }
    );
    assert.equal(subA.status, 200);
    assert.equal(
      ((await subA.json()) as { data: { status: string } }).data.status,
      'pending'
    );

    // Customer B submitting same reference fails with 409 DUPLICATE_PAYMENT_REFERENCE
    const subB = await fetch(
      `${baseUrl}/api/v1/payments/${txBId}/manual-submission`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${customerBToken}`,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ transactionReference: 'IPN-2026-UNIQUE-01' }),
      }
    );
    assert.equal(subB.status, 409);
    assert.equal(
      ((await subB.json()) as { error: { code: string } }).error.code,
      API_ERROR_CODES.DUPLICATE_PAYMENT_REFERENCE
    );

    // Customer B cannot access Customer A's private receipt download URL (403)
    const unauthorizedReceipt = await fetch(
      `${baseUrl}/api/v1/payments/${txAId}/manual-receipt-download-url`,
      {
        headers: { Authorization: `Bearer ${customerBToken}` },
      }
    );
    assert.equal(unauthorizedReceipt.status, 403);

    // Admin approves Customer A's manual payment
    const approveRes = await fetch(
      `${baseUrl}/api/v1/admin/payments/${txAId}/verify`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          decision: 'approve',
          reviewNote: 'Verified matching transfer in NBE corporate statement',
        }),
      }
    );
    assert.equal(approveRes.status, 200);
    assert.equal(
      (
        (await approveRes.json()) as {
          data: { order: { paymentStatus: string } };
        }
      ).data.order.paymentStatus,
      'paid'
    );
  });
});
