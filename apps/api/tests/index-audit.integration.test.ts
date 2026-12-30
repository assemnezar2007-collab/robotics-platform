import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import mongoose, { Types, type Connection } from 'mongoose';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { parseEnv } from '../src/config/env.js';
import { createLogger, type AppLogger } from '../src/logger/logger.js';
import { getAnalyticsDailySnapshotModel } from '../src/modules/analytics/analytics-snapshot.model.js';
import { getAuditLogModel } from '../src/modules/audit/audit-log.model.js';
import { getCategoryModel } from '../src/modules/categories/category.model.js';
import { getCertificateModel } from '../src/modules/certificates/certificate.model.js';
import { getCourseModel } from '../src/modules/courses/course.model.js';
import { getEnrollmentModel } from '../src/modules/enrollments/enrollment.model.js';
import { getInventoryModel } from '../src/modules/inventory/inventory.model.js';
import { getOrderModel } from '../src/modules/orders/order.model.js';
import { getPaymentTransactionModel } from '../src/modules/payments/payment-transaction.model.js';
import { getProductModel } from '../src/modules/products/product.model.js';
import { getReportExportModel } from '../src/modules/reports/report-export.model.js';

function collectWinningStages(planNode: Record<string, unknown>): string[] {
  const stages: string[] = [];
  if (typeof planNode.stage === 'string') {
    stages.push(planNode.stage);
  }
  if (planNode.inputStage && typeof planNode.inputStage === 'object') {
    stages.push(
      ...collectWinningStages(planNode.inputStage as Record<string, unknown>)
    );
  }
  if (Array.isArray(planNode.inputStages)) {
    for (const child of planNode.inputStages) {
      if (child && typeof child === 'object') {
        stages.push(
          ...collectWinningStages(child as Record<string, unknown>)
        );
      }
    }
  }
  return stages;
}

function assertUsesIndexNoCollscan(
  label: string,
  explainOutput: Record<string, unknown>
): void {
  const queryPlanner = explainOutput.queryPlanner as
    | { winningPlan?: Record<string, unknown> }
    | undefined;
  assert.ok(
    queryPlanner?.winningPlan,
    `${label}: missing queryPlanner.winningPlan`
  );
  const stages = collectWinningStages(queryPlanner.winningPlan);
  assert.ok(
    !stages.includes('COLLSCAN'),
    `${label}: expected indexed plan without COLLSCAN, got [${stages.join(' -> ')}]`
  );
  assert.ok(
    stages.includes('IXSCAN') ||
      stages.includes('EXPRESS_IXSCAN') ||
      stages.includes('COUNT_SCAN'),
    `${label}: expected IXSCAN, EXPRESS_IXSCAN, or COUNT_SCAN, got [${stages.join(' -> ')}]`
  );
}

describe('Phase 8 MongoDB Query Profiling & Zero-COLLSCAN Index Audit (integration)', () => {
  let connection: Connection;
  let logger: AppLogger;
  const dbName = `rp_test_index_audit_${Date.now()}`;

  before(async () => {
    const env = parseEnv({
      NODE_ENV: 'test',
      MONGODB_URI: `mongodb://127.0.0.1:27017/${dbName}?replicaSet=rs0&directConnection=true`,
      JWT_ACCESS_SECRET: 'phase8-index-audit-test-jwt-secret-at-least-32-chars',
    });
    logger = createLogger(env);
    await connectDatabase({ uri: env.mongodbUri, logger });
    connection = mongoose.connection;

    // Ensure all model indexes are built before running explain()
    await Promise.all([
      getCategoryModel(connection).init(),
      getProductModel(connection).init(),
      getInventoryModel(connection).init(),
      getCourseModel(connection).init(),
      getEnrollmentModel(connection).init(),
      getOrderModel(connection).init(),
      getPaymentTransactionModel(connection).init(),
      getCertificateModel(connection).init(),
      getAuditLogModel(connection).init(),
      getAnalyticsDailySnapshotModel(connection).init(),
      getReportExportModel(connection).init(),
    ]);
  });

  after(async () => {
    await connection.dropDatabase();
    await disconnectDatabase(logger);
  });

  it('confirms IXSCAN (zero COLLSCAN) across all hot LMS, E-Commerce, Payments, Analytics & Audit query paths', async () => {
    const sampleId = new Types.ObjectId();

    const checks: Array<{
      label: string;
      run: () => Promise<Record<string, unknown>>;
    }> = [
      {
        label: 'categories.bySlug',
        run: () =>
          getCategoryModel(connection)
            .find({ slug: 'microcontrollers', deletedAt: null, isActive: true })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'products.byCategoryAndStatus',
        run: () =>
          getProductModel(connection)
            .find({ categoryId: sampleId, status: 'active', deletedAt: null })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'inventory.byVariantId',
        run: () =>
          getInventoryModel(connection)
            .find({ variantId: sampleId })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'courses.topPublishedStats',
        run: () =>
          getCourseModel(connection)
            .find({ status: 'published', deletedAt: null })
            .sort({ 'stats.enrollmentCount': -1 })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'enrollments.byUserAndCourse',
        run: () =>
          getEnrollmentModel(connection)
            .find({ userId: sampleId, courseId: sampleId })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'enrollments.byEnrolledAtRange',
        run: () =>
          getEnrollmentModel(connection)
            .find({ enrolledAt: { $gte: new Date(Date.now() - 86_400_000) } })
            .sort({ enrolledAt: -1 })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'orders.byCreatedAtRange',
        run: () =>
          getOrderModel(connection)
            .find({ createdAt: { $gte: new Date(Date.now() - 86_400_000) } })
            .sort({ createdAt: -1 })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'orders.expiredReservations',
        run: () =>
          getOrderModel(connection)
            .find({
              paymentStatus: 'pending',
              reservationExpiresAt: { $lte: new Date() },
            })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'payments.byOrderId',
        run: () =>
          getPaymentTransactionModel(connection)
            .find({ orderId: sampleId })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'certificates.byCode',
        run: () =>
          getCertificateModel(connection)
            .find({ certificateCode: 'RP-2026-ABCDEF' })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'certificates.byStatusAndIssuedAt',
        run: () =>
          getCertificateModel(connection)
            .find({
              status: 'valid',
              issuedAt: { $gte: new Date(Date.now() - 86_400_000) },
            })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'auditLogs.byActionAndCreatedAt',
        run: () =>
          getAuditLogModel(connection)
            .find({ action: 'settings.updated' })
            .sort({ createdAt: -1 })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'analyticsSnapshots.byDate',
        run: () =>
          getAnalyticsDailySnapshotModel(connection)
            .find({ date: '2026-12-29' })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
      {
        label: 'reportExports.byRequestedBy',
        run: () =>
          getReportExportModel(connection)
            .find({ requestedBy: sampleId })
            .sort({ createdAt: -1 })
            .explain('executionStats') as unknown as Promise<
            Record<string, unknown>
          >,
      },
    ];

    for (const check of checks) {
      const result = await check.run();
      assertUsesIndexNoCollscan(check.label, result);
    }
  });
});
