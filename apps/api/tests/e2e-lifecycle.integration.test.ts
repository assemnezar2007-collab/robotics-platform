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

/**
 * Full Phase 8 End-to-End API Lifecycle Integration Test:
 * Catalog + Course -> Guest Cart Merge -> Mixed Checkout -> HMAC Webhook Confirmation
 * -> Student Quiz Pass -> Certificate Claim & Public Verify
 * -> Admin Order Fulfillment & PDF Invoice -> Admin Analytics & CSV Report Export/Download.
 */
describe('Phase 8 Full Platform E2E Lifecycle (MongoDB Replica Set integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let buyerToken: string;
  let webhookSecret: string;
  const sentEmails: EmailMessage[] = [];
  const dbName = `rp_test_phase8_e2e_${Date.now()}`;

  const mockEmailProvider: IEmailProvider = {
    async send(message) {
      sentEmails.push(message);
      return { sent: true, messageId: `e2e-${sentEmails.length}` };
    },
  };

  before(async () => {
    const jwtSecret = 'phase8-e2e-lifecycle-test-jwt-secret-at-least-32-chars';
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: jwtSecret,
    });

    webhookSecret = crypto
      .createHmac('sha256', jwtSecret)
      .update('mock-payment-webhook-v1')
      .digest('hex');

    logger = createLogger(env);
    await connectDatabase({ uri: env.mongodbUri, logger });
    connection = mongoose.connection;

    const seedRes = await seedInitialAdmin(
      {
        confirm: true,
        email: 'admin-e2e@robotics.test',
        password: 'AdminPassword123!',
        firstName: 'Platform',
        lastName: 'Admin',
      },
      { connection, logger }
    );

    const UserModel = getUserModel(connection);
    const buyer = await UserModel.create({
      email: 'learner-e2e@robotics.test',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
      firstName: 'Youssef',
      lastName: 'Kamal',
      roles: ['student', 'customer'],
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      tokenVersion: 0,
      addresses: [],
      deletedAt: null,
    });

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
          sub: buyer._id.toString(),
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
      rateLimit: { limit: 1000 },
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        assert.ok(addr && typeof addr !== 'string');
        baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    await connection.dropDatabase();
    await disconnectDatabase(logger);
  });

  it('executes full Guest -> Cart -> Checkout -> Webhook -> Course -> Quiz -> Certificate -> Admin Fulfillment & Reports journey', async () => {
    const authAdmin = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };
    const authBuyer = {
      Authorization: `Bearer ${buyerToken}`,
      'Content-Type': 'application/json',
    };

    // 1. Seed product & course categories, Hardware Product + Variant (onHand: 10), Paid Course + Section + Quiz Lesson
    const prodCatRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({
        name: 'Embedded Kits',
        nameAr: 'أطقم الأنظمة المدمجة',
        slug: 'embedded-kits-e2e',
        type: 'product',
      }),
    });
    assert.equal(prodCatRes.status, 201);
    const productCategoryId = (
      (await prodCatRes.json()) as { data: { id: string } }
    ).data.id;

    const courseCatRes = await fetch(`${baseUrl}/categories`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({
        name: 'Embedded Courses',
        nameAr: 'كورسات الأنظمة المدمجة',
        slug: 'embedded-courses-e2e',
        type: 'course',
      }),
    });
    assert.equal(courseCatRes.status, 201);
    const courseCategoryId = (
      (await courseCatRes.json()) as { data: { id: string } }
    ).data.id;

    const prodRes = await fetch(`${baseUrl}/products`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({
        name: 'STM32F4 Lab Kit',
        nameAr: 'طقم مختبر STM32F4',
        slug: 'stm32f4-lab-kit-e2e',
        shortDescription: 'STM32F4 robotics development kit.',
        description:
          'Complete STM32F4 robotics development kit for hands-on embedded labs.',
        categoryId: productCategoryId,
        brand: 'STMicroelectronics',
        productType: 'kit',
        status: 'active',
      }),
    });
    assert.equal(prodRes.status, 201);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data
      .id;

    const varRes = await fetch(`${baseUrl}/products/${productId}/variants`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({
        sku: 'KIT-STM32-E2E',
        title: 'Standard Kit',
        price: 120_000,
        costPrice: 70_000,
        initialStock: 10,
        lowStockThreshold: 2,
        isDefault: true,
      }),
    });
    assert.equal(varRes.status, 201);
    const variantId = ((await varRes.json()) as { data: { id: string } }).data
      .id;

    const courseRes = await fetch(`${baseUrl}/courses`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({
        title: 'Embedded Robotics Mastery',
        titleAr: 'إتقان الروبوتات المدمجة',
        slug: 'embedded-robotics-mastery-e2e',
        subtitle: 'Hands-on embedded firmware and control labs',
        description:
          'Comprehensive course covering firmware, sensors, PID control, and certification.',
        categoryId: courseCategoryId,
        domain: 'embedded',
        level: 'intermediate',
        language: 'en',
        pricingType: 'paid',
        price: 80_000,
        completionRules: {
          requireAllQuizzesPass: true,
          requireAllAssignmentsPass: false,
          minVideoWatchPct: 80,
        },
      }),
    });
    assert.equal(courseRes.status, 201);
    const courseId = ((await courseRes.json()) as { data: { id: string } }).data
      .id;

    const secRes = await fetch(`${baseUrl}/courses/${courseId}/sections`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({ title: 'Module 1', isPublished: true }),
    });
    assert.equal(secRes.status, 201);
    const sectionId = ((await secRes.json()) as { data: { id: string } }).data
      .id;

    const lessonRes = await fetch(`${baseUrl}/sections/${sectionId}/lessons`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({
        title: 'Final Knowledge Check',
        slug: 'final-knowledge-check-e2e',
        type: 'quiz',
        isRequiredForCertificate: true,
        isFreePreview: false,
      }),
    });
    assert.equal(lessonRes.status, 201);
    const lessonId = ((await lessonRes.json()) as { data: { id: string } }).data
      .id;

    const quizRes = await fetch(`${baseUrl}/lessons/${lessonId}/quiz`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({
        title: 'Embedded Quiz',
        passingScorePct: 70,
        maxAttempts: 2,
        shuffleQuestions: false,
        showCorrectAnswersAfter: true,
        questions: [
          {
            type: 'single_choice',
            prompt: 'What voltage does STM32F4 GPIO logic operate at?',
            points: 10,
            options: [
              { id: 'a', text: '3.3V', isCorrect: true },
              { id: 'b', text: '12V', isCorrect: false },
            ],
          },
        ],
      }),
    });
    assert.equal(quizRes.status, 201);
    const quizBody = (await quizRes.json()) as {
      data: { id: string; questions: Array<{ id: string }> };
    };
    const quizId = quizBody.data.id;
    const questionId = quizBody.data.questions[0]!.id;

    const pubRes = await fetch(`${baseUrl}/courses/${courseId}/status`, {
      method: 'PATCH',
      headers: authAdmin,
      body: JSON.stringify({ status: 'published' }),
    });
    assert.equal(pubRes.status, 200);

    // 2. Guest adds hardware kit to cart, then Buyer merges guest cart and adds course
    const guestAdd = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        itemType: 'product_variant',
        variantId,
        quantity: 1,
      }),
    });
    assert.equal(guestAdd.status, 200);
    const guestToken = (
      (await guestAdd.json()) as { data: { guestToken: string } }
    ).data.guestToken;

    const mergeRes = await fetch(`${baseUrl}/cart/merge`, {
      method: 'POST',
      headers: authBuyer,
      body: JSON.stringify({ guestToken }),
    });
    assert.equal(mergeRes.status, 200);

    const addCourseRes = await fetch(`${baseUrl}/cart/items`, {
      method: 'POST',
      headers: authBuyer,
      body: JSON.stringify({ itemType: 'course', courseId, quantity: 1 }),
    });
    assert.equal(addCourseRes.status, 200);

    // 3. Checkout with mock gateway & verify signed server webhook confirms payment
    const checkoutRes = await fetch(`${baseUrl}/checkout/session`, {
      method: 'POST',
      headers: {
        ...authBuyer,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({
        paymentMethod: 'mock',
        shippingAddress: {
          recipientName: 'Youssef Kamal',
          phone: '+201001234567',
          line1: '10 Tahrir St',
          city: 'Cairo',
          country: 'EG',
        },
      }),
    });
    assert.equal(checkoutRes.status, 201);
    const checkoutBody = (await checkoutRes.json()) as {
      data: {
        order: { id: string; pricing: { grandTotal: number } };
        paymentTransaction: { id: string };
      };
    };
    const orderId = checkoutBody.data.order.id;

    const webhookPayload = JSON.stringify({
      eventId: `evt-e2e-${Date.now()}`,
      eventType: 'payment.succeeded',
      orderId,
      paymentTransactionId: checkoutBody.data.paymentTransaction.id,
      providerTransactionId: `mock-tx-e2e-${Date.now()}`,
      status: 'paid',
      amount: checkoutBody.data.order.pricing.grandTotal,
      currency: 'EGP',
    });
    const sig = crypto
      .createHmac('sha256', webhookSecret)
      .update(webhookPayload)
      .digest('hex');

    const whRes = await fetch(`${baseUrl}/webhooks/payments/mock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-mock-payment-signature': sig,
      },
      body: webhookPayload,
    });
    assert.equal(whRes.status, 200);

    // 4. Enrolled student takes & passes Quiz -> Claims Certificate -> Public Verify
    const startAttempt = await fetch(`${baseUrl}/quizzes/${quizId}/attempts`, {
      method: 'POST',
      headers: authBuyer,
      body: JSON.stringify({}),
    });
    assert.equal(startAttempt.status, 201);
    const attemptId = (
      (await startAttempt.json()) as { data: { id: string } }
    ).data.id;

    const submitAttempt = await fetch(
      `${baseUrl}/quiz-attempts/${attemptId}/submit`,
      {
        method: 'POST',
        headers: authBuyer,
        body: JSON.stringify({
          answers: [{ questionId, selectedOptionIds: ['a'] }],
        }),
      }
    );
    assert.equal(submitAttempt.status, 200);
    const graded = (await submitAttempt.json()) as {
      data: { passed: boolean };
    };
    assert.equal(graded.data.passed, true);

    const claimCert = await fetch(
      `${baseUrl}/courses/${courseId}/certificate/claim`,
      { method: 'POST', headers: authBuyer }
    );
    assert.equal(claimCert.status, 201);
    const certCode = (
      (await claimCert.json()) as { data: { certificateCode: string } }
    ).data.certificateCode;

    const verifyCert = await fetch(
      `${baseUrl}/certificates/verify/${encodeURIComponent(certCode)}`
    );
    assert.equal(verifyCert.status, 200);
    const verifyBody = (await verifyCert.json()) as {
      data: { status: string };
    };
    assert.equal(verifyBody.data.status, 'valid');

    // 5. Admin ships physical kit, downloads PDF invoice, verifies Analytics & CSV Report Export/Download
    const shipRes = await fetch(
      `${baseUrl}/admin/orders/${orderId}/fulfillment`,
      {
        method: 'PATCH',
        headers: authAdmin,
        body: JSON.stringify({
          fulfillmentStatus: 'shipped',
          carrier: 'Bosta',
          trackingNumber: 'BST-E2E-9001',
        }),
      }
    );
    assert.equal(shipRes.status, 200);
    const shipData = await shipRes.json();
    assert.ok(
      sentEmails.some((m) => m.html.includes('BST-E2E-9001')),
      `Expected shipping email with BST-E2E-9001, got sentEmails=${JSON.stringify(sentEmails)} shipData=${JSON.stringify(shipData)}`
    );

    const invoiceRes = await fetch(`${baseUrl}/orders/${orderId}/invoice`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    assert.equal(invoiceRes.status, 200);
    const pdfBuf = Buffer.from(await invoiceRes.arrayBuffer());
    assert.ok(pdfBuf.subarray(0, 8).toString('utf8').startsWith('%PDF-1.4'));

    const overviewRes = await fetch(
      `${baseUrl}/analytics/admin/overview?days=30`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(overviewRes.status, 200);
    const overview = (await overviewRes.json()) as {
      data: { paidOrdersCount: number; certificatesIssuedCount: number };
    };
    assert.ok(overview.data.paidOrdersCount >= 1);
    assert.ok(overview.data.certificatesIssuedCount >= 1);

    const exportRes = await fetch(`${baseUrl}/reports/sales/export`, {
      method: 'POST',
      headers: authAdmin,
      body: JSON.stringify({ format: 'csv', days: 30, limit: 50 }),
    });
    assert.equal(exportRes.status, 202);
    const exportId = (
      (await exportRes.json()) as { data: { id: string } }
    ).data.id;

    const dlRes = await fetch(
      `${baseUrl}/reports/exports/${exportId}/download`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(dlRes.status, 200);
    const csvText = await dlRes.text();
    assert.ok(csvText.includes('Order Number'));
  });
});
