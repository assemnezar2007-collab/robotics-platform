import { useEffect, useState } from 'react';
import { Award, CheckCircle2, Search, ShieldAlert } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { isApiClientError } from '../../../api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormField,
  Input,
  Skeleton,
} from '../../../components/ui';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { useVerifyCertificateQuery } from '../hooks/use-assessments';

export function CertificateVerifyPage() {
  const { code } = useParams<{ code?: string }>();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation(['assessments', 'errors']);

  const [inputCode, setInputCode] = useState(code ?? '');
  const [codeError, setCodeError] = useState<string | null>(null);
  useEffect(() => {
    setInputCode(code ?? '');
    if (code && code.trim().length < 4) {
      setCodeError(t('assessments:certificates.invalidCodeError'));
    } else {
      setCodeError(null);
    }
  }, [code, t]);

  const verifyQuery = useVerifyCertificateQuery(code);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputCode.trim().toUpperCase();
    if (trimmed.length < 4) {
      setCodeError(t('assessments:certificates.invalidCodeError'));
      return;
    }
    setCodeError(null);
    navigate(`/certificates/verify/${encodeURIComponent(trimmed)}`);
  };

  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'long',
    }).format(new Date(iso));

  const cert = verifyQuery.data;

  return (
    <div className="rp-container py-10">
      <div className="mx-auto max-w-2xl space-y-6 text-start">
        <div className="space-y-2">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-ink">
            <Award aria-hidden="true" className="h-6 w-6 text-brand-600" />
            <span>{t('assessments:certificates.verifyTitle')}</span>
          </h1>
          <p className="text-sm text-ink-secondary">
            {t('assessments:certificates.verifySubtitle')}
          </p>
        </div>

        <Card>
          <CardContent className="pt-6">
            <form
              onSubmit={handleSubmit}
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1">
                <FormField label={t('assessments:certificates.verifyInputLabel')}>
                  <Input
                    placeholder={t(
                      'assessments:certificates.verifyInputPlaceholder',
                    )}
                    value={inputCode}
                    onChange={(e) => setInputCode(e.target.value)}
                  />
                </FormField>
              </div>
              <Button type="submit" startIcon={<Search className="h-4 w-4" />}>
                {t('assessments:certificates.verifyButton')}
              </Button>
            </form>
          </CardContent>
        </Card>

        {codeError && <Alert variant="warning">{codeError}</Alert>}

        {code && verifyQuery.isLoading && (
          <Skeleton variant="rect" className="h-56 rounded-2xl" />
        )}

        {code && verifyQuery.isError && (
          <Alert variant="danger">
            {isApiClientError(verifyQuery.error) &&
            verifyQuery.error.status === 404
              ? t('assessments:certificates.notFoundError')
              : getLocalizedApiErrorMessage(verifyQuery.error, t)}
          </Alert>
        )}

        {cert && (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Badge
                  variant={cert.status === 'valid' ? 'success' : 'danger'}
                  dot
                >
                  {t(`assessments:certificates.statuses.${cert.status}`)}
                </Badge>
                <span className="font-mono text-xs font-semibold text-ink-muted">
                  {cert.certificateCode}
                </span>
              </div>
              <CardTitle className="mt-2 flex items-center gap-2 text-xl">
                {cert.status === 'valid' ? (
                  <CheckCircle2
                    aria-hidden="true"
                    className="h-6 w-6 text-success-700"
                  />
                ) : (
                  <ShieldAlert
                    aria-hidden="true"
                    className="h-6 w-6 text-danger-600"
                  />
                )}
                <span>
                  {cert.status === 'valid'
                    ? t('assessments:certificates.validBanner')
                    : t('assessments:certificates.revokedBanner')}
                </span>
              </CardTitle>
            </CardHeader>

            <CardContent className="space-y-3 text-sm">
              <div className="grid gap-3 rounded-xl border border-border bg-surface-subtle/40 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs text-ink-muted">
                    {t('assessments:certificates.recipientLabel')}
                  </p>
                  <p className="font-bold text-ink">{cert.recipientName}</p>
                </div>
                <div>
                  <p className="text-xs text-ink-muted">
                    {t('assessments:certificates.courseLabel')}
                  </p>
                  <p className="font-bold text-ink">{cert.courseTitle}</p>
                </div>
                <div>
                  <p className="text-xs text-ink-muted">
                    {t('assessments:certificates.instructorLabel')}
                  </p>
                  <p className="font-semibold text-ink">
                    {cert.instructorName}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-ink-muted">
                    {t('assessments:certificates.issuedLabel')}
                  </p>
                  <p className="font-semibold text-ink">
                    {formatDate(cert.issuedAt)}
                  </p>
                </div>
              </div>

              {cert.status === 'revoked' && cert.revocationReason && (
                <Alert
                  variant="danger"
                  title={t('assessments:certificates.revokedReasonLabel')}
                >
                  {cert.revocationReason}
                </Alert>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
