import { useState, type FormEvent } from 'react';
import { Eye, Filter, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { AuditLogResponseDto } from '@robotics-platform/shared';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Modal,
  Select,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui';
import { getCurrentLanguage } from '../../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../../lib/error-messages';
import { formatDate } from '../../../../lib/formatters';
import { useAuditLogsQuery } from '../hooks/use-admin-ops';

const RESOURCE_TYPE_OPTIONS = [
  '',
  'setting',
  'order',
  'payment_transaction',
  'coupon',
  'course',
  'product',
  'inventory',
  'certificate',
  'report_export',
  'user',
  'role',
] as const;

export function AdminAuditLogsPage() {
  const { t } = useTranslation(['adminOps', 'common']);
  const lang = getCurrentLanguage();

  const [actionDraft, setActionDraft] = useState('');
  const [resourceDraft, setResourceDraft] = useState('');
  const [appliedAction, setAppliedAction] = useState('');
  const [appliedResource, setAppliedResource] = useState('');
  const [page, setPage] = useState(1);
  const [selectedLog, setSelectedLog] = useState<AuditLogResponseDto | null>(
    null,
  );

  const query = useAuditLogsQuery({
    page,
    limit: 20,
    ...(appliedAction ? { action: appliedAction } : {}),
    ...(appliedResource ? { resourceType: appliedResource } : {}),
  });

  const handleApply = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedAction(actionDraft.trim());
    setAppliedResource(resourceDraft);
  };

  const handleReset = () => {
    setActionDraft('');
    setResourceDraft('');
    setAppliedAction('');
    setAppliedResource('');
    setPage(1);
  };

  const pagination = query.data?.pagination;
  const items = query.data?.items ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">
          {t('adminOps:auditLogs.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('adminOps:auditLogs.subtitle')}
        </p>
      </div>

      <Card>
        <CardContent className="pt-5">
          <form
            noValidate
            onSubmit={handleApply}
            className="flex flex-col gap-3 md:flex-row md:items-end"
          >
            <div className="flex-1">
              <label
                htmlFor="audit-action-input"
                className="mb-1 block text-xs font-semibold text-ink-muted"
              >
                {t('adminOps:auditLogs.columns.action')}
              </label>
              <Input
                id="audit-action-input"
                value={actionDraft}
                placeholder={t('adminOps:auditLogs.filters.actionPlaceholder')}
                onChange={(e) => setActionDraft(e.target.value)}
              />
            </div>

            <div className="w-full md:w-56">
              <label
                htmlFor="audit-resource-select"
                className="mb-1 block text-xs font-semibold text-ink-muted"
              >
                {t('adminOps:auditLogs.filters.resourceTypeLabel')}
              </label>
              <Select
                id="audit-resource-select"
                value={resourceDraft}
                options={RESOURCE_TYPE_OPTIONS.map((rt) => ({
                  value: rt,
                  label:
                    rt === ''
                      ? t('adminOps:auditLogs.filters.allResources')
                      : t(`adminOps:auditLogs.resourceTypes.${rt}`, {
                          defaultValue: rt,
                        }),
                }))}
                onChange={(e) => setResourceDraft(e.target.value)}
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                startIcon={<Filter className="h-4 w-4" />}
              >
                {t('adminOps:auditLogs.filters.apply')}
              </Button>
              <Button
                type="button"
                variant="outline"
                startIcon={<RotateCcw className="h-4 w-4" />}
                onClick={handleReset}
              >
                {t('adminOps:auditLogs.filters.reset')}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-5">
          {query.isLoading ? (
            <Skeleton className="h-56 rounded-xl" />
          ) : query.isError ? (
            <Alert variant="danger">
              {getLocalizedApiErrorMessage(query.error, t)}
            </Alert>
          ) : items.length === 0 ? (
            <EmptyState title={t('adminOps:auditLogs.empty')} />
          ) : (
            <div className="flex flex-col gap-4">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>
                        {t('adminOps:auditLogs.columns.timestamp')}
                      </TableHead>
                      <TableHead>
                        {t('adminOps:auditLogs.columns.action')}
                      </TableHead>
                      <TableHead>
                        {t('adminOps:auditLogs.columns.resource')}
                      </TableHead>
                      <TableHead>
                        {t('adminOps:auditLogs.columns.actor')}
                      </TableHead>
                      <TableHead>
                        {t('adminOps:auditLogs.columns.network')}
                      </TableHead>
                      <TableHead>
                        {t('adminOps:auditLogs.columns.details')}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell className="whitespace-nowrap text-xs text-ink-secondary">
                          {formatDate(log.createdAt, lang, {
                            dateStyle: 'short',
                            timeStyle: 'medium',
                          })}
                        </TableCell>
                        <TableCell>
                          <Badge variant="info" className="font-mono" dir="ltr">
                            {log.action}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-semibold text-ink">
                            {t(
                              `adminOps:auditLogs.resourceTypes.${log.resourceType}`,
                              { defaultValue: log.resourceType },
                            )}
                          </span>
                          {log.resourceId && (
                            <span
                              dir="ltr"
                              className="block font-mono text-ink-muted"
                            >
                              {log.resourceId}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {log.actorId ? (
                            <span dir="ltr" className="block font-mono text-ink">
                              {log.actorId}
                            </span>
                          ) : (
                            <span className="block font-semibold text-ink">
                              {t('adminOps:auditLogs.systemActor')}
                            </span>
                          )}
                          <div className="mt-1 flex flex-wrap gap-1">
                            {log.actorRoles.map((role) => (
                              <Badge key={role} variant="neutral" size="sm">
                                {t(`adminOps:auditLogs.roles.${role}`, {
                                  defaultValue: role,
                                })}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell
                          dir="ltr"
                          className="font-mono text-xs text-ink-muted"
                        >
                          <div>{log.ipAddress ?? '—'}</div>
                          {log.requestId && (
                            <div className="truncate max-w-36">
                              {log.requestId}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <Button
                            size="sm"
                            variant="outline"
                            startIcon={<Eye className="h-3.5 w-3.5" />}
                            onClick={() => setSelectedLog(log)}
                          >
                            {t('adminOps:auditLogs.inspectButton')}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {pagination && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-ink-secondary">
                  <span>
                    {t('adminOps:auditLogs.pagination.pageOf', {
                      page: pagination.page,
                      totalPages: pagination.totalPages,
                      total: pagination.total,
                    })}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!pagination.hasPrev}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      {t('adminOps:auditLogs.pagination.previous')}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!pagination.hasNext}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      {t('adminOps:auditLogs.pagination.next')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Modal
        open={selectedLog !== null}
        onClose={() => setSelectedLog(null)}
        title={t('adminOps:auditLogs.modalTitle')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        size="lg"
      >
        {selectedLog && (
          <div className="flex flex-col gap-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info" className="font-mono" dir="ltr">
                {selectedLog.action}
              </Badge>
              <span className="text-xs font-semibold text-ink">
                {t(
                  `adminOps:auditLogs.resourceTypes.${selectedLog.resourceType}`,
                  { defaultValue: selectedLog.resourceType },
                )}
              </span>
              {selectedLog.resourceId && (
                <span dir="ltr" className="font-mono text-xs text-ink-muted">
                  {selectedLog.resourceId}
                </span>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <p className="mb-1 text-xs font-semibold text-ink-muted">
                  {t('adminOps:auditLogs.beforeLabel')}
                </p>
                {selectedLog.before ? (
                  <pre
                    dir="ltr"
                    className="max-h-64 overflow-auto rounded-lg border border-border bg-surface-subtle p-3 text-xs font-mono text-ink"
                  >
                    {JSON.stringify(selectedLog.before, null, 2)}
                  </pre>
                ) : (
                  <p className="text-xs text-ink-muted">
                    {t('adminOps:auditLogs.noSnapshot')}
                  </p>
                )}
              </div>

              <div>
                <p className="mb-1 text-xs font-semibold text-ink-muted">
                  {t('adminOps:auditLogs.afterLabel')}
                </p>
                {selectedLog.after ? (
                  <pre
                    dir="ltr"
                    className="max-h-64 overflow-auto rounded-lg border border-border bg-surface-subtle p-3 text-xs font-mono text-ink"
                  >
                    {JSON.stringify(selectedLog.after, null, 2)}
                  </pre>
                ) : (
                  <p className="text-xs text-ink-muted">
                    {t('adminOps:auditLogs.noSnapshot')}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
