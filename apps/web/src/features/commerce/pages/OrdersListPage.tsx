import { Package } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Skeleton,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { useMyOrdersQuery } from '../hooks/use-commerce';

export function OrdersListPage() {
  const { t, i18n } = useTranslation(['commerce', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);

  const ordersQuery = useMyOrdersQuery();
  const orders = ordersQuery.data ?? [];

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">
          {t('commerce:orders.myOrdersTitle')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('commerce:orders.myOrdersSubtitle')}
        </p>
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
          title={t('commerce:orders.emptyTitle')}
          description={t('commerce:orders.emptyDescription')}
        />
      )}

      {!ordersQuery.isLoading && !ordersQuery.isError && orders.length > 0 && (
        <div className="space-y-4">
          {orders.map((order) => (
            <Card key={order.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="font-mono text-base">
                    {t('commerce:orders.orderNumber', {
                      number: order.orderNumber,
                    })}
                  </CardTitle>
                  <div className="flex flex-wrap gap-2">
                    <Badge
                      variant={
                        order.paymentStatus === 'paid'
                          ? 'success'
                          : order.paymentStatus === 'failed' ||
                              order.paymentStatus === 'cancelled'
                            ? 'danger'
                            : 'warning'
                      }
                      dot
                    >
                      {t(`commerce:orders.paymentStatuses.${order.paymentStatus}`)}
                    </Badge>
                    <Badge variant="neutral">
                      {t(
                        `commerce:orders.fulfillmentStatuses.${order.fulfillmentStatus}`,
                      )}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center justify-between gap-4 text-sm">
                <div className="space-y-1">
                  <p className="text-xs text-ink-muted">
                    {t(`commerce:orders.paymentMethods.${order.paymentMethod}`)}
                  </p>
                  <p className="font-mono text-base font-extrabold text-ink">
                    {formatEgp(order.pricing.grandTotal, language)}
                  </p>
                </div>
                <Link
                  to={`/orders/${order.id}`}
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-3.5 text-xs font-semibold text-ink hover:bg-surface-subtle"
                >
                  {t('commerce:orders.viewOrder')}
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
