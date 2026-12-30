import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose, { type Connection } from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger, type AppLogger } from '../src/logger/logger.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import type {
  EmailMessage,
  IEmailProvider,
} from '../src/providers/email/email.interface.js';
import { seedInitialAdmin } from '../src/seeds/admin.seed.js';
import { createJwtConfigFromEnv, signAccessToken } from '../src/utils/jwt.js';

describe('Phase 6 Fulfillment, Shipping Emails, Refunds, PDF Invoices & Coupon Analytics (MongoDB Replica Set integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let buyerToken: string;
  let otherBuyerToken: string;
  const sentEmails: EmailMessage[] = [];
  const dbName = `rp_test_phase6_${Date.now()}`;

  const mockEmailProvider: IEmailProvider = {
    async send(message) {
      sentEmails.push(message);
      return { sent: true, messageId: `mock-${sentEmails.length}` };
    },
  };

  before(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: 'phase6-integration-test-jwt-secret-at-least-32-chars',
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
        lastName: 'P6',
      },
      { connection, logger }
    );

    const UserModel = getUserModel(connection);
    const [buyer, otherBuyer] = await UserModel.create([
      {
        email: 'buyer-p6@robotics.test',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
        firstName: 'Hossam',
        lastName: 'Tarek',
        roles: ['student', 'customer'],
        preferredLanguage: 'en',
        status: 'active',
        isEmailVerified: true,
        tokenVersion: 0,
        addresses: [],
        deletedAt: null,
      },
      {
        email: 'other-p6@robotics.test',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
        firstName: 'Mona',
        lastName: 'Nabil',
        roles: ['student', 'customer'],
        preferredLanguage: 'ar',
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
    buyerToken = (
      await signAccessToken(
        {
          sub: buyer!._id.toString(),
          roles: ['student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    otherBuyerToken = (
      await signAccessToken(
        {
          sub: otherBuyer!._id.toString(),
          roles: ['student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;

    const app = createApp({
      env,
      logger,
      connection,
      emailProvider: mockEmailProvider,
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (connection?.db) {
      await connection.db.dropDatabase();
    }
    await disconnectDatabase(logger);
  });

  async function api(
    method: string,
    path: string,
    token?: string,
    body?: unknown,
    extraHeaders?: Record<string, string>
  ) {
    const res = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(extraHeaders ?? {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json()) as {
      success: boolean;
      data?: Record<string, unknown>;
      error?: { code?: string; message?: string };
    };
    return { status: res.status, json };
  }

  it('orchestrates shipping email, PDF invoice ABAC, partial/full refund with restock + enrollment revocation, and coupon analytics', async () => {
    // 1. Create product + variant + coupon
    const catRes = await api('POST', '/categories', adminToken, {
      name: 'Microcontrollers',
      slug: 'microcontrollers-p6',
      type: 'product',
    });
    assert.equal(catRes.status, 201);
    const categoryId = String(catRes.json.data?.id);

    const prodRes = await api('POST', '/products', adminToken, {
      name: 'ESP32-S3 Robotics Board',
      slug: 'esp32-s3-robotics-board',
      brand: 'Espressif',
      categoryId,
      productType: 'physical',
      status: 'active',
      shortDescription: 'Dual-core MCU board for robotics.',
      description: 'ESP32-S3 board with motor header pins.',
    });
    assert.equal(prodRes.status, 201);
    const productId = String(prodRes.json.data?.id);

    const varRes = await api(
      'POST',
      `/products/${productId}/variants`,
      adminToken,
      {
        title: 'Standard',
        sku: 'ESP32-S3-P6',
        price: 50_000,
        costPrice: 30_000,
        initialStock: 10,
      }
    );
    assert.equal(varRes.status, 201);
    const variantId = String(varRes.json.data?.id);

    const couponRes = await api('POST', '/admin/coupons', adminToken, {
      code: 'PHASE6OFF',
      description: 'Phase 6 10% off',
      discountType: 'percentage',
      discountValue: 10,
      minOrderAmount: 10_000,
      scope: 'all',
      maxUsesPerUser: 2,
      isActive: true,
    });
    assert.equal(couponRes.status, 201);

    // 2. Add to cart, apply coupon, checkout via COD, settle COD once (second returns 409)
    await api('POST', '/cart/items', buyerToken, {
      itemType: 'product_variant',
      variantId,
      quantity: 2,
    });
    await api('POST', '/cart/coupon', buyerToken, { code: 'PHASE6OFF' });

    const checkoutRes = await api(
      'POST',
      '/checkout/session',
      buyerToken,
      {
        paymentMethod: 'cod',
        shippingAddress: {
          recipientName: 'Hossam Tarek',
          phone: '+201001234567',
          country: 'Egypt',
          city: 'Cairo',
          line1: '10 Maadi St',
        },
      },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    assert.equal(checkoutRes.status, 201);
    const order = checkoutRes.json.data?.order as {
      id: string;
      pricing: { grandTotal: number };
    };
    const orderId = order.id;

    // Settle COD
    const codKey1 = crypto.randomUUID();
    const settle1 = await api(
      'POST',
      `/admin/orders/${orderId}/cod-collect`,
      adminToken,
      { collectedAmount: order.pricing.grandTotal, note: 'Courier cash received' },
      { 'Idempotency-Key': codKey1 }
    );
    assert.equal(settle1.status, 200);

    // Duplicate COD settlement with new key -> 409
    const settle2 = await api(
      'POST',
      `/admin/orders/${orderId}/cod-collect`,
      adminToken,
      { collectedAmount: order.pricing.grandTotal },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    assert.equal(settle2.status, 409);

    // 3. Ship order -> triggers shipping email
    const shipRes = await api(
      'PATCH',
      `/admin/orders/${orderId}/fulfillment`,
      adminToken,
      {
        fulfillmentStatus: 'shipped',
        carrier: 'Aramex',
        trackingNumber: 'ARX-6001',
      }
    );
    assert.equal(shipRes.status, 200);
    assert.ok(
      sentEmails.some(
        (m) => m.to === 'buyer-p6@robotics.test' && m.text.includes('ARX-6001')
      )
    );

    // 4. PDF Invoice download: Owner & Admin succeed (%PDF-1.4), other buyer gets 403
    const ownerPdfRes = await fetch(
      `${baseUrl}/api/v1/orders/${orderId}/invoice`,
      { headers: { Authorization: `Bearer ${buyerToken}` } }
    );
    assert.equal(ownerPdfRes.status, 200);
    assert.equal(ownerPdfRes.headers.get('content-type'), 'application/pdf');
    const pdfBuf = Buffer.from(await ownerPdfRes.arrayBuffer());
    assert.ok(pdfBuf.toString('utf8').startsWith('%PDF-1.4\n'));

    const otherPdfRes = await fetch(
      `${baseUrl}/api/v1/orders/${orderId}/invoice`,
      { headers: { Authorization: `Bearer ${otherBuyerToken}` } }
    );
    assert.equal(otherPdfRes.status, 403);

    // 5. Partial refund + idempotent replay + remaining full refund with restock
    const refundKey1 = crypto.randomUUID();
    const ref1 = await api(
      'POST',
      `/admin/orders/${orderId}/refund`,
      adminToken,
      {
        amount: 20_000,
        reason: 'Partial shipping rebate',
        restockPhysicalItems: false,
      },
      { 'Idempotency-Key': refundKey1 }
    );
    assert.equal(ref1.status, 200);
    assert.equal(
      (ref1.json.data?.order as { paymentStatus: string }).paymentStatus,
      'partially_refunded'
    );

    // Replay same key -> does not double refund
    const ref1Replay = await api(
      'POST',
      `/admin/orders/${orderId}/refund`,
      adminToken,
      {
        amount: 20_000,
        reason: 'Partial shipping rebate',
        restockPhysicalItems: false,
      },
      { 'Idempotency-Key': refundKey1 }
    );
    assert.equal(ref1Replay.status, 200);
    assert.equal(
      (ref1Replay.json.data?.order as { refundedTotal: number }).refundedTotal,
      20_000
    );

    // Refund remaining balance with restock
    const ref2 = await api(
      'POST',
      `/admin/orders/${orderId}/refund`,
      adminToken,
      {
        reason: 'Full physical return received at warehouse',
        restockPhysicalItems: true,
      },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    assert.equal(ref2.status, 200);
    assert.equal(
      (ref2.json.data?.order as { paymentStatus: string }).paymentStatus,
      'refunded'
    );

    // 6. Verify inventory restock back to 10 & return_restock ledger entry
    const invRes = await api(
      'GET',
      `/inventory/${variantId}/movements`,
      adminToken
    );
    assert.equal(invRes.status, 200);
    const movements = invRes.json.data as unknown as Array<{
      type: string;
      onHandAfter: number;
    }>;
    assert.ok(
      movements.some(
        (m) => m.type === 'return_restock' && m.onHandAfter === 10
      )
    );

    // 7. Coupon analytics accurately reflects real discountApplied, usedCount & uniqueUsers
    const analyticsRes = await api(
      'GET',
      '/admin/coupons/analytics',
      adminToken
    );
    assert.equal(analyticsRes.status, 200);
    const analyticsRows = analyticsRes.json.data as unknown as Array<{
      code: string;
      usedCount: number;
      totalDiscountGranted: number;
      uniqueUsers: number;
    }>;
    const p6Row = analyticsRows.find((r) => r.code === 'PHASE6OFF');
    assert.ok(p6Row);
    assert.equal(p6Row.usedCount, 1);
    assert.equal(p6Row.uniqueUsers, 1);
    assert.ok(p6Row.totalDiscountGranted > 0);
  });

  it('revokes course enrollment and issued certificate atomically when refunding a paid course order', async () => {
    // 1. Create published paid course (1 article lesson)
    const courseCatRes = await api('POST', '/categories', adminToken, {
      name: 'Firmware Courses',
      slug: 'firmware-courses-p6',
      type: 'course',
    });
    assert.equal(courseCatRes.status, 201);
    const courseCatId = String(courseCatRes.json.data?.id);

    const courseRes = await api('POST', '/courses', adminToken, {
      title: 'Paid Refund Course',
      slug: 'paid-refund-course-p6',
      subtitle: 'Paid robotics course for refund revocation verification.',
      categoryId: courseCatId,
      level: 'beginner',
      domain: 'robotics',
      pricingType: 'paid',
      price: 100_000,
      description: 'Full firmware curriculum.',
    });
    assert.equal(courseRes.status, 201);
    const courseId = String(courseRes.json.data?.id);

    const secRes = await api('POST', `/courses/${courseId}/sections`, adminToken, {
      title: 'Module 1',
      isPublished: true,
    });
    assert.equal(secRes.status, 201);
    const sectionId = String(secRes.json.data?.id);

    const lessonRes = await api('POST', `/sections/${sectionId}/lessons`, adminToken, {
      title: 'Intro Article',
      slug: 'intro-article-p6',
      type: 'article',
      articleContent: 'Course overview.',
    });
    assert.equal(lessonRes.status, 201);
    const lessonId = String(lessonRes.json.data?.id);

    const publishRes = await api('PATCH', `/courses/${courseId}/status`, adminToken, {
      status: 'published',
    });
    assert.equal(publishRes.status, 200);

    // 2. Buyer purchases course via manual InstaPay & Admin approves
    await api('POST', '/cart/items', buyerToken, {
      itemType: 'course',
      courseId,
      quantity: 1,
    });
    const coRes = await api(
      'POST',
      '/checkout/session',
      buyerToken,
      { paymentMethod: 'instapay_manual' },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    assert.equal(coRes.status, 201);
    const orderId = String((coRes.json.data?.order as { id: string }).id);
    const txId = String(
      (coRes.json.data?.paymentTransaction as { id: string }).id
    );

    await api(
      'POST',
      `/payments/${txId}/manual-submission`,
      buyerToken,
      { transactionReference: `IP-P6-${Date.now()}` },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    const approveRes = await api(
      'POST',
      `/admin/payments/${txId}/verify`,
      adminToken,
      {
        decision: 'approve',
        reviewNote: 'Verified incoming transfer on bank statement.',
      },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    assert.equal(approveRes.status, 200);

    // 3. Buyer completes lesson & claims certificate
    const progRes = await api('PATCH', `/progress/lessons/${lessonId}`, buyerToken, {
      lastPositionSec: 0,
      watchedPct: 100,
      markCompleted: true,
    });
    assert.equal(progRes.status, 200);
    const claimRes = await api(
      'POST',
      `/courses/${courseId}/certificate/claim`,
      buyerToken
    );
    assert.equal(claimRes.status, 201);
    const certCode = String(claimRes.json.data?.certificateCode);

    // 4. Admin refunds course order with revokeEnrollments & revokeCertificates
    const refRes = await api(
      'POST',
      `/admin/orders/${orderId}/refund`,
      adminToken,
      {
        reason: 'Buyer requested course refund within guarantee window',
        revokeEnrollments: true,
        revokeCertificates: true,
      },
      { 'Idempotency-Key': crypto.randomUUID() }
    );
    assert.equal(refRes.status, 200);
    assert.equal(refRes.json.data?.revokedCertificatesCount, 1);

    // Public certificate verification must immediately reflect revoked status
    const verifyRes = await api('GET', `/certificates/verify/${certCode}`);
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.json.data?.status, 'revoked');
  });
});
