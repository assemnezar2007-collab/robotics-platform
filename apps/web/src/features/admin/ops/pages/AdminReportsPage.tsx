import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  PERMISSIONS,
  REPORT_TYPES,
  type Permission,
  type ReportExportFormat,
  type ReportType,
} from '@robotics-platform/shared';
import { useAuth } from '../../../../auth';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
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
import { formatDate } from '../../../../lib/formatters';
import { downloadReportExportFile } from '../api/admin-ops.api';
import {
  useAdminReportQuery,
  useCreateReportExportMutation,
  useReportExportsQuery,
} from '../hooks/use-admin-ops';

const REPORT_PERMISSIONS_MAP: Readonly<
  Record<ReportType, readonly Permission[]>
> = {
  sales: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ORDERS_READ_ANY],
  coupons: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ORDERS_READ_ANY],
  inventory: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.INVENTORY_READ_ANY],
  enrollments: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ENROLLMENTS_READ_ANY],
  certificates: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.ENROLLMENTS_READ_ANY],
  instructors: [PERMISSIONS.AUDIT_READ_ANY, PERMISSIONS.COURSES_PUBLISH],
};

export function AdminReportsPage() {
  const { t } = useTranslation(['adminOps', 'common']);
  const lang = getCurrentLanguage();
  const { hasAnyPermission, getAccessToken, refreshSession } = useAuth();
  const { notify } = useToast();

  const allowedTypes = useMemo(
    () =>
      REPORT_TYPES.filter((type) =>
        hasAnyPermission([...REPORT_PERMISSIONS_MAP[type]]),
      ),
    [hasAnyPermission],
  );

  const [selectedType, setSelectedType] = useState<ReportType>(
    allowedTypes[0] ?? 'sales',
  );
  const [days, setDays] = useState<number>(30);
  const [exportingFormat, setExportingFormat] =
    useState<ReportExportFormat | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const effectiveType = allowedTypes.includes(selectedType)
    ? selectedType
    : (allowedTypes[0] ?? 'sales');

  const reportQuery = useAdminReportQuery(
    effectiveType,
    days,
    100,
    allowedTypes.length > 0,
  );
  const exportsQuery = useReportExportsQuery(allowedTypes.length > 0);
  const createExportMutation = useCreateReportExportMutation();

  const handleExport = async (format: ReportExportFormat) => {
    setExportingFormat(format);
    try {
      await createExportMutation.mutateAsync({
        reportType: effectiveType,
        dto: { format, days, limit: 200 },
      });
      notify({
        variant: 'success',
        title: t('adminOps:reports.exportCreated'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDownload = async (exportId: string, fileName: string) => {
    setDownloadingId(exportId);
    try {
      await downloadReportExportFile({
        exportId,
        fileName,
        getAccessToken,
        refreshSession,
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: t('adminOps:reports.downloadFailed'),
        description: getLocalizedApiErrorMessage(error, t),
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const reportTypeOptions = allowedTypes.map((type) => ({
    value: type,
    label: t(`adminOps:reports.types.${type}`),
  }));

  const periodOptions = [
    { value: '7', label: t('adminOps:reports.periods.7') },
    { value: '30', label: t('adminOps:reports.periods.30') },
    { value: '90', label: t('adminOps:reports.periods.90') },
    { value: '365', label: t('adminOps:reports.periods.365') },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">
          {t('adminOps:reports.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('adminOps:reports.subtitle')}
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 pt-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="report-type-select"
                className="mb-1 block text-xs font-semibold text-ink-muted"
              >
                {t('adminOps:reports.reportTypeLabel')}
              </label>
              <Select
                id="report-type-select"
                value={effectiveType}
                options={reportTypeOptions}
                onChange={(e) => setSelectedType(e.target.value as ReportType)}
              />
            </div>

            <div>
              <label
                htmlFor="report-period-select"
                className="mb-1 block text-xs font-semibold text-ink-muted"
              >
                {t('adminOps:reports.periodLabel')}
              </label>
              <Select
                id="report-period-select"
                value={String(days)}
                options={periodOptions}
                onChange={(e) => setDays(Number(e.target.value) || 30)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={exportingFormat !== null && exportingFormat !== 'csv'}
              loading={exportingFormat === 'csv'}
              startIcon={<FileSpreadsheet className="h-4 w-4" />}
              onClick={() => void handleExport('csv')}
            >
              {t('adminOps:reports.actions.exportCsv')}
            </Button>
            <Button
              variant="primary"
              disabled={exportingFormat !== null && exportingFormat !== 'pdf'}
              loading={exportingFormat === 'pdf'}
              startIcon={<FileText className="h-4 w-4" />}
              onClick={() => void handleExport('pdf')}
            >
              {t('adminOps:reports.actions.exportPdf')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t('adminOps:reports.previewTitle')}</CardTitle>
          {reportQuery.data && (
            <span className="text-xs text-ink-muted">
              {t('adminOps:reports.generatedAt')}:{' '}
              {formatDate(reportQuery.data.generatedAt, lang, {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </span>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {reportQuery.isLoading ? (
            <Skeleton className="h-48 rounded-xl" />
          ) : reportQuery.isError ? (
            <Alert variant="danger">
              {getLocalizedApiErrorMessage(reportQuery.error, t)}
            </Alert>
          ) : reportQuery.data ? (
            <>
              {Object.keys(reportQuery.data.summary).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(reportQuery.data.summary).map(
                    ([key, val]) => (
                      <Badge key={key} variant="neutral">
                        {t(`adminOps:reports.summaryLabels.${key}`, {
                          defaultValue: key,
                        })}
                        : {String(val)}
                      </Badge>
                    ),
                  )}
                </div>
              )}

              {reportQuery.data.rows.length === 0 ? (
                <EmptyState title={t('adminOps:reports.emptyRows')} />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {reportQuery.data.columns.map((col) => (
                          <TableHead key={col.key}>
                            {t(`adminOps:reports.columns.${col.key}`, {
                              defaultValue: col.label,
                            })}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {reportQuery.data.rows.map((row, idx) => (
                        <TableRow key={idx}>
                          {reportQuery.data.columns.map((col) => {
                            const val = row[col.key];
                            return (
                              <TableCell key={col.key}>
                                {val === null || val === undefined
                                  ? '—'
                                  : typeof val === 'boolean'
                                    ? val
                                      ? t('adminOps:reports.booleanYes')
                                      : t('adminOps:reports.booleanNo')
                                    : String(val)}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('adminOps:reports.historyTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {exportsQuery.isLoading ? (
            <Skeleton className="h-32 rounded-xl" />
          ) : exportsQuery.isError ? (
            <Alert variant="danger">
              {getLocalizedApiErrorMessage(exportsQuery.error, t)}
            </Alert>
          ) : (exportsQuery.data ?? []).length === 0 ? (
            <EmptyState title={t('adminOps:reports.historyEmpty')} />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      {t('adminOps:reports.historyColumns.fileName')}
                    </TableHead>
                    <TableHead>
                      {t('adminOps:reports.historyColumns.type')}
                    </TableHead>
                    <TableHead>
                      {t('adminOps:reports.historyColumns.format')}
                    </TableHead>
                    <TableHead>
                      {t('adminOps:reports.historyColumns.rows')}
                    </TableHead>
                    <TableHead>
                      {t('adminOps:reports.historyColumns.createdAt')}
                    </TableHead>
                    <TableHead>
                      {t('adminOps:reports.historyColumns.expiresAt')}
                    </TableHead>
                    <TableHead>
                      {t('adminOps:reports.historyColumns.action')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(exportsQuery.data ?? []).map((item) => (
                    <TableRow key={item.id}>
                      <TableCell dir="ltr" className="font-mono text-xs">
                        {item.fileName}
                      </TableCell>
                      <TableCell>
                        {t(`adminOps:reports.types.${item.reportType}`)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={item.format === 'pdf' ? 'info' : 'neutral'}
                        >
                          {item.format.toUpperCase()}
                        </Badge>
                      </TableCell>
                      <TableCell>{item.rowCount}</TableCell>
                      <TableCell className="text-xs text-ink-secondary">
                        {formatDate(item.createdAt, lang, {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </TableCell>
                      <TableCell className="text-xs text-ink-secondary">
                        {formatDate(item.expiresAt, lang, {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          loading={downloadingId === item.id}
                          startIcon={<Download className="h-3.5 w-3.5" />}
                          onClick={() =>
                            void handleDownload(item.id, item.fileName)
                          }
                        >
                          {downloadingId === item.id
                            ? t('adminOps:reports.actions.downloading')
                            : t('adminOps:reports.actions.download')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
