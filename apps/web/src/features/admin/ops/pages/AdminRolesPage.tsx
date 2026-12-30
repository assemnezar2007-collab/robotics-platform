import { useEffect, useMemo, useState } from 'react';
import { Lock, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ALL_PERMISSIONS,
  CORE_ADMIN_PERMISSIONS,
  PERMISSIONS,
  type Permission,
  type Role,
  type RoleResponseDto,
} from '@robotics-platform/shared';
import { useAuth } from '../../../../auth';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Skeleton,
  useToast,
} from '../../../../components/ui';
import { cn } from '../../../../lib/cn';
import { getLocalizedApiErrorMessage } from '../../../../lib/error-messages';
import {
  useRolesQuery,
  useUpdateRolePermissionsMutation,
} from '../hooks/use-admin-ops';

type PermissionGroupKey =
  | 'users'
  | 'roles'
  | 'audit'
  | 'courses'
  | 'products'
  | 'orders'
  | 'other';

function classifyPermission(permission: Permission): PermissionGroupKey {
  if (permission.startsWith('users:')) return 'users';
  if (permission.startsWith('roles:')) return 'roles';
  if (
    permission.startsWith('audit:') ||
    permission.startsWith('settings:') ||
    permission.startsWith('analytics:') ||
    permission.startsWith('reports:')
  ) {
    return 'audit';
  }
  if (
    permission.startsWith('courses:') ||
    permission.startsWith('enrollments:') ||
    permission.startsWith('lessons:') ||
    permission.startsWith('quizzes:') ||
    permission.startsWith('assignments:') ||
    permission.startsWith('certificates:')
  ) {
    return 'courses';
  }
  if (
    permission.startsWith('products:') ||
    permission.startsWith('categories:') ||
    permission.startsWith('inventory:')
  ) {
    return 'products';
  }
  if (
    permission.startsWith('orders:') ||
    permission.startsWith('payments:') ||
    permission.startsWith('coupons:')
  ) {
    return 'orders';
  }
  return 'other';
}

const CORE_ADMIN_SET = new Set<Permission>(CORE_ADMIN_PERMISSIONS);

export function AdminRolesPage() {
  const { t } = useTranslation(['adminOps', 'account', 'common']);
  const { hasPermission } = useAuth();
  const { notify } = useToast();

  const canUpdateRoles = hasPermission(PERMISSIONS.ROLES_UPDATE_ANY);
  const rolesQuery = useRolesQuery();
  const updatePermissionsMutation = useUpdateRolePermissionsMutation();

  const [selectedCode, setSelectedCode] = useState<Role | null>(null);
  const [draftPermissions, setDraftPermissions] = useState<Permission[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const roles = rolesQuery.data ?? [];

  const activeRole: RoleResponseDto | null = useMemo(() => {
    if (roles.length === 0) return null;
    if (selectedCode) {
      const match = roles.find((r) => r.code === selectedCode);
      if (match) return match;
    }
    return roles[0] ?? null;
  }, [roles, selectedCode]);

  useEffect(() => {
    if (activeRole) {
      setDraftPermissions([...activeRole.permissions]);
    }
  }, [activeRole]);

  const groupedPermissions = useMemo(() => {
    const groups = new Map<PermissionGroupKey, Permission[]>();
    for (const perm of ALL_PERMISSIONS) {
      const group = classifyPermission(perm);
      const list = groups.get(group) ?? [];
      list.push(perm);
      groups.set(group, list);
    }
    return Array.from(groups.entries());
  }, []);

  const hasChanges = useMemo(() => {
    if (!activeRole) return false;
    if (draftPermissions.length !== activeRole.permissions.length) return true;
    const orig = new Set(activeRole.permissions);
    return draftPermissions.some((p) => !orig.has(p));
  }, [activeRole, draftPermissions]);

  const togglePermission = (perm: Permission) => {
    if (!canUpdateRoles || !activeRole) return;
    if (activeRole.code === 'admin' && CORE_ADMIN_SET.has(perm)) return;

    setDraftPermissions((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    );
  };

  const handleConfirmSave = async () => {
    if (!activeRole) return;
    setConfirmOpen(false);
    try {
      await updatePermissionsMutation.mutateAsync({
        code: activeRole.code,
        dto: { permissions: draftPermissions },
      });
      notify({
        variant: 'success',
        title: t('adminOps:roles.updatedSuccess'),
      });
    } catch (err) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(err, t),
      });
    }
  };

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">
          {t('adminOps:roles.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('adminOps:roles.subtitle')}
        </p>
      </div>

      {!canUpdateRoles ? (
        <Alert variant="info">{t('adminOps:roles.readOnlyNote')}</Alert>
      ) : null}

      {rolesQuery.isLoading ? (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          <Skeleton className="h-72 rounded-2xl" />
          <Skeleton className="h-96 rounded-2xl" />
        </div>
      ) : rolesQuery.isError ? (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(rolesQuery.error, t)}
        </Alert>
      ) : roles.length === 0 || !activeRole ? (
        <EmptyState
          icon={<ShieldCheck className="h-6 w-6" />}
          title={t('adminOps:roles.noRoles')}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          {/* Roles List */}
          <div className="space-y-2">
            {roles.map((role) => {
              const isSelected = role.code === activeRole.code;
              return (
                <button
                  key={role.id}
                  type="button"
                  onClick={() => setSelectedCode(role.code)}
                  className={cn(
                    'w-full rounded-2xl border p-4 text-start transition-colors cursor-pointer',
                    isSelected
                      ? 'border-brand-400 bg-brand-50/70 shadow-xs'
                      : 'border-border bg-surface-elevated hover:border-brand-200 hover:bg-surface-subtle/50',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-ink">
                      {t(`account:roles.${role.code}`, {
                        defaultValue: role.name,
                      })}
                    </span>
                    <Badge
                      variant={role.isSystem ? 'warning' : 'neutral'}
                      size="sm"
                    >
                      {role.isSystem
                        ? t('adminOps:roles.systemRoleBadge')
                        : t('adminOps:roles.customRoleBadge')}
                    </Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-ink-secondary">
                    {role.description}
                  </p>
                  <p className="mt-2 font-mono text-[11px] font-semibold text-brand-700">
                    {t('adminOps:roles.permissionsCount', {
                      count: role.permissions.length,
                    })}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Permissions Matrix */}
          <Card>
            <CardHeader className="flex flex-col gap-3 border-b border-border sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg">
                    {t(`account:roles.${activeRole.code}`, {
                      defaultValue: activeRole.name,
                    })}
                  </CardTitle>
                  <span
                    dir="ltr"
                    className="rounded-md bg-surface-subtle px-2 py-0.5 font-mono text-xs text-ink-muted"
                  >
                    {activeRole.code}
                  </span>
                </div>
                <CardDescription className="mt-1">
                  {activeRole.description}
                </CardDescription>
              </div>

              {canUpdateRoles ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!hasChanges || updatePermissionsMutation.isPending}
                    startIcon={<RotateCcw className="h-3.5 w-3.5" />}
                    onClick={() =>
                      setDraftPermissions([...activeRole.permissions])
                    }
                  >
                    {t('adminOps:roles.resetChanges')}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={!hasChanges}
                    loading={updatePermissionsMutation.isPending}
                    startIcon={<Save className="h-3.5 w-3.5" />}
                    onClick={() => setConfirmOpen(true)}
                  >
                    {t('adminOps:roles.saveChanges')}
                  </Button>
                </div>
              ) : null}
            </CardHeader>

            <CardContent className="space-y-6 pt-5">
              {activeRole.code === 'admin' ? (
                <Alert variant="warning">
                  {t('adminOps:roles.coreAdminLockedNote')}
                </Alert>
              ) : null}

              <div className="space-y-5">
                {groupedPermissions.map(([groupKey, perms]) => (
                  <section
                    key={groupKey}
                    className="rounded-xl border border-border bg-surface-subtle/30 p-4 space-y-3"
                  >
                    <h2 className="text-sm font-bold text-ink">
                      {t(`adminOps:roles.groups.${groupKey}`)}
                    </h2>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {perms.map((perm) => {
                        const checked = draftPermissions.includes(perm);
                        const locked =
                          activeRole.code === 'admin' &&
                          CORE_ADMIN_SET.has(perm);
                        const disabled = !canUpdateRoles || locked;

                        return (
                          <label
                            key={perm}
                            className={cn(
                              'flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors',
                              checked
                                ? 'border-brand-300 bg-brand-50/70'
                                : 'border-border bg-surface-elevated',
                              disabled
                                ? 'cursor-not-allowed opacity-80'
                                : 'cursor-pointer hover:border-brand-300',
                            )}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={disabled}
                                onChange={() => togglePermission(perm)}
                                className="h-4 w-4 rounded border-border-strong accent-brand-600"
                              />
                              <span
                                dir="ltr"
                                className="truncate font-mono font-medium text-ink"
                              >
                                {perm}
                              </span>
                            </span>
                            {locked ? (
                              <Lock
                                aria-hidden="true"
                                className="h-3.5 w-3.5 shrink-0 text-warning-600"
                              />
                            ) : null}
                          </label>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleConfirmSave()}
        title={t('adminOps:roles.confirmTitle')}
        description={t('adminOps:roles.confirmDescription')}
        confirmLabel={t('common:actions.confirm')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="primary"
      />
    </div>
  );
}
