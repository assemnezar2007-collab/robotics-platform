import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminUpdateRolePermissionsRequestDto,
  AdminUpdateUserRequestDto,
  AdminUpdateUserRolesRequestDto,
  AdminUpdateUserStatusRequestDto,
  CreateReportExportRequestDto,
  ReportType,
  Role,
  SettingsGroup,
} from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../../api';
import { useAuth } from '../../../../auth';
import {
  createAdminOpsApi,
  type AdminUsersFilterParams,
  type AuditLogsFilterParams,
} from '../api/admin-ops.api';

export function useAdminOpsApi() {
  const { apiClient } = useAuth();
  return useMemo(() => createAdminOpsApi(apiClient), [apiClient]);
}

export function usePublicSettingsQuery() {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.publicSettings(),
    queryFn: ({ signal }) => api.getPublicSettings({ signal }),
  });
}

export function useAdminSettingsQuery(enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.settings(),
    queryFn: ({ signal }) => api.getAdminSettings({ signal }),
    enabled,
  });
}

export function useUpdateAdminSettingsGroupMutation() {
  const api = useAdminOpsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      group: SettingsGroup;
      payload: Record<string, unknown>;
    }) => api.updateAdminSettingsGroup(vars.group, vars.payload),
    onSuccess: (updated) => {
      queryClient.setQueryData(QUERY_KEYS.adminOps.settings(), updated);
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.adminOps.publicSettings(),
      });
    },
  });
}

export function useAdminOverviewAnalyticsQuery(days: number, enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.overview(days),
    queryFn: ({ signal }) => api.getAdminOverviewAnalytics(days, { signal }),
    enabled,
  });
}

export function useAdminCommerceAnalyticsQuery(days: number, enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.commerce(days),
    queryFn: ({ signal }) => api.getAdminCommerceAnalytics(days, { signal }),
    enabled,
  });
}

export function useAdminLmsAnalyticsQuery(enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.lms(),
    queryFn: ({ signal }) => api.getAdminLmsAnalytics({ signal }),
    enabled,
  });
}

export function useInstructorOverviewAnalyticsQuery(enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.instructorOverview(),
    queryFn: ({ signal }) => api.getInstructorOverviewAnalytics({ signal }),
    enabled,
  });
}

export function useAdminReportQuery(
  reportType: ReportType,
  days: number,
  limit = 100,
  enabled = true,
) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.report(reportType, days, limit),
    queryFn: ({ signal }) =>
      api.queryReport(reportType, { days, limit }, { signal }),
    enabled,
  });
}

export function useReportExportsQuery(enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.reportExports(),
    queryFn: ({ signal }) => api.listReportExports({ signal }),
    enabled,
  });
}

export function useCreateReportExportMutation() {
  const api = useAdminOpsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      reportType: ReportType;
      dto: CreateReportExportRequestDto;
    }) => api.createReportExport(vars.reportType, vars.dto),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.adminOps.reportExports(),
      });
    },
  });
}

export function useAuditLogsQuery(
  params: AuditLogsFilterParams,
  enabled = true,
) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.auditLogs(params as Record<string, unknown>),
    queryFn: ({ signal }) => api.listAuditLogs(params, { signal }),
    enabled,
  });
}

export function useAdminUsersQuery(
  params: AdminUsersFilterParams = {},
  enabled = true,
) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.users(params as Record<string, unknown>),
    queryFn: ({ signal }) => api.listAdminUsers(params, { signal }),
    enabled,
  });
}

export function useAdminUserByIdQuery(userId: string | null, enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.userById(userId ?? ''),
    queryFn: ({ signal }) => api.getAdminUserById(userId!, { signal }),
    enabled: Boolean(userId) && enabled,
  });
}

export function useUpdateAdminUserMutation() {
  const api = useAdminOpsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { userId: string; dto: AdminUpdateUserRequestDto }) =>
      api.updateAdminUser(vars.userId, vars.dto),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        QUERY_KEYS.adminOps.userById(updated.id),
        updated,
      );
      void queryClient.invalidateQueries({
        queryKey: ['admin-ops', 'users'],
      });
    },
  });
}

export function useUpdateAdminUserStatusMutation() {
  const api = useAdminOpsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      userId: string;
      dto: AdminUpdateUserStatusRequestDto;
    }) => api.updateAdminUserStatus(vars.userId, vars.dto),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        QUERY_KEYS.adminOps.userById(updated.id),
        updated,
      );
      void queryClient.invalidateQueries({
        queryKey: ['admin-ops', 'users'],
      });
    },
  });
}

export function useUpdateAdminUserRolesMutation() {
  const api = useAdminOpsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      userId: string;
      dto: AdminUpdateUserRolesRequestDto;
    }) => api.updateAdminUserRoles(vars.userId, vars.dto),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        QUERY_KEYS.adminOps.userById(updated.id),
        updated,
      );
      void queryClient.invalidateQueries({
        queryKey: ['admin-ops', 'users'],
      });
    },
  });
}

export function useRolesQuery(enabled = true) {
  const api = useAdminOpsApi();
  return useQuery({
    queryKey: QUERY_KEYS.adminOps.roles(),
    queryFn: ({ signal }) => api.listRoles({ signal }),
    enabled,
  });
}

export function useUpdateRolePermissionsMutation() {
  const api = useAdminOpsApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      code: Role;
      dto: AdminUpdateRolePermissionsRequestDto;
    }) => api.updateRolePermissions(vars.code, vars.dto),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.adminOps.roles(),
      });
    },
  });
}
