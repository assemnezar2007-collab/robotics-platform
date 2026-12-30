import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import mongoose, { type Connection } from 'mongoose';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger, type AppLogger } from '../src/logger/logger.js';
import type { AnalyticsService } from '../src/modules/analytics/analytics.service.js';
import { getUserModel } from '../src/modules/users/user.model.js';
import { seedInitialAdmin } from '../src/seeds/admin.seed.js';
import { createJwtConfigFromEnv, signAccessToken } from '../src/utils/jwt.js';

describe('Phase 7 Admin Dashboard, Analytics, Reports, Settings & Audit Logs (MongoDB Replica Set integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  let server: http.Server;
  let baseUrl: string;
  let adminToken: string;
  let instructorToken: string;
  let studentToken: string;
  let analyticsService: AnalyticsService;
  const dbName = `rp_test_phase7_${Date.now()}`;

  before(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: 'phase7-integration-test-jwt-secret-at-least-32-chars',
      SEED_ADMIN_ENABLED: 'true',
      SEED_ADMIN_EMAIL: 'admin-p7@robotics.test',
      SEED_ADMIN_PASSWORD: 'AdminPassword123!',
    });

    logger = createLogger(env);
    await connectDatabase({ uri: env.mongodbUri, logger });
    connection = mongoose.connection;

    const seedRes = await seedInitialAdmin(
      {
        confirm: true,
        email: 'admin-p7@robotics.test',
        password: 'AdminPassword123!',
        firstName: 'Admin',
        lastName: 'P7',
      },
      { connection, logger }
    );

    const UserModel = getUserModel(connection);
    const [instructor, student] = await UserModel.create([
      {
        email: 'instructor-p7@robotics.test',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
        firstName: 'Karim',
        lastName: 'Adel',
        roles: ['instructor', 'student', 'customer'],
        preferredLanguage: 'en',
        status: 'active',
        isEmailVerified: true,
        tokenVersion: 0,
        addresses: [],
        deletedAt: null,
      },
      {
        email: 'student-p7@robotics.test',
        passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$fake$fake',
        firstName: 'Salma',
        lastName: 'Fathy',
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
    instructorToken = (
      await signAccessToken(
        {
          sub: instructor!._id.toString(),
          roles: ['instructor', 'student', 'customer'],
          tokenVersion: 0,
        },
        jwtConfig
      )
    ).accessToken;
    studentToken = (
      await signAccessToken(
        {
          sub: student!._id.toString(),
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
      rateLimit: { limit: 1000 },
    });
    analyticsService = app.locals.analyticsService as AnalyticsService;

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
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await connection.dropDatabase();
    await disconnectDatabase(logger);
  });

  it('serves public settings without auth and enforces RBAC + zero-secret validation on admin settings', async () => {
    const pubRes = await fetch(`${baseUrl}/settings/public`);
    assert.equal(pubRes.status, 200);
    const pubBody = (await pubRes.json()) as {
      data: { currency: string; enabledPaymentMethods: Array<{ method: string }> };
    };
    assert.equal(pubBody.data.currency, 'EGP');
    assert.ok(pubBody.data.enabledPaymentMethods.length >= 2);

    const forbidden = await fetch(`${baseUrl}/admin/settings`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(forbidden.status, 403);

    const adminGet = await fetch(`${baseUrl}/admin/settings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(adminGet.status, 200);
    const current = (await adminGet.json()) as {
      data: { general: Record<string, unknown>; payments: Record<string, unknown> };
    };

    const secretRejected = await fetch(`${baseUrl}/admin/settings/payments`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...current.data.payments,
        paymobHmacSecret: 'must-fail-strict-schema',
      }),
    });
    assert.equal(secretRejected.status, 400);

    const updatedRes = await fetch(`${baseUrl}/admin/settings/general`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...current.data.general,
        siteName: 'Robotics Lab Academy',
      }),
    });
    assert.equal(updatedRes.status, 200);
    const updatedBody = (await updatedRes.json()) as {
      data: { general: { siteName: string } };
    };
    assert.equal(updatedBody.data.general.siteName, 'Robotics Lab Academy');

    // Public settings must immediately reflect the updated siteName (cache invalidated)
    const refreshedPubRes = await fetch(`${baseUrl}/settings/public`);
    assert.equal(refreshedPubRes.status, 200);
    const refreshedPub = (await refreshedPubRes.json()) as {
      data: { siteName: string };
    };
    assert.equal(refreshedPub.data.siteName, 'Robotics Lab Academy');

    // Enabling a not_configured payment gateway must fail with 422
    const unconfiguredGatewayRes = await fetch(
      `${baseUrl}/admin/settings/payments`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...current.data.payments,
          methods: {
            paymob_card: {
              isEnabled: true,
              onboardingStatus: 'not_configured',
              displayLabel: 'Card',
              displayLabelAr: 'بطاقة',
              sortOrder: 3,
              reservationTtlMinutes: 30,
            },
          },
        }),
      }
    );
    assert.equal(unconfiguredGatewayRes.status, 422);
  });

  it('serves admin overview, commerce, LMS, and instructor academic analytics with strict RBAC', async () => {
    const overviewRes = await fetch(
      `${baseUrl}/analytics/admin/overview?days=30`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(overviewRes.status, 200);
    const overview = (await overviewRes.json()) as {
      data: { currency: string; totalUsersCount: number };
    };
    assert.equal(overview.data.currency, 'EGP');
    assert.ok(overview.data.totalUsersCount >= 3);

    const commerceRes = await fetch(
      `${baseUrl}/analytics/admin/commerce?days=30`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(commerceRes.status, 200);

    const lmsRes = await fetch(`${baseUrl}/analytics/admin/lms`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(lmsRes.status, 200);

    const forbiddenOverview = await fetch(
      `${baseUrl}/analytics/admin/overview`,
      { headers: { Authorization: `Bearer ${instructorToken}` } }
    );
    assert.equal(forbiddenOverview.status, 403);

    const instructorRes = await fetch(
      `${baseUrl}/analytics/instructor/overview`,
      { headers: { Authorization: `Bearer ${instructorToken}` } }
    );
    assert.equal(instructorRes.status, 200);
    const instData = (await instructorRes.json()) as {
      data: Record<string, unknown>;
    };
    assert.equal('payoutBalance' in instData.data, false);
    assert.equal('coursesCount' in instData.data, true);

    const studentInstructorRes = await fetch(
      `${baseUrl}/analytics/instructor/overview`,
      { headers: { Authorization: `Bearer ${studentToken}` } }
    );
    assert.equal(studentInstructorRes.status, 403);

    // Daily rollup idempotency & invalid calendar date rejection
    const todayUtc = new Date().toISOString().slice(0, 10);
    const snap1 = await analyticsService.runDailySnapshotRollup(todayUtc);
    const snap2 = await analyticsService.runDailySnapshotRollup(todayUtc);
    assert.equal(snap1.date, todayUtc);
    assert.equal(snap2.date, todayUtc);

    await assert.rejects(
      () => analyticsService.runDailySnapshotRollup('2026-02-31'),
      /Invalid snapshot date/
    );
  });

  it('queries all 6 report types, exports CSV & PDF (202), downloads artifacts, and records audit logs', async () => {
    for (const type of [
      'sales',
      'inventory',
      'enrollments',
      'certificates',
      'coupons',
      'instructors',
    ]) {
      const res = await fetch(`${baseUrl}/reports/${type}?days=30&limit=50`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200, `Expected 200 for report type ${type}`);
    }

    const csvExportRes = await fetch(`${baseUrl}/reports/sales/export`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ format: 'csv', days: 30, limit: 50 }),
    });
    assert.equal(csvExportRes.status, 202);
    const csvExport = (await csvExportRes.json()) as {
      data: { id: string; format: string; fileName: string };
    };
    assert.equal(csvExport.data.format, 'csv');

    const pdfExportRes = await fetch(`${baseUrl}/reports/inventory/export`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ format: 'pdf', days: 30, limit: 50 }),
    });
    assert.equal(pdfExportRes.status, 202);
    const pdfExport = (await pdfExportRes.json()) as {
      data: { id: string; format: string };
    };

    const listRes = await fetch(`${baseUrl}/reports/exports`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listRes.status, 200);
    const listed = (await listRes.json()) as {
      data: Array<{ id: string }>;
    };
    assert.ok(listed.data.some((e) => e.id === csvExport.data.id));
    assert.ok(listed.data.some((e) => e.id === pdfExport.data.id));

    const csvDl = await fetch(
      `${baseUrl}/reports/exports/${csvExport.data.id}/download`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(csvDl.status, 200);
    assert.ok((csvDl.headers.get('content-type') ?? '').includes('text/csv'));
    const csvBody = await csvDl.text();
    assert.ok(csvBody.includes('Order Number'));

    const pdfDl = await fetch(
      `${baseUrl}/reports/exports/${pdfExport.data.id}/download`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(pdfDl.status, 200);
    assert.equal(pdfDl.headers.get('content-type'), 'application/pdf');
    const pdfBuf = Buffer.from(await pdfDl.arrayBuffer());
    assert.ok(pdfBuf.subarray(0, 8).toString('utf8').startsWith('%PDF-1.4'));

    // Non-admin cannot access /reports/*
    const studentReportsRes = await fetch(`${baseUrl}/reports/sales`, {
      headers: { Authorization: `Bearer ${studentToken}` },
    });
    assert.equal(studentReportsRes.status, 403);

    // Missing export returns 404
    const missingExportRes = await fetch(
      `${baseUrl}/reports/exports/507f1f77bcf86cd799439011/download`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(missingExportRes.status, 404);

    const auditRes = await fetch(
      `${baseUrl}/admin/audit-logs?action=settings.updated`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(auditRes.status, 200);
    const auditBody = (await auditRes.json()) as {
      data: Array<{ action: string; resourceId: string | null }>;
    };
    assert.ok(
      auditBody.data.some(
        (log) => log.action === 'settings.updated' && log.resourceId === 'general'
      )
    );

    const exportAuditRes = await fetch(
      `${baseUrl}/admin/audit-logs?action=reports.export_created`,
      { headers: { Authorization: `Bearer ${adminToken}` } }
    );
    assert.equal(exportAuditRes.status, 200);
    const exportAuditBody = (await exportAuditRes.json()) as {
      data: Array<{ action: string; resourceId: string | null }>;
    };
    assert.ok(
      exportAuditBody.data.some(
        (log) =>
          log.action === 'reports.export_created' &&
          log.resourceId === csvExport.data.id
      )
    );
  });
});
