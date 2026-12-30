import { Award, CheckCircle2, ExternalLink, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { useMyEnrollmentsQuery } from '../../courses/hooks/use-courses';
import {
  useClaimCertificateMutation,
  useMyCertificatesQuery,
} from '../hooks/use-assessments';

export function MyCertificatesPage() {
  const { t, i18n } = useTranslation(['assessments', 'errors', 'lms']);
  const { notify } = useToast();

  const certsQuery = useMyCertificatesQuery();
  const enrollmentsQuery = useMyEnrollmentsQuery();
  const claimMutation = useClaimCertificateMutation();

  const certificates = certsQuery.data ?? [];
  const enrollments = enrollmentsQuery.data ?? [];
  const certCourseIds = new Set(certificates.map((c) => c.courseId));
  const claimableEnrollments = enrollments.filter(
    (e) =>
      !certCourseIds.has(e.courseId) &&
      (e.status === 'active' || e.status === 'completed'),
  );

  const handleClaim = async (courseId: string) => {
    try {
      await claimMutation.mutateAsync(courseId);
      notify({
        variant: 'success',
        title: t('assessments:certificates.claimedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
    }).format(new Date(iso));

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">
          {t('assessments:certificates.myTitle')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('assessments:certificates.mySubtitle')}
        </p>
      </div>

      {certsQuery.isLoading ? (
        <Skeleton variant="rect" className="h-40 rounded-2xl" />
      ) : certsQuery.isError ? (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(certsQuery.error, t)}
        </Alert>
      ) : certificates.length === 0 ? (
        <EmptyState
          icon={<Award className="h-6 w-6" />}
          title={t('assessments:certificates.emptyTitle')}
          description={t('assessments:certificates.emptyDescription')}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {certificates.map((cert) => (
            <Card key={cert.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge
                    variant={cert.status === 'valid' ? 'success' : 'danger'}
                    dot
                  >
                    {t(`assessments:certificates.statuses.${cert.status}`)}
                  </Badge>
                  <span className="font-mono text-xs text-ink-muted">
                    {cert.certificateCode}
                  </span>
                </div>
                <CardTitle className="mt-2 flex items-center gap-2 text-lg">
                  {cert.status === 'valid' ? (
                    <CheckCircle2
                      aria-hidden="true"
                      className="h-5 w-5 shrink-0 text-success-700"
                    />
                  ) : (
                    <ShieldAlert
                      aria-hidden="true"
                      className="h-5 w-5 shrink-0 text-danger-600"
                    />
                  )}
                  <span>{cert.courseTitle}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-ink-secondary">
                <p>
                  <strong>{t('assessments:certificates.recipientLabel')}:</strong>{' '}
                  {cert.recipientName}
                </p>
                <p>
                  <strong>{t('assessments:certificates.instructorLabel')}:</strong>{' '}
                  {cert.instructorName}
                </p>
                <p>
                  <strong>{t('assessments:certificates.issuedLabel')}:</strong>{' '}
                  {formatDate(cert.issuedAt)}
                </p>
                {cert.status === 'revoked' && cert.revocationReason && (
                  <Alert variant="danger">
                    <strong>
                      {t('assessments:certificates.revokedReasonLabel')}:
                    </strong>{' '}
                    {cert.revocationReason}
                  </Alert>
                )}
                <div className="pt-2">
                  <Link
                    to={`/certificates/verify/${encodeURIComponent(cert.certificateCode)}`}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
                  >
                    <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                    <span>{t('assessments:certificates.verifyLink')}</span>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {claimableEnrollments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t('assessments:certificates.claimSectionTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {claimableEnrollments.map((enr) => (
              <div
                key={enr.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle/40 px-4 py-3"
              >
                <div className="space-y-1">
                  <p className="font-mono text-xs text-ink-muted">
                    {enr.courseId}
                  </p>
                  <Badge variant="brand" size="sm">
                    {t('lms:player.progressLabel', { pct: enr.progressPct })}
                  </Badge>
                </div>
                <Button
                  size="sm"
                  startIcon={<Award className="h-4 w-4" />}
                  loading={
                    claimMutation.isPending &&
                    claimMutation.variables === enr.courseId
                  }
                  onClick={() => void handleClaim(enr.courseId)}
                >
                  {t('assessments:certificates.claimButton')}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
