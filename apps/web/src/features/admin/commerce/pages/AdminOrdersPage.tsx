import { useRef, useState, type FormEvent } from 'react';
import {
  Banknote,
  FileDown,
  Package,
  RotateCcw,
  Truck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  FULFILLMENT_STATUSES,
  MAX_MONEY_PIASTERS,
  PAYMENT_STATUSES,
  PERMISSIONS,
  adminCodCollectRequestSchema,
  adminRefundOrderRequestSchema,
  egpToPiasters,
  type FulfillmentStatus,
  type OrderDto,
  type PaymentStatus,
} from '@robotics-platform/shared';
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
import { getLocalizedApiErrorMessage } from '../../../../lib/error-messages';
import { formatEgp } from '../../../../lib/formatters';
import {
  downloadOrderInvoicePdf,
  generateIdempotencyKey,
} from '../../../commerce/api/commerce.api';
import {
  useAdminOrdersQuery,
  useAdminRefundOrderMutation,
  useAdminSettleCodMutation,
  useAdminUpdateFulfillmentMutation,
} from '../../../commerce/hooks/use-commerce';

const STRICT_EGP_REGEX = /^\d{1,8}(?:\.\d{1,2})?$/;

const TEXTAREA_CLASSES =
  'block w-full rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-ink text-start placeholder:text-ink-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:border-brand-600';

export function AdminOrdersPage() {
  const { t, i18n } = useTranslation([
    'commerce',
    'common',
    'validation',
    'errors',
  ]);
  const language = getCurrentLanguage(i18n);
  const { hasPermission, getAccessToken, refreshSession } = useAuth();
  const { notify } = useToast();

  const canUpdateFulfillment = hasPermission(PERMISSIONS.ORDERS_UPDATE_ANY);
  const canSettleCod = hasPermission(PERMISSIONS.PAYMENTS_COD_SETTLE);
  const canRefund = hasPermission(PERMISSIONS.ORDERS_REFUND_ANY);

  const [paymentFilter, setPaymentFilter] = useState<string>('');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const ordersQuery = useAdminOrdersQuery({
    limit: 50,
    ...(paymentFilter ? { paymentStatus: paymentFilter as PaymentStatus } : {}),
    ...(fulfillmentFilter
      ? { fulfillmentStatus: fulfillmentFilter as FulfillmentStatus }
      : {}),
    ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
  });
  const updateFulfillment = useAdminUpdateFulfillmentMutation();
  const settleCod = useAdminSettleCodMutation();
  const refundOrder = useAdminRefundOrderMutation();

  const [fulfillmentTarget, setFulfillmentTarget] = useState<OrderDto | null>(
    null,
  );
  const [nextFulfillment, setNextFulfillment] =
    useState<FulfillmentStatus>('processing');
  const [carrier, setCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [fulfillmentError, setFulfillmentError] = useState<string | null>(null);

  const [codTarget, setCodTarget] = useState<OrderDto | null>(null);
  const [codAmountEgp, setCodAmountEgp] = useState('');
  const [codCourierRef, setCodCourierRef] = useState('');
  const [codNote, setCodNote] = useState('');
  const [codError, setCodError] = useState<string | null>(null);
  const codKeyRef = useRef<string>(generateIdempotencyKey());

  const [refundTarget, setRefundTarget] = useState<OrderDto | null>(null);
  const [refundAmountEgp, setRefundAmountEgp] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [refundExternalRef, setRefundExternalRef] = useState('');
  const [restockPhysicalItems, setRestockPhysicalItems] = useState(false);
  const [revokeEnrollments, setRevokeEnrollments] = useState(true);
  const [revokeCertificates, setRevokeCertificates] = useState(true);
  const [refundError, setRefundError] = useState<string | null>(null);
  const refundKeyRef = useRef<string>(generateIdempotencyKey());

  const [downloadingOrderId, setDownloadingOrderId] = useState<string | null>(
    null,
  );

  const orders = ordersQuery.data?.items ?? [];

  const openFulfillmentModal = (order: OrderDto) => {
    setFulfillmentTarget(order);
    setNextFulfillment(order.fulfillmentStatus);
    setCarrier(order.shippingMethod?.carrier ?? '');
    setTrackingNumber(order.shippingMethod?.trackingNumber ?? '');
    setFulfillmentError(null);
  };

  const openCodModal = (order: OrderDto) => {
    setCodTarget(order);
    setCodAmountEgp((order.pricing.grandTotal / 100).toFixed(2));
    setCodCourierRef('');
    setCodNote('');
    setCodError(null);
    codKeyRef.current = generateIdempotencyKey();
  };

  const openRefundModal = (order: OrderDto) => {
    setRefundTarget(order);
    setRefundAmountEgp('');
    setRefundReason('');
    setRefundExternalRef('');
    setRestockPhysicalItems(order.hasPhysicalItems);
    setRevokeEnrollments(order.hasDigitalItems);
    setRevokeCertificates(order.hasDigitalItems);
    setRefundError(null);
    refundKeyRef.current = generateIdempotencyKey();
  };

  const handleDownloadInvoice = async (order: OrderDto) => {
    setDownloadingOrderId(order.id);
    try {
      await downloadOrderInvoicePdf({
        orderId: order.id,
        orderNumber: order.orderNumber,
        getAccessToken,
        refreshSession,
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title:
          error instanceof Error
            ? t('commerce:orders.invoiceDownloadError')
            : getLocalizedApiErrorMessage(error, t),
      });
    } finally {
      setDownloadingOrderId(null);
    }
  };

  const handleFulfillmentSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!fulfillmentTarget) return;
    setFulfillmentError(null);
    try {
      await updateFulfillment.mutateAsync({
        orderId: fulfillmentTarget.id,
        dto: {
          fulfillmentStatus: nextFulfillment,
          carrier: carrier.trim() || null,
          trackingNumber: trackingNumber.trim() || null,
        },
      });
      notify({
        variant: 'success',
        title: t('commerce:admin.fulfillmentUpdated'),
      });
      setFulfillmentTarget(null);
    } catch (error) {
      setFulfillmentError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleCodSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!codTarget) return;
    setCodError(null);

    const trimmed = codAmountEgp.trim();
    const parsedNum = STRICT_EGP_REGEX.test(trimmed)
      ? Number(trimmed)
      : Number.NaN;
    const piasters = Number.isFinite(parsedNum) ? egpToPiasters(parsedNum) : -1;
    if (piasters <= 0 || piasters > MAX_MONEY_PIASTERS) {
      setCodError(t('validation:invalidNumber'));
      return;
    }

    const parsedPayload = adminCodCollectRequestSchema.safeParse({
      collectedAmount: piasters,
      ...(codCourierRef.trim()
        ? { courierReference: codCourierRef.trim() }
        : {}),
      ...(codNote.trim() ? { note: codNote.trim() } : {}),
    });
    if (!parsedPayload.success) {
      setCodError(t('validation:invalidNumber'));
      return;
    }

    try {
      await settleCod.mutateAsync({
        orderId: codTarget.id,
        dto: parsedPayload.data,
        idempotencyKey: codKeyRef.current,
      });
      notify({
        variant: 'success',
        title: t('commerce:admin.codSettledSuccess'),
      });
      setCodTarget(null);
    } catch (error) {
      setCodError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleRefundSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!refundTarget) return;
    setRefundError(null);

    const remainingPiasters = Math.max(
      0,
      refundTarget.pricing.grandTotal - (refundTarget.refundedTotal ?? 0),
    );
    let parsedAmount: number | undefined;
    const trimmedAmt = refundAmountEgp.trim();
    if (trimmedAmt !== '') {
      const num = STRICT_EGP_REGEX.test(trimmedAmt)
        ? Number(trimmedAmt)
        : Number.NaN;
      const piasters = Number.isFinite(num) ? egpToPiasters(num) : -1;
      if (piasters <= 0 || piasters > remainingPiasters) {
        setRefundError(t('validation:invalidNumber'));
        return;
      }
      parsedAmount = piasters;
    }

    const trimmedReason = refundReason.trim();
    if (trimmedReason.length < 5) {
      setRefundError(t('commerce:admin.refundReasonRequired'));
      return;
    }

    const parsedPayload = adminRefundOrderRequestSchema.safeParse({
      ...(parsedAmount !== undefined ? { amount: parsedAmount } : {}),
      reason: trimmedReason,
      restockPhysicalItems,
      revokeEnrollments,
      revokeCertificates,
      ...(refundExternalRef.trim()
        ? { externalRefundReference: refundExternalRef.trim() }
        : {}),
    });

    if (!parsedPayload.success) {
      setRefundError(t('commerce:admin.refundReasonRequired'));
      return;
    }

    try {
      await refundOrder.mutateAsync({
        orderId: refundTarget.id,
        dto: parsedPayload.data,
        idempotencyKey: refundKeyRef.current,
      });
      notify({
        variant: 'success',
        title: t('commerce:admin.refundSuccess'),
      });
      setRefundTarget(null);
    } catch (error) {
      setRefundError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const refundTargetRemaining = refundTarget
    ? Math.max(
        0,
        refundTarget.pricing.grandTotal - (refundTarget.refundedTotal ?? 0),
      )
    : 0;

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">
          {t('commerce:admin.ordersTitle')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('commerce:admin.ordersSubtitle')}
        </p>
      </div>

      {/* Filter Bar */}
      <div className="grid gap-3 rounded-2xl border border-border bg-surface-elevated p-4 sm:grid-cols-3">
        <FormField label={t('commerce:admin.columns.order')}>
          <Input
            placeholder={t('commerce:admin.searchOrderPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </FormField>
        <FormField label={t('commerce:admin.filterPaymentLabel')}>
          <Select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            options={[
              { value: '', label: t('commerce:admin.filterAll') },
              ...PAYMENT_STATUSES.map((st) => ({
                value: st,
                label: t(`commerce:orders.paymentStatuses.${st}`),
              })),
            ]}
          />
        </FormField>
        <FormField label={t('commerce:admin.filterFulfillmentLabel')}>
          <Select
            value={fulfillmentFilter}
            onChange={(e) => setFulfillmentFilter(e.target.value)}
            options={[
              { value: '', label: t('commerce:admin.filterAll') },
              ...FULFILLMENT_STATUSES.map((st) => ({
                value: st,
                label: t(`commerce:orders.fulfillmentStatuses.${st}`),
              })),
            ]}
          />
        </FormField>
      </div>

      {ordersQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {ordersQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(ordersQuery.error, t)}
        </Alert>
      )}

      {!ordersQuery.isLoading && !ordersQuery.isError && orders.length === 0 && (
        <EmptyState
          icon={<Package className="h-6 w-6" />}
          title={t('commerce:admin.emptyOrders')}
          description={t('commerce:admin.ordersSubtitle')}
        />
      )}

      {!ordersQuery.isLoading && !ordersQuery.isError && orders.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('commerce:admin.columns.order')}</TableHead>
              <TableHead>{t('commerce:admin.columns.payment')}</TableHead>
              <TableHead>{t('commerce:admin.columns.fulfillment')}</TableHead>
              <TableHead>{t('commerce:admin.columns.total')}</TableHead>
              <TableHead>{t('commerce:admin.columns.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((order) => {
              const canIssueRefund =
                canRefund &&
                (order.paymentStatus === 'paid' ||
                  order.paymentStatus === 'partially_refunded') &&
                order.pricing.grandTotal > (order.refundedTotal ?? 0);
              return (
                <TableRow key={order.id}>
                  <TableCell>
                    <p className="font-mono font-bold text-ink">
                      {order.orderNumber}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {t(
                        `commerce:orders.paymentMethods.${order.paymentMethod}`,
                      )}
                    </p>
                  </TableCell>
                  <TableCell>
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
                      {t(
                        `commerce:orders.paymentStatuses.${order.paymentStatus}`,
                      )}
                    </Badge>
                    {(order.refundedTotal ?? 0) > 0 && (
                      <p className="mt-1 font-mono text-xs text-danger-700">
                        {t('commerce:orders.refundedTotal')}:{' '}
                        {formatEgp(order.refundedTotal ?? 0, language)}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="neutral">
                      {t(
                        `commerce:orders.fulfillmentStatuses.${order.fulfillmentStatus}`,
                      )}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono font-semibold">
                    {formatEgp(order.pricing.grandTotal, language)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1.5">
                      {canUpdateFulfillment && (
                        <Button
                          size="sm"
                          variant="outline"
                          startIcon={<Truck className="h-3.5 w-3.5" />}
                          onClick={() => openFulfillmentModal(order)}
                        >
                          {t('commerce:admin.fulfillmentAction')}
                        </Button>
                      )}
                      {canSettleCod &&
                        order.paymentMethod === 'cod' &&
                        order.paymentStatus === 'pending' && (
                          <Button
                            size="sm"
                            variant="primary"
                            startIcon={<Banknote className="h-3.5 w-3.5" />}
                            onClick={() => openCodModal(order)}
                          >
                            {t('commerce:admin.codSettleAction')}
                          </Button>
                        )}
                      {canIssueRefund && (
                        <Button
                          size="sm"
                          variant="danger"
                          startIcon={<RotateCcw className="h-3.5 w-3.5" />}
                          onClick={() => openRefundModal(order)}
                        >
                          {t('commerce:admin.refundAction')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        startIcon={<FileDown className="h-3.5 w-3.5" />}
                        loading={downloadingOrderId === order.id}
                        onClick={() => void handleDownloadInvoice(order)}
                      >
                        {t('commerce:orders.downloadInvoice')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {/* Fulfillment Modal */}
      <Modal
        open={fulfillmentTarget !== null}
        onClose={() =>
          !updateFulfillment.isPending && setFulfillmentTarget(null)
        }
        title={t('commerce:admin.fulfillmentModalTitle')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={updateFulfillment.isPending}
      >
        <form
          noValidate
          onSubmit={(e) => void handleFulfillmentSubmit(e)}
          className="space-y-4"
        >
          {fulfillmentError && (
            <Alert variant="danger">{fulfillmentError}</Alert>
          )}

          <FormField label={t('commerce:admin.columns.fulfillment')}>
            <Select
              value={nextFulfillment}
              onChange={(e) =>
                setNextFulfillment(e.target.value as FulfillmentStatus)
              }
              options={FULFILLMENT_STATUSES.filter(
                (st) => st !== 'cancelled',
              ).map((st) => ({
                value: st,
                label: t(`commerce:orders.fulfillmentStatuses.${st}`),
              }))}
            />
          </FormField>

          <FormField label={t('commerce:admin.carrierLabel')}>
            <Input
              value={carrier}
              onChange={(e) => setCarrier(e.target.value)}
            />
          </FormField>

          <FormField label={t('commerce:admin.trackingLabel')}>
            <Input
              value={trackingNumber}
              onChange={(e) => setTrackingNumber(e.target.value)}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFulfillmentTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={updateFulfillment.isPending}>
              {t('common:actions.save')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* COD Settlement Modal */}
      <Modal
        open={codTarget !== null}
        onClose={() => !settleCod.isPending && setCodTarget(null)}
        title={t('commerce:admin.codModalTitle')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={settleCod.isPending}
      >
        <form
          noValidate
          onSubmit={(e) => void handleCodSubmit(e)}
          className="space-y-4"
        >
          {codError && <Alert variant="danger">{codError}</Alert>}

          <FormField label={t('commerce:admin.codAmountLabel')} required>
            <Input
              value={codAmountEgp}
              onChange={(e) => setCodAmountEgp(e.target.value)}
            />
          </FormField>

          <FormField label={t('commerce:admin.codCourierRefLabel')}>
            <Input
              value={codCourierRef}
              onChange={(e) => setCodCourierRef(e.target.value)}
            />
          </FormField>

          <FormField label={t('commerce:admin.codNoteLabel')}>
            <Input
              value={codNote}
              onChange={(e) => setCodNote(e.target.value)}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCodTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={settleCod.isPending}>
              {t('common:actions.confirm')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Refund Modal */}
      <Modal
        open={refundTarget !== null}
        onClose={() => !refundOrder.isPending && setRefundTarget(null)}
        title={t('commerce:admin.refundModalTitle')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={refundOrder.isPending}
        size="lg"
      >
        <form
          noValidate
          onSubmit={(e) => void handleRefundSubmit(e)}
          className="space-y-4"
        >
          {refundTarget && (
            <Alert variant="info">
              {t('commerce:admin.refundRemainingHint', {
                amount: formatEgp(refundTargetRemaining, language),
              })}
            </Alert>
          )}
          {refundError && <Alert variant="danger">{refundError}</Alert>}

          <FormField label={t('commerce:admin.refundAmountLabel')}>
            <Input
              placeholder={(refundTargetRemaining / 100).toFixed(2)}
              value={refundAmountEgp}
              onChange={(e) => setRefundAmountEgp(e.target.value)}
            />
          </FormField>

          <FormField label={t('commerce:admin.refundReasonLabel')} required>
            <textarea
              className={TEXTAREA_CLASSES}
              rows={3}
              required
              minLength={5}
              maxLength={400}
              placeholder={t('commerce:admin.refundReasonPlaceholder')}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
            />
          </FormField>

          <FormField label={t('commerce:admin.refundExternalRefLabel')}>
            <Input
              maxLength={120}
              value={refundExternalRef}
              onChange={(e) => setRefundExternalRef(e.target.value)}
            />
          </FormField>

          <div className="space-y-2 rounded-xl border border-border bg-surface-subtle/40 p-3 text-xs">
            {refundTarget?.hasPhysicalItems && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={restockPhysicalItems}
                  onChange={(e) => setRestockPhysicalItems(e.target.checked)}
                />
                <span>{t('commerce:admin.refundRestockLabel')}</span>
              </label>
            )}
            {refundTarget?.hasDigitalItems && (
              <>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={revokeEnrollments}
                    onChange={(e) => setRevokeEnrollments(e.target.checked)}
                  />
                  <span>
                    {t('commerce:admin.refundRevokeEnrollmentsLabel')}
                  </span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={revokeCertificates}
                    onChange={(e) => setRevokeCertificates(e.target.checked)}
                  />
                  <span>
                    {t('commerce:admin.refundRevokeCertificatesLabel')}
                  </span>
                </label>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRefundTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={refundOrder.isPending}
            >
              {t('commerce:admin.refundSubmit')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
