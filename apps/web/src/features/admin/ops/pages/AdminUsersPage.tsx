import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Edit3,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  ASSIGNABLE_ROLES,
  PERMISSIONS,
  USER_STATUSES,
  type AssignableRole,
  type PreferredLanguage,
  type PublicUserDto,
  type UserStatus,
} from '@robotics-platform/shared';
import { useAuth } from '../../../../auth';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  FormField,
  Input,
  Modal,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '../../../../components/ui';
import { getCurrentLanguage } from '../../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../../lib/error-messages';
import type { AdminUsersFilterParams } from '../api/admin-ops.api';
import {
  useAdminUsersQuery,
  useUpdateAdminUserMutation,
  useUpdateAdminUserRolesMutation,
  useUpdateAdminUserStatusMutation,
} from '../hooks/use-admin-ops';

function statusBadgeVariant(
  status: UserStatus,
): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'pending_verification') return 'warning';
  if (status === 'suspended') return 'danger';
  return 'neutral';
}

export function AdminUsersPage() {
  const { t } = useTranslation(['adminOps', 'account', 'common']);
  const lang = getCurrentLanguage();
  const { hasPermission } = useAuth();
  const { notify } = useToast();

  const canUpdateProfile = hasPermission(PERMISSIONS.USERS_UPDATE_ANY);
  const canUpdateStatus = hasPermission(PERMISSIONS.USERS_STATUS_UPDATE);
  const canAssignRoles = hasPermission(PERMISSIONS.USERS_ROLES_ASSIGN);

  const [searchText, setSearchText] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [sort, setSort] =
    useState<NonNullable<AdminUsersFilterParams['sort']>>('-createdAt');
  const [page, setPage] = useState(1);

  const [editingUser, setEditingUser] = useState<PublicUserDto | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLang, setEditLang] = useState<PreferredLanguage>('ar');

  const [statusUser, setStatusUser] = useState<PublicUserDto | null>(null);
  const [statusReason, setStatusReason] = useState('');

  const [rolesUser, setRolesUser] = useState<PublicUserDto | null>(null);
  const [selectedRoles, setSelectedRoles] = useState<AssignableRole[]>([]);
  const [rolesError, setRolesError] = useState<string | null>(null);

  const usersQuery = useAdminUsersQuery({
    page,
    limit: 20,
    q: searchText.trim() || undefined,
    role: (roleFilter as AssignableRole) || undefined,
    status: (statusFilter as UserStatus) || undefined,
    sort,
  });

  const updateUserMutation = useUpdateAdminUserMutation();
  const updateStatusMutation = useUpdateAdminUserStatusMutation();
  const updateRolesMutation = useUpdateAdminUserRolesMutation();

  const openEditModal = (u: PublicUserDto) => {
    setEditingUser(u);
    setEditFirstName(u.firstName);
    setEditLastName(u.lastName);
    setEditPhone(u.phone ?? '');
    setEditLang(u.preferredLanguage);
  };

  const openStatusModal = (u: PublicUserDto) => {
    setStatusUser(u);
    setStatusReason('');
  };

  const openRolesModal = (u: PublicUserDto) => {
    setRolesUser(u);
    setSelectedRoles([...u.roles]);
    setRolesError(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    try {
      await updateUserMutation.mutateAsync({
        userId: editingUser.id,
        dto: {
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
          phone: editPhone.trim() ? editPhone.trim() : null,
          preferredLanguage: editLang,
        },
      });
      notify({
        variant: 'success',
        title: t('adminOps:users.detailModal.saveSuccess'),
      });
      setEditingUser(null);
    } catch (err) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(err, t),
      });
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!statusUser) return;
    const nextStatus = statusUser.status === 'suspended' ? 'active' : 'suspended';
    try {
      await updateStatusMutation.mutateAsync({
        userId: statusUser.id,
        dto: {
          status: nextStatus,
          reason: statusReason.trim() || undefined,
        },
      });
      notify({
        variant: 'success',
        title: t('adminOps:users.statusModal.updatedSuccess'),
      });
      setStatusUser(null);
    } catch (err) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(err, t),
      });
    }
  };

  const toggleRole = (role: AssignableRole) => {
    setRolesError(null);
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  const handleSaveRoles = async () => {
    if (!rolesUser) return;
    if (selectedRoles.length === 0) {
      setRolesError(t('adminOps:users.rolesModal.atLeastOneRole'));
      return;
    }
    try {
      await updateRolesMutation.mutateAsync({
        userId: rolesUser.id,
        dto: { roles: selectedRoles },
      });
      notify({
        variant: 'success',
        title: t('adminOps:users.rolesModal.updatedSuccess'),
      });
      setRolesUser(null);
    } catch (err) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(err, t),
      });
    }
  };

  const users = usersQuery.data?.items ?? [];
  const pagination = usersQuery.data?.pagination;

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">
          {t('adminOps:users.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('adminOps:users.subtitle')}
        </p>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <SearchInput
            value={searchText}
            onValueChange={(val) => {
              setSearchText(val);
              setPage(1);
            }}
            placeholder={t('adminOps:users.searchPlaceholder')}
            clearLabel={t('common:actions.clearSearch')}
            aria-label={t('adminOps:users.searchPlaceholder')}
          />

          <Select
            aria-label={t('adminOps:users.roleFilterLabel')}
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: t('adminOps:users.allRoles') },
              ...ASSIGNABLE_ROLES.map((role) => ({
                value: role,
                label: t(`account:roles.${role}`),
              })),
            ]}
          />

          <Select
            aria-label={t('adminOps:users.statusFilterLabel')}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: t('adminOps:users.allStatuses') },
              ...USER_STATUSES.map((st) => ({
                value: st,
                label: t(`account:statuses.${st}`),
              })),
            ]}
          />

          <Select
            aria-label={t('adminOps:users.sortLabel')}
            value={sort}
            onChange={(e) => {
              setSort(
                e.target.value as NonNullable<AdminUsersFilterParams['sort']>,
              );
              setPage(1);
            }}
            options={[
              { value: '-createdAt', label: t('adminOps:users.sorts.newest') },
              { value: 'createdAt', label: t('adminOps:users.sorts.oldest') },
              { value: 'firstName', label: t('adminOps:users.sorts.nameAsc') },
              { value: 'email', label: t('adminOps:users.sorts.emailAsc') },
            ]}
          />
        </CardContent>
      </Card>

      {/* Users Table */}
      <Card>
        <CardContent className="pt-5 space-y-4">
          {usersQuery.isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : usersQuery.isError ? (
            <Alert variant="danger">
              {getLocalizedApiErrorMessage(usersQuery.error, t)}
            </Alert>
          ) : users.length === 0 ? (
            <EmptyState
              icon={<Users className="h-6 w-6" />}
              title={t('adminOps:users.empty')}
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('adminOps:users.columns.user')}</TableHead>
                      <TableHead>{t('adminOps:users.columns.roles')}</TableHead>
                      <TableHead>{t('adminOps:users.columns.status')}</TableHead>
                      <TableHead>{t('adminOps:users.columns.language')}</TableHead>
                      <TableHead>{t('adminOps:users.columns.joined')}</TableHead>
                      <TableHead>{t('adminOps:users.columns.actions')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell>
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">
                              {u.firstName} {u.lastName}
                            </p>
                            <p
                              dir="ltr"
                              className="font-mono text-xs text-ink-muted"
                            >
                              {u.email}
                            </p>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {u.roles.map((r) => (
                              <Badge key={r} variant="brand" size="sm">
                                {t(`account:roles.${r}`)}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={statusBadgeVariant(u.status)}
                            size="sm"
                            dot
                          >
                            {t(`account:statuses.${u.status}`)}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs font-medium text-ink-secondary">
                          {u.preferredLanguage === 'ar'
                            ? t('common:language.arabic')
                            : t('common:language.english')}
                        </TableCell>
                        <TableCell className="text-xs text-ink-muted whitespace-nowrap">
                          {new Date(u.createdAt).toLocaleDateString(
                            lang === 'ar' ? 'ar-EG' : 'en-US',
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {canUpdateProfile ? (
                              <Button
                                size="sm"
                                variant="outline"
                                startIcon={<Edit3 className="h-3.5 w-3.5" />}
                                onClick={() => openEditModal(u)}
                              >
                                {t('adminOps:users.actions.edit')}
                              </Button>
                            ) : null}
                            {canAssignRoles ? (
                              <Button
                                size="sm"
                                variant="outline"
                                startIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                                onClick={() => openRolesModal(u)}
                              >
                                {t('adminOps:users.actions.roles')}
                              </Button>
                            ) : null}
                            {canUpdateStatus ? (
                              <Button
                                size="sm"
                                variant={
                                  u.status === 'suspended' ? 'primary' : 'danger'
                                }
                                startIcon={
                                  u.status === 'suspended' ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : (
                                    <Ban className="h-3.5 w-3.5" />
                                  )
                                }
                                onClick={() => openStatusModal(u)}
                              >
                                {u.status === 'suspended'
                                  ? t('adminOps:users.actions.activate')
                                  : t('adminOps:users.actions.suspend')}
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {pagination ? (
                <Pagination
                  page={pagination.page}
                  totalPages={pagination.totalPages}
                  totalItems={pagination.total}
                  onPageChange={setPage}
                  previousLabel={t('common:actions.previous')}
                  nextLabel={t('common:actions.next')}
                  summaryText={t('adminOps:users.pagination.pageOf', {
                    page: pagination.page,
                    totalPages: pagination.totalPages,
                    total: pagination.total,
                  })}
                />
              ) : null}
            </>
          )}
        </CardContent>
      </Card>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={t('adminOps:users.detailModal.title')}
        closeButtonLabel={t('common:a11y.closeDialog')}
      >
        {editingUser ? (
          <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
            <div className="rounded-xl border border-border bg-surface-subtle/60 p-3 text-xs">
              <p dir="ltr" className="font-mono font-semibold text-ink">
                {editingUser.email}
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label={t('adminOps:users.detailModal.firstName')} required>
                <Input
                  value={editFirstName}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t('adminOps:users.detailModal.lastName')} required>
                <Input
                  value={editLastName}
                  onChange={(e) => setEditLastName(e.target.value)}
                  required
                />
              </FormField>
            </div>
            <FormField label={t('adminOps:users.detailModal.phone')}>
              <Input
                dir="ltr"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="+201012345678"
              />
            </FormField>
            <FormField label={t('adminOps:users.detailModal.preferredLanguage')}>
              <Select
                value={editLang}
                onChange={(e) =>
                  setEditLang(e.target.value as PreferredLanguage)
                }
                options={[
                  { value: 'ar', label: t('common:language.arabic') },
                  { value: 'en', label: t('common:language.english') },
                ]}
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingUser(null)}
              >
                {t('common:actions.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={updateUserMutation.isPending}
              >
                {t('common:actions.save')}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* Status Change Modal */}
      <Modal
        open={Boolean(statusUser)}
        onClose={() => setStatusUser(null)}
        title={
          statusUser?.status === 'suspended'
            ? t('adminOps:users.statusModal.activateTitle')
            : t('adminOps:users.statusModal.suspendTitle')
        }
        description={
          statusUser?.status === 'suspended'
            ? t('adminOps:users.statusModal.activateDescription')
            : t('adminOps:users.statusModal.suspendDescription')
        }
        closeButtonLabel={t('common:a11y.closeDialog')}
      >
        {statusUser ? (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-ink">
              {statusUser.firstName} {statusUser.lastName}{' '}
              <span dir="ltr" className="font-mono text-xs text-ink-muted">
                ({statusUser.email})
              </span>
            </p>
            <FormField label={t('adminOps:users.statusModal.reasonLabel')}>
              <Input
                value={statusReason}
                onChange={(e) => setStatusReason(e.target.value)}
                placeholder={t('adminOps:users.statusModal.reasonPlaceholder')}
              />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStatusUser(null)}
              >
                {t('common:actions.cancel')}
              </Button>
              <Button
                type="button"
                variant={statusUser.status === 'suspended' ? 'primary' : 'danger'}
                loading={updateStatusMutation.isPending}
                onClick={() => void handleConfirmStatusChange()}
              >
                {statusUser.status === 'suspended'
                  ? t('adminOps:users.statusModal.confirmActivate')
                  : t('adminOps:users.statusModal.confirmSuspend')}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Role Assignment Modal */}
      <Modal
        open={Boolean(rolesUser)}
        onClose={() => setRolesUser(null)}
        title={t('adminOps:users.rolesModal.title')}
        description={t('adminOps:users.rolesModal.description')}
        closeButtonLabel={t('common:a11y.closeDialog')}
      >
        {rolesUser ? (
          <div className="space-y-4">
            <div className="space-y-2">
              {ASSIGNABLE_ROLES.map((role) => {
                const checked = selectedRoles.includes(role);
                return (
                  <label
                    key={role}
                    className="flex cursor-pointer items-center justify-between rounded-xl border border-border p-3 transition-colors hover:bg-surface-subtle/60"
                  >
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleRole(role)}
                        className="h-4 w-4 rounded border-border-strong accent-brand-600"
                      />
                      <span className="text-sm font-semibold text-ink">
                        {t(`account:roles.${role}`)}
                      </span>
                    </span>
                    <span dir="ltr" className="font-mono text-xs text-ink-muted">
                      {role}
                    </span>
                  </label>
                );
              })}
            </div>

            {rolesError ? <Alert variant="danger">{rolesError}</Alert> : null}

            <div className="flex items-center justify-between gap-2 pt-2">
              <span className="text-xs text-ink-muted">
                {t('adminOps:users.rolesModal.selectedCount', {
                  count: selectedRoles.length,
                })}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRolesUser(null)}
                >
                  {t('common:actions.cancel')}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  loading={updateRolesMutation.isPending}
                  onClick={() => void handleSaveRoles()}
                >
                  {t('adminOps:users.rolesModal.saveCta')}
                </Button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
