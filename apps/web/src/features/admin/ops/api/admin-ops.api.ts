import {
  API_ERROR_CODES,
  adminCommerceAnalyticsDtoSchema,
  adminLmsAnalyticsDtoSchema,
  adminOverviewAnalyticsDtoSchema,
  allSettingsDtoSchema,
  auditLogResponseSchema,
  instructorOverviewAnalyticsDtoSchema,
  publicSettingsDtoSchema,
  publicUserSchema,
  reportExportDtoSchema,
  reportTableDtoSchema,
  roleResponseSchema,
  type AdminCommerceAnalyticsDto,
  type AdminLmsAnalyticsDto,
  type AdminOverviewAnalyticsDto,
  type AdminUpdateRolePermissionsRequestDto,
  type AdminUpdateUserRequestDto,
  type AdminUpdateUserRolesRequestDto,
  type AdminUpdateUserStatusRequestDto,
  type AllSettingsDto,
  type AssignableRole,
  type AuditLogResponseDto,
  type CreateReportExportRequestDto,
  type InstructorOverviewAnalyticsDto,
  type PaginationMeta,
  type PublicSettingsDto,
  type PublicUserDto,
  type ReportExportDto,
  type ReportTableDto,
  type ReportType,
  type Role,
  type RoleResponseDto,
  type SettingsGroup,
  type UserStatus,
} from '@robotics-platform/shared';
import { z } from 'zod';
import {
  HttpApiError,
  MalformedResponseError,
  resolveApiUrl,
  type ApiClient,
} from '../../../../api';
import { isSafeAssetUrl } from '../../../../lib/safe-url';

export const ADMIN_OPS_ENDPOINTS = {
  publicSettings: '/api/v1/settings/public',
  adminSettings: '/api/v1/admin/settings',
  adminSettingsGroup: (group: SettingsGroup) =>
    `/api/v1/admin/settings/${encodeURIComponent(group)}`,
  adminOverviewAnalytics: '/api/v1/analytics/admin/overview',
  adminCommerceAnalytics: '/api/v1/analytics/admin/commerce',
  adminLmsAnalytics: '/api/v1/analytics/admin/lms',
  instructorOverviewAnalytics: '/api/v1/analytics/instructor/overview',
  reportByType: (type: ReportType) =>
    `/api/v1/reports/${encodeURIComponent(type)}`,
  reportExportByType: (type: ReportType) =>
    `/api/v1/reports/${encodeURIComponent(type)}/export`,
  reportExports: '/api/v1/reports/exports',
  reportExportDownload: (id: string) =>
    `/api/v1/reports/exports/${encodeURIComponent(id)}/download`,
  auditLogs: '/api/v1/admin/audit-logs',
  users: '/api/v1/users',
  userById: (id: string) => `/api/v1/users/${encodeURIComponent(id)}`,
  userStatus: (id: string) => `/api/v1/users/${encodeURIComponent(id)}/status`,
  userRoles: (id: string) => `/api/v1/users/${encodeURIComponent(id)}/roles`,
  roles: '/api/v1/roles',
  rolePermissions: (code: Role) =>
    `/api/v1/roles/${encodeURIComponent(code)}/permissions`,
} as const;

function parseContract<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  endpoint: string,
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new MalformedResponseError(
      200,
      `Invalid response payload from ${endpoint}`,
      undefined,
      parsed.error,
    );
  }
  return parsed.data;
}

function buildQueryString(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

export interface AuditLogsFilterParams {
  page?: number;
  limit?: number;
  action?: string;
  resourceType?: string;
  resourceId?: string;
  actorId?: string;
}

export interface AdminUsersFilterParams {
  page?: number;
  limit?: number;
  q?: string;
  role?: AssignableRole;
  status?: UserStatus;
  sort?:
    | 'createdAt'
    | '-createdAt'
    | 'email'
    | '-email'
    | 'firstName'
    | '-firstName';
}

export function createAdminOpsApi(apiClient: ApiClient) {
  return {
    async getPublicSettings(options?: {
      signal?: AbortSignal;
    }): Promise<PublicSettingsDto> {
      const data = await apiClient.get<unknown>(
        ADMIN_OPS_ENDPOINTS.publicSettings,
        { auth: false, signal: options?.signal },
      );
      return parseContract(
        publicSettingsDtoSchema,
        data,
        'GET /api/v1/settings/public',
      );
    },

    async getAdminSettings(options?: {
      signal?: AbortSignal;
    }): Promise<AllSettingsDto> {
      const data = await apiClient.get<unknown>(
        ADMIN_OPS_ENDPOINTS.adminSettings,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        allSettingsDtoSchema,
        data,
        'GET /api/v1/admin/settings',
      );
    },

    async updateAdminSettingsGroup(
      group: SettingsGroup,
      payload: Record<string, unknown>,
    ): Promise<AllSettingsDto> {
      const data = await apiClient.patch<unknown, Record<string, unknown>>(
        ADMIN_OPS_ENDPOINTS.adminSettingsGroup(group),
        payload,
        { auth: true },
      );
      return parseContract(
        allSettingsDtoSchema,
        data,
        `PATCH /api/v1/admin/settings/${group}`,
      );
    },

    async getAdminOverviewAnalytics(
      days: number,
      options?: { signal?: AbortSignal },
    ): Promise<AdminOverviewAnalyticsDto> {
      const qs = buildQueryString({ days });
      const data = await apiClient.get<unknown>(
        `${ADMIN_OPS_ENDPOINTS.adminOverviewAnalytics}${qs}`,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        adminOverviewAnalyticsDtoSchema,
        data,
        'GET /api/v1/analytics/admin/overview',
      );
    },

    async getAdminCommerceAnalytics(
      days: number,
      options?: { signal?: AbortSignal },
    ): Promise<AdminCommerceAnalyticsDto> {
      const qs = buildQueryString({ days });
      const data = await apiClient.get<unknown>(
        `${ADMIN_OPS_ENDPOINTS.adminCommerceAnalytics}${qs}`,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        adminCommerceAnalyticsDtoSchema,
        data,
        'GET /api/v1/analytics/admin/commerce',
      );
    },

    async getAdminLmsAnalytics(options?: {
      signal?: AbortSignal;
    }): Promise<AdminLmsAnalyticsDto> {
      const data = await apiClient.get<unknown>(
        ADMIN_OPS_ENDPOINTS.adminLmsAnalytics,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        adminLmsAnalyticsDtoSchema,
        data,
        'GET /api/v1/analytics/admin/lms',
      );
    },

    async getInstructorOverviewAnalytics(options?: {
      signal?: AbortSignal;
    }): Promise<InstructorOverviewAnalyticsDto> {
      const data = await apiClient.get<unknown>(
        ADMIN_OPS_ENDPOINTS.instructorOverviewAnalytics,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        instructorOverviewAnalyticsDtoSchema,
        data,
        'GET /api/v1/analytics/instructor/overview',
      );
    },

    async queryReport(
      reportType: ReportType,
      params: { days: number; limit: number },
      options?: { signal?: AbortSignal },
    ): Promise<ReportTableDto> {
      const qs = buildQueryString(params);
      const data = await apiClient.get<unknown>(
        `${ADMIN_OPS_ENDPOINTS.reportByType(reportType)}${qs}`,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        reportTableDtoSchema,
        data,
        `GET /api/v1/reports/${reportType}`,
      );
    },

    async createReportExport(
      reportType: ReportType,
      dto: CreateReportExportRequestDto,
    ): Promise<ReportExportDto> {
      const data = await apiClient.post<unknown, CreateReportExportRequestDto>(
        ADMIN_OPS_ENDPOINTS.reportExportByType(reportType),
        dto,
        { auth: true },
      );
      return parseContract(
        reportExportDtoSchema,
        data,
        `POST /api/v1/reports/${reportType}/export`,
      );
    },

    async listReportExports(options?: {
      signal?: AbortSignal;
    }): Promise<ReportExportDto[]> {
      const data = await apiClient.get<unknown>(
        ADMIN_OPS_ENDPOINTS.reportExports,
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        z.array(reportExportDtoSchema),
        data,
        'GET /api/v1/reports/exports',
      );
    },

    async listAuditLogs(
      params: AuditLogsFilterParams = {},
      options?: { signal?: AbortSignal },
    ): Promise<{
      items: AuditLogResponseDto[];
      pagination: PaginationMeta | undefined;
    }> {
      const qs = buildQueryString(params as Record<string, unknown>);
      const res = await apiClient.request<unknown>(
        `${ADMIN_OPS_ENDPOINTS.auditLogs}${qs}`,
        { method: 'GET', auth: true, signal: options?.signal },
      );
      return {
        items: parseContract(
          z.array(auditLogResponseSchema),
          res.data,
          'GET /api/v1/admin/audit-logs',
        ),
        pagination: res.meta.pagination,
      };
    },

    async listAdminUsers(
      params: AdminUsersFilterParams = {},
      options?: { signal?: AbortSignal },
    ): Promise<{
      items: PublicUserDto[];
      pagination: PaginationMeta | undefined;
    }> {
      const qs = buildQueryString(params as Record<string, unknown>);
      const res = await apiClient.request<unknown>(
        `${ADMIN_OPS_ENDPOINTS.users}${qs}`,
        { method: 'GET', auth: true, signal: options?.signal },
      );
      return {
        items: parseContract(
          z.array(publicUserSchema),
          res.data,
          'GET /api/v1/users',
        ),
        pagination: res.meta.pagination,
      };
    },

    async getAdminUserById(
      userId: string,
      options?: { signal?: AbortSignal },
    ): Promise<PublicUserDto> {
      const data = await apiClient.get<unknown>(
        ADMIN_OPS_ENDPOINTS.userById(userId),
        { auth: true, signal: options?.signal },
      );
      return parseContract(publicUserSchema, data, 'GET /api/v1/users/:id');
    },

    async updateAdminUser(
      userId: string,
      dto: AdminUpdateUserRequestDto,
    ): Promise<PublicUserDto> {
      const data = await apiClient.patch<unknown, AdminUpdateUserRequestDto>(
        ADMIN_OPS_ENDPOINTS.userById(userId),
        dto,
        { auth: true },
      );
      return parseContract(publicUserSchema, data, 'PATCH /api/v1/users/:id');
    },

    async updateAdminUserStatus(
      userId: string,
      dto: AdminUpdateUserStatusRequestDto,
    ): Promise<PublicUserDto> {
      const data = await apiClient.patch<
        unknown,
        AdminUpdateUserStatusRequestDto
      >(ADMIN_OPS_ENDPOINTS.userStatus(userId), dto, { auth: true });
      return parseContract(
        publicUserSchema,
        data,
        'PATCH /api/v1/users/:id/status',
      );
    },

    async updateAdminUserRoles(
      userId: string,
      dto: AdminUpdateUserRolesRequestDto,
    ): Promise<PublicUserDto> {
      const data = await apiClient.put<unknown, AdminUpdateUserRolesRequestDto>(
        ADMIN_OPS_ENDPOINTS.userRoles(userId),
        dto,
        { auth: true },
      );
      return parseContract(
        publicUserSchema,
        data,
        'PUT /api/v1/users/:id/roles',
      );
    },

    async listRoles(options?: {
      signal?: AbortSignal;
    }): Promise<RoleResponseDto[]> {
      const data = await apiClient.get<unknown>(ADMIN_OPS_ENDPOINTS.roles, {
        auth: true,
        signal: options?.signal,
      });
      return parseContract(
        z.array(roleResponseSchema),
        data,
        'GET /api/v1/roles',
      );
    },

    async updateRolePermissions(
      code: Role,
      dto: AdminUpdateRolePermissionsRequestDto,
    ): Promise<RoleResponseDto> {
      const data = await apiClient.patch<
        unknown,
        AdminUpdateRolePermissionsRequestDto
      >(ADMIN_OPS_ENDPOINTS.rolePermissions(code), dto, { auth: true });
      return parseContract(
        roleResponseSchema,
        data,
        `PATCH /api/v1/roles/${code}/permissions`,
      );
    },
  };
}

/**
 * Authenticated binary CSV/PDF report export download helper.
 * Retries once via `refreshSession` only if token refresh succeeds, and
 * normalizes error envelopes into typed `HttpApiError` instances.
 */
export async function downloadReportExportFile(params: {
  exportId: string;
  fileName: string;
  getAccessToken: () => string | null;
  refreshSession?: () => Promise<unknown>;
}): Promise<void> {
  const url = resolveApiUrl(
    ADMIN_OPS_ENDPOINTS.reportExportDownload(params.exportId),
  );
  if (!isSafeAssetUrl(url)) {
    throw new HttpApiError({
      status: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      message: 'Unsafe report download URL',
    });
  }

  const doFetch = async (token: string | null) =>
    fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

  let res = await doFetch(params.getAccessToken());
  if (res.status === 401 && params.refreshSession) {
    const refreshResult = await params.refreshSession();
    const refreshSucceeded =
      refreshResult === undefined ||
      (typeof refreshResult === 'object' &&
        refreshResult !== null &&
        'ok' in refreshResult &&
        (refreshResult as { ok?: unknown }).ok === true);
    const refreshedToken = params.getAccessToken();
    if (refreshSucceeded && refreshedToken) {
      res = await doFetch(refreshedToken);
    }
  }
  if (!res.ok) {
    let code: string =
      res.status === 401
        ? API_ERROR_CODES.UNAUTHORIZED
        : res.status === 403
          ? API_ERROR_CODES.FORBIDDEN
          : res.status === 404
            ? API_ERROR_CODES.RESOURCE_NOT_FOUND
            : API_ERROR_CODES.INTERNAL_SERVER_ERROR;
    let message = `Report download failed (${res.status})`;
    let requestId: string | undefined;

    try {
      const parsed = (await res.json()) as {
        error?: { code?: string; message?: string };
        meta?: { requestId?: string };
      };
      if (parsed?.error?.code) code = parsed.error.code;
      if (parsed?.error?.message) message = parsed.error.message;
      if (parsed?.meta?.requestId) requestId = parsed.meta.requestId;
    } catch {
      // Response body was non-JSON; use HTTP status mapping above.
    }

    throw new HttpApiError({
      status: res.status,
      code,
      message,
      requestId,
    });
  }

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = objectUrl;
    const safeName =
      params.fileName
        .replace(/[^A-Za-z0-9._-]/g, '')
        .replace(/^\.+/, '') || 'report-export';
    link.download = safeName;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
