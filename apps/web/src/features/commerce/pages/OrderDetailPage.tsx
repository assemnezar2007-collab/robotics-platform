import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileDown,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { manualPaymentSubmissionRequestSchema } from '@robotics-platform/shared';
import { isApiClientError, resolveApiUrl } from '../../../api';
import { useAuth } from '../../../auth';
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
  useToast,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import {
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import { ROUTES } from '../../../app/router/routes.constants';
import {
  downloadOrderInvoicePdf,
  generateIdempotencyKey,
} from '../api/commerce.api';
import {
  useCancelOrderMutation,
  useCommerceApi,
  useOrderDetailQuery,
  useSubmitManualPaymentMutation,
  useUploadManualReceiptMutation,
} from '../hooks/use-commerce';

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation(['commerce', 'common', 'validation', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();
  const { getAccessToken, refreshSession } = useAuth();
  const commerceApi = useCommerceApi();
  const [downloadingInvoice, setDownloadingInvoice] = useState(false);

  const detailQuery = useOrderDetailQuery(id);
  const cancelOrder = useCancelOrderMutation();
  const uploadReceipt = useUploadManualReceiptMutation();
  const submitManual = useSubmitManualPaymentMutation(id);

  const [txRef, setTxRef] = useState('');
  const [senderIdentifier, setSenderIdentifier] = useState('');
  const [uploadedReceipt, setUploadedReceipt] = useState<{
    receiptStorageKey: string;
    receiptMimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
    receiptSizeBytes: number;
  } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [manualError, setManualError] = useState<string | null>(null);
  const submitKeyRef = useRef<string>(generateIdempotencyKey());

  if (detailQuery.isLoading) {
    return (
      <section className="rp-container py-10">
        <Skeleton variant="rect" className="h-80 rounded-2xl" />
      </section>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <section className="rp-container py-10 text-start space-y-4">
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(detailQuery.error, t)}
        </Alert>
        <Link
          to={ROUTES.ACCOUNT_ORDERS}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
          <span>{t('commerce:orders.backToOrders')}</span>
        </Link>
      </section>
    );
  }

  const { order, paymentTransaction: tx } = detailQuery.data;

  const handleReceiptSelect = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !tx) return;
    setManualError(null);
    setUploadedReceipt(null);
    try {
      const uploaded = await uploadReceipt.mutateAsync({ txId: tx.id, file });
      setUploadedReceipt(uploaded);
      notify({
        variant: 'success',
        title: t('commerce:orders.manualPay.receiptUploaded'),
      });
    } catch (error) {
      setManualError(
        isApiClientError(error)
          ? getLocalizedApiErrorMessage(error, t)
          : t('commerce:orders.manualPay.receiptFailed'),
      );
    }
  };

  const handleManualSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!tx) return;
    setManualError(null);

    const parsed = manualPaymentSubmissionRequestSchema.safeParse({
      transactionReference: txRef,
      ...(senderIdentifier.trim()
        ? { senderIdentifier: senderIdentifier.trim() }
        : {}),
      ...(uploadedReceipt
        ? {
            receiptStorageKey: uploadedReceipt.receiptStorageKey,
            receiptMimeType: uploadedReceipt.receiptMimeType,
            receiptSizeBytes: uploadedReceipt.receiptSizeBytes,
          }
        : {}),
    });

    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    try {
      await submitManual.mutateAsync({
        txId: tx.id,
        dto: parsed.data,
        idempotencyKey: submitKeyRef.current,
      });
      submitKeyRef.current = generateIdempotencyKey();
      notify({
        variant: 'success',
        title: t('commerce:orders.manualPay.submittedSuccess'),
      });
    } catch (error) {
      setManualError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleDownloadOwnReceipt = async () => {
    if (!tx) return;
    try {
      const { downloadUrl } = await commerceApi.getManualReceiptDownloadUrl(
        tx.id,
      );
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

  const handleCancelOrder = async () => {
    try {
      await cancelOrder.mutateAsync(order.id);
      notify({
        variant: 'info',
        title: t('commerce:orders.cancelledSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const canSubmitManual =
    tx !== null &&
    order.paymentMethod === 'instapay_manual' &&
    order.paymentStatus === 'pending' &&
    tx.manualReview !== null &&
    (tx.manualReview.reviewStatus === 'awaiting_submission' ||
      tx.manualReview.reviewStatus === 'rejected');

  const canCancel =
    order.paymentStatus === 'pending' &&
    order.fulfillmentStatus !== 'shipped' &&
    order.fulfillmentStatus !== 'delivered';

  return (
    <section className="rp-container space-y-6 py-10 text-start">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            to={ROUTES.ACCOUNT_ORDERS}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-700 hover:underline"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{t('commerce:orders.backToOrders')}</span>
          </Link>
          <h1 className="font-mono text-2xl font-extrabold text-ink">
            {t('commerce:orders.orderNumber', { number: order.orderNumber })}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={
              order.paymentStatus === 'paid'
                ? 'success'
                : order.paymentStatus === 'failed' ||
                    order.paymentStatus === 'cancelled' ||
                    order.paymentStatus === 'refunded'
                  ? 'danger'
                  : 'warning'
            }
            dot
          >
            {t(`commerce:orders.paymentStatuses.${order.paymentStatus}`)}
          </Badge>
          <Badge variant="neutral">
            {t(`commerce:orders.fulfillmentStatuses.${order.fulfillmentStatus}`)}
          </Badge>
          <Button
            size="sm"
            variant="outline"
            startIcon={<FileDown className="h-3.5 w-3.5" />}
            loading={downloadingInvoice}
            onClick={async () => {
              setDownloadingInvoice(true);
              try {
                await downloadOrderInvoicePdf({
                  orderId: order.id,
                  orderNumber: order.orderNumber,
                  getAccessToken,
                  refreshSession,
                });
              } catch {
                notify({
                  variant: 'danger',
                  title: t('commerce:orders.invoiceDownloadError'),
                });
              } finally {
                setDownloadingInvoice(false);
              }
            }}
          >
            {t('commerce:orders.downloadInvoice')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            startIcon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={detailQuery.isFetching}
            onClick={() => void detailQuery.refetch()}
          >
            {t('commerce:orders.refreshStatus')}
          </Button>
          {canCancel && (
            <Button
              size="sm"
              variant="danger"
              loading={cancelOrder.isPending}
              onClick={() => void handleCancelOrder()}
            >
              {t('commerce:orders.cancelOrder')}
            </Button>
          )}
        </div>
      </div>

      {/* COD Notice */}
      {order.paymentMethod === 'cod' && order.paymentStatus === 'pending' && (
        <Alert variant="info">{t('commerce:orders.codNotice')}</Alert>
      )}

      {/* Manual InstaPay Section */}
      {order.paymentMethod === 'instapay_manual' && tx?.manualReview && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>{t('commerce:orders.manualPay.title')}</CardTitle>
              <Badge
                variant={
                  tx.manualReview.reviewStatus === 'approved'
                    ? 'success'
                    : tx.manualReview.reviewStatus === 'rejected'
                      ? 'danger'
                      : 'warning'
                }
                dot
              >
                {t(
                  `commerce:orders.manualPay.${
                    tx.manualReview.reviewStatus === 'awaiting_submission'
                      ? 'awaitingBadge'
                      : tx.manualReview.reviewStatus === 'pending_review'
                        ? 'pendingReviewBadge'
                        : tx.manualReview.reviewStatus === 'approved'
                          ? 'approvedBadge'
                          : 'rejectedBadge'
                  }`,
                )}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {tx.manualReview.reviewStatus === 'pending_review' && (
              <Alert variant="info">
                {t('commerce:orders.manualPay.pendingNotice')}
              </Alert>
            )}

            {tx.manualReview.rejectionReason && (
              <Alert variant="danger">{tx.manualReview.rejectionReason}</Alert>
            )}

            {tx.manualReview.transactionReference && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface-subtle p-3 text-sm">
                <div>
                  <span className="text-xs text-ink-muted">
                    {t('commerce:orders.manualPay.referenceLabel')}:
                  </span>{' '}
                  <span className="font-mono font-bold text-ink">
                    {tx.manualReview.transactionReference}
                  </span>
                </div>
                {tx.manualReview.hasReceipt && (
                  <Button
                    size="sm"
                    variant="outline"
                    startIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() => void handleDownloadOwnReceipt()}
                  >
                    {t('commerce:orders.manualPay.viewReceipt')}
                  </Button>
                )}
              </div>
            )}

            {canSubmitManual && (
              <form
                noValidate
                onSubmit={(e) => void handleManualSubmit(e)}
                className="space-y-4 border-t border-border pt-4"
              >
                {manualError && <Alert variant="danger">{manualError}</Alert>}

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    label={t('commerce:orders.manualPay.referenceLabel')}
                    error={fieldErrors.transactionReference}
                    required
                  >
                    <Input
                      value={txRef}
                      placeholder={t(
                        'commerce:orders.manualPay.referencePlaceholder',
                      )}
                      onChange={(e) => setTxRef(e.target.value)}
                    />
                  </FormField>

                  <FormField
                    label={t('commerce:orders.manualPay.senderLabel')}
                    error={fieldErrors.senderIdentifier}
                  >
                    <Input
                      value={senderIdentifier}
                      onChange={(e) => setSenderIdentifier(e.target.value)}
                    />
                  </FormField>
                </div>

                <div className="space-y-2 rounded-lg border border-border bg-surface-subtle/50 p-3">
                  <label className="block text-xs font-bold text-ink">
                    {t('commerce:orders.manualPay.receiptLabel')}
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="file"
                      aria-label={t('commerce:orders.manualPay.receiptLabel')}
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      disabled={uploadReceipt.isPending}
                      onChange={(e) => void handleReceiptSelect(e)}
                      className="text-xs text-ink-secondary"
                    />
                    {uploadReceipt.isPending && (
                      <Badge variant="info">
                        <Upload className="me-1 h-3 w-3" />
                        {t('common:states.loading')}
                      </Badge>
                    )}
                    {uploadedReceipt && !uploadReceipt.isPending && (
                      <Badge variant="success" dot>
                        <CheckCircle2 className="me-1 h-3 w-3" />
                        {t('commerce:orders.manualPay.receiptUploaded')}
                      </Badge>
                    )}
                  </div>
                </div>

                <Button
                  type="submit"
                  loading={submitManual.isPending}
                  disabled={uploadReceipt.isPending}
                >
                  {t('commerce:orders.manualPay.submitEvidence')}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {/* Order Items & Digital Course Unlock */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('commerce:orders.itemsHeading')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {order.hasDigitalItems && order.paymentStatus !== 'paid' && (
              <Alert variant="info">
                {t('commerce:orders.pendingUnlockNotice')}
              </Alert>
            )}

            {order.items.map((item, idx) => (
              <div
                key={`${item.title}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3 text-sm"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold text-ink">
                    {language === 'ar' && item.titleAr
                      ? item.titleAr
                      : item.title}
                  </p>
                  <p className="text-xs text-ink-muted">
                    × {item.quantity}{' '}
                    {item.sku ? `• SKU: ${item.sku}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  {order.paymentStatus === 'paid' &&
                    (item.courseId || item.bundleCourseIds.length > 0) && (
                      <Link
                        to={ROUTES.COURSES}
                        className="inline-flex h-8 items-center justify-center rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700"
                      >
                        {t('commerce:orders.startLearning')}
                      </Link>
                    )}
                  <span className="font-mono font-bold text-ink">
                    {formatEgp(item.lineTotal, language)}
                  </span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>{t('commerce:cart.summaryTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-ink-secondary">
                {t('commerce:cart.subtotal')}
              </span>
              <span className="font-mono">
                {formatEgp(order.pricing.subtotal, language)}
              </span>
            </div>
            {order.pricing.discountTotal > 0 && (
              <div className="flex justify-between text-success-700">
                <span>{t('commerce:cart.discount')}</span>
                <span className="font-mono">
                  -{formatEgp(order.pricing.discountTotal, language)}
                </span>
              </div>
            )}
            {order.hasPhysicalItems && (
              <div className="flex justify-between">
                <span className="text-ink-secondary">
                  {t('commerce:cart.shipping')}
                </span>
                <span className="font-mono">
                  {order.pricing.shippingTotal === 0
                    ? t('commerce:cart.freeShipping')
                    : formatEgp(order.pricing.shippingTotal, language)}
                </span>
              </div>
            )}
            {order.pricing.taxTotal > 0 && (
              <div className="flex justify-between">
                <span className="text-ink-secondary">
                  {t('commerce:cart.tax')}
                </span>
                <span className="font-mono">
                  {formatEgp(order.pricing.taxTotal, language)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-3 text-base font-extrabold">
              <span>{t('commerce:cart.total')}</span>
              <span className="font-mono">
                {formatEgp(order.pricing.grandTotal, language)}
              </span>
            </div>

            {(order.refundedTotal ?? 0) > 0 && (
              <div className="flex justify-between text-xs font-bold text-danger-700">
                <span>{t('commerce:orders.refundedTotal')}</span>
                <span className="font-mono">
                  -{formatEgp(order.refundedTotal ?? 0, language)}
                </span>
              </div>
            )}

            {order.shippingAddress && (
              <div className="space-y-1 border-t border-border pt-3 text-xs text-ink-secondary">
                <p className="font-bold text-ink">
                  {t('commerce:orders.shippingHeading')}
                </p>
                <p>{order.shippingAddress.recipientName}</p>
                <p>{order.shippingAddress.phone}</p>
                <p>
                  {order.shippingAddress.line1}, {order.shippingAddress.city}
                </p>
                {order.shippingMethod?.trackingNumber && (
                  <p className="font-mono text-brand-700">
                    {t('commerce:orders.trackingNumber', {
                      code: order.shippingMethod.trackingNumber,
                    })}
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
