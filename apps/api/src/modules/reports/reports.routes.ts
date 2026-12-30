import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  createReportExportRequestSchema,
  objectIdParamSchema,
  reportQuerySchema,
  reportTypeSchema,
  type CreateReportExportRequestDto,
  type ReportQueryDto,
  type ReportType,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { requireAnyPermission } from '../../middleware/rbac.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { sendSuccess } from '../../types/api-response.js';
import type { ReportsService } from './reports.service.js';

const reportTypeParamsSchema = z.object({
  type: reportTypeSchema,
});

const exportIdParamsSchema = z.object({
  id: objectIdParamSchema,
});

export interface ReportsRouterDeps {
  reportsService: ReportsService;
  authenticate: RequestHandler;
  reportExportLimiter?: RequestHandler;
}

export function createReportsRouter(deps: ReportsRouterDeps): Router {
  const router = Router();
  const { reportsService, authenticate, reportExportLimiter } = deps;
  const exportRateLimit: RequestHandler[] = reportExportLimiter
    ? [reportExportLimiter]
    : [];

  const requireReportReadPermission = requireAnyPermission(
    PERMISSIONS.AUDIT_READ_ANY,
    PERMISSIONS.ORDERS_READ_ANY,
    PERMISSIONS.INVENTORY_READ_ANY,
    PERMISSIONS.ENROLLMENTS_READ_ANY,
    PERMISSIONS.COURSES_PUBLISH
  );

  // Static /exports routes MUST be registered before /:type
  router.get(
    '/exports',
    authenticate,
    requireReportReadPermission,
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const items = await reportsService.listExports(req.auth);
      sendSuccess(res, items, 200);
    }
  );

  router.get(
    '/exports/:id/download',
    authenticate,
    requireReportReadPermission,
    validateRequest({ params: exportIdParamsSchema }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const id = String(req.params.id ?? '');
      const { fileName, mimeType, buffer } =
        await reportsService.downloadExport(req.auth, id);

      res.status(200);
      res.setHeader('Content-Type', mimeType);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${fileName}"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(buffer);
    }
  );

  router.get(
    '/:type',
    authenticate,
    requireReportReadPermission,
    validateRequest({
      params: reportTypeParamsSchema,
      query: reportQuerySchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const reportType = (req.validated?.params as { type: ReportType }).type;
      const query = req.validated?.query as ReportQueryDto;
      const table = await reportsService.queryReport(
        req.auth,
        reportType,
        query
      );
      sendSuccess(res, table, 200);
    }
  );

  router.post(
    '/:type/export',
    authenticate,
    ...exportRateLimit,
    requireReportReadPermission,
    validateRequest({
      params: reportTypeParamsSchema,
      body: createReportExportRequestSchema,
    }),
    async (req, res) => {
      if (!req.auth) throw new UnauthorizedError('Authentication is required');
      const reportType = (req.validated?.params as { type: ReportType }).type;
      const dto = req.body as CreateReportExportRequestDto;
      const created = await reportsService.createExport(
        req.auth,
        reportType,
        dto,
        {
          ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
          ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
        }
      );
      sendSuccess(res, created, 202);
    }
  );

  return router;
}
