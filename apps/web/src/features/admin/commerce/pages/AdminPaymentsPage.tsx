import { useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Download, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  MANUAL_REVIEW_STATUSES,
  PERMISSIONS,
  adminVerifyManualPaymentRequestSchema,
  type ManualReviewStatus,
  type PaymentTransactionDto,
} from '@robotics-platform/shared';
import { resolveApiUrl } from '../../../../api';
import { useAuth } from '../../../../auth';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  FormField,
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
  useToast,
} from '../../../../components/ui';
import { getCurrentLanguage } from '../../../../i18n';
import {
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../../lib/error-messages';
import { formatEgp } from '../../../../lib/formatters';
import { isSafeAssetUrl } from '../../../../lib/safe-url';
import { generateIdempotencyKey } from '../../../commerce/api/commerce.api';
import {
  useAdminManualReviewsQuery,
  useAdminVerifyManualPaymentMutation,
  useCommerceApi,
} from '../../../commerce/hooks/use-commerce';

export function AdminPaymentsPage() {
  const { t, i18n } = useTranslation(['commerce', 'common', 'validation', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { hasPermission } = useAuth();
  const { notify } = useToast();
  const commerceApi = useCommerceApi();

  const canVerifyManual = hasPermission(PERMISSIONS.PAYMENTS_MANUAL_VERIFY);
  const canReadReceipts = hasPermission(PERMISSIONS.PAYMENTS_RECEIPT_READ_ANY);

  const [statusFilter, setStatusFilter] = useState<ManualReviewStatus | ''>(
    'pending_review',
  );
  const reviewsQuery = useAdminManualReviewsQuery({
    reviewStatus: statusFilter || undefined,
    limit: 50,
  });
  const verifyMutation = useAdminVerifyManualPaymentMutation();

  const [activeTx, setActiveTx] = useState<PaymentTransactionDto | null>(null);
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve');
  const [reviewNote, setReviewNote] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const verifyKeyRef = useRef<string>(generateIdempotencyKey());

  const reviews = reviewsQuery.data?.items ?? [];

  const openVerifyModal = (tx: PaymentTransactionDto) => {
    setActiveTx(tx);
    setDecision('approve');
    setReviewNote('');
    setRejectionReason('');
    setFieldErrors({});
    setFormError(null);
    verifyKeyRef.current = generateIdempotencyKey();
  };

  const handleInspectReceipt = async (txId: string) => {
    try {
      const { downloadUrl } =
        await commerceApi.getManualReceiptDownloadUrl(txId);
      if (isSafeAssetUrl(downloadUrl)) {
        const resolved = downloadUrl.startsWith('/')
          ? resolveApiUrl(downloadUrl)
          : downloadUrl;
        window.open(resolved, '_blank', 'noopener,noreferrer');
      }
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleVerifySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeTx || !canVerifyManual) return;
    setFormError(null);

    const parsed = adminVerifyManualPaymentRequestSchema.safeParse({
      decision,
      reviewNote,
      ...(decision === 'reject' ? { rejectionReason } : {}),
    });
    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    try {
      await verifyMutation.mutateAsync({
        txId: activeTx.id,
        dto: parsed.data,
        idempotencyKey: verifyKeyRef.current,
      });
      notify({
        variant: 'success',
        title: t('commerce:admin.verifySuccess'),
      });
      setActiveTx(null);
    } catch (error) {
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">
            {t('commerce:admin.paymentsTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('commerce:admin.paymentsSubtitle')}
          </p>
        </div>

        <div className="w-56">
          <Select
            aria-label={t('commerce:admin.columns.reviewStatus')}
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as ManualReviewStatus | '')
            }
            options={[
              { value: '', label: t('commerce:admin.filterAllStatuses') },
              ...MANUAL_REVIEW_STATUSES.map((st) => ({
                value: st,
                label: t(`commerce:admin.reviewStatuses.${st}`),
              })),
            ]}
          />
        </div>
      </div>

      {reviewsQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {reviewsQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(reviewsQuery.error, t)}
        </Alert>
      )}

      {!reviewsQuery.isLoading &&
        !reviewsQuery.isError &&
        reviews.length === 0 && (
          <EmptyState
            icon={<ShieldCheck className="h-6 w-6" />}
            title={t('commerce:admin.emptyReviews')}
            description={t('commerce:admin.paymentsSubtitle')}
          />
        )}

      {!reviewsQuery.isLoading &&
        !reviewsQuery.isError &&
        reviews.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('commerce:admin.columns.reference')}</TableHead>
                <TableHead>{t('commerce:admin.columns.total')}</TableHead>
                <TableHead>{t('commerce:admin.columns.reviewStatus')}</TableHead>
                <TableHead>{t('commerce:admin.columns.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reviews.map((tx) => (
                <TableRow key={tx.id}>
                  <TableCell>
                    <p className="font-mono font-bold text-ink">
                      {tx.manualReview?.transactionReference ?? '—'}
                    </p>
                    {tx.manualReview?.senderIdentifier && (
                      <p className="text-xs text-ink-muted">
                        {tx.manualReview.senderIdentifier}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="font-mono font-semibold">
                    {formatEgp(tx.amount, language)}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        tx.manualReview?.reviewStatus === 'approved'
                          ? 'success'
                          : tx.manualReview?.reviewStatus === 'rejected'
                            ? 'danger'
                            : 'warning'
                      }
                      dot
                    >
                      {t(
                        `commerce:admin.reviewStatuses.${tx.manualReview?.reviewStatus ?? 'awaiting_submission'}`,
                      )}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      {canReadReceipts && tx.manualReview?.hasReceipt && (
                        <Button
                          size="sm"
                          variant="outline"
                          startIcon={<Download className="h-3.5 w-3.5" />}
                          onClick={() => void handleInspectReceipt(tx.id)}
                        >
                          {t('commerce:admin.inspectReceipt')}
                        </Button>
                      )}
                      {canVerifyManual &&
                        tx.manualReview?.reviewStatus === 'pending_review' && (
                          <Button
                            size="sm"
                            variant="primary"
                            startIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                            onClick={() => openVerifyModal(tx)}
                          >
                            {t('commerce:admin.verifyAction')}
                          </Button>
                        )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

      <Modal
        open={activeTx !== null}
        onClose={() => !verifyMutation.isPending && setActiveTx(null)}
        title={t('commerce:admin.verifyAction')}
        description={activeTx?.manualReview?.transactionReference ?? undefined}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={verifyMutation.isPending}
      >
        <form
          noValidate
          onSubmit={(e) => void handleVerifySubmit(e)}
          className="space-y-4"
        >
          {formError && <Alert variant="danger">{formError}</Alert>}

          <div className="flex gap-2">
            <Button
              size="sm"
              variant={decision === 'approve' ? 'primary' : 'outline'}
              onClick={() => setDecision('approve')}
            >
              {t('commerce:admin.approveDecision')}
            </Button>
            <Button
              size="sm"
              variant={decision === 'reject' ? 'danger' : 'outline'}
              onClick={() => setDecision('reject')}
            >
              {t('commerce:admin.rejectDecision')}
            </Button>
          </div>

          <FormField
            label={t('commerce:admin.reviewNoteLabel')}
            error={fieldErrors.reviewNote}
            required
          >
            <Input
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
            />
          </FormField>

          {decision === 'reject' && (
            <FormField
              label={t('commerce:admin.rejectionReasonLabel')}
              error={fieldErrors.rejectionReason}
              required
            >
              <Input
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
              />
            </FormField>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={verifyMutation.isPending}
              onClick={() => setActiveTx(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant={decision === 'reject' ? 'danger' : 'primary'}
              loading={verifyMutation.isPending}
            >
              {t('common:actions.confirm')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
