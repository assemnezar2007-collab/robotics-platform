import { useState, type FormEvent } from 'react';
import {
  Cpu,
  GraduationCap,
  Minus,
  Plus,
  ShoppingCart,
  Tag,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../auth';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { ROUTES } from '../../../app/router/routes.constants';
import {
  useApplyCouponMutation,
  useCartQuery,
  useRemoveCartItemMutation,
  useRemoveCouponMutation,
  useUpdateCartItemMutation,
} from '../hooks/use-commerce';

export function CartPage() {
  const { t, i18n } = useTranslation(['commerce', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { isAuthenticated } = useAuth();
  const { notify } = useToast();

  const cartQuery = useCartQuery();
  const updateItem = useUpdateCartItemMutation();
  const removeItem = useRemoveCartItemMutation();
  const applyCoupon = useApplyCouponMutation();
  const removeCoupon = useRemoveCouponMutation();

  const [couponInput, setCouponInput] = useState('');
  const [couponError, setCouponError] = useState<string | null>(null);

  const cart = cartQuery.data;
  const items = cart?.items ?? [];
  const physicalItems = items.filter((i) => i.isPhysical);
  const courseItems = items.filter((i) => !i.isPhysical);

  const handleApplyCoupon = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCouponError(null);
    const code = couponInput.trim();
    if (!code) return;
    try {
      await applyCoupon.mutateAsync(code);
      notify({ variant: 'success', title: t('commerce:cart.couponApplied') });
      setCouponInput('');
    } catch (error) {
      setCouponError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleRemoveCoupon = async () => {
    setCouponError(null);
    try {
      await removeCoupon.mutateAsync();
      notify({ variant: 'info', title: t('commerce:cart.couponRemoved') });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleUpdateQty = async (itemId: string, nextQty: number) => {
    if (nextQty < 1) return;
    try {
      await updateItem.mutateAsync({ itemId, dto: { quantity: nextQty } });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    try {
      await removeItem.mutateAsync(itemId);
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  return (
    <section className="rp-container space-y-6 py-10 text-start">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold text-ink">
          {t('commerce:cart.title')}
        </h1>
        {cart && items.length > 0 && !cart.hasPhysicalItems && (
          <Badge variant="brand">{t('commerce:cart.digitalOnlyBadge')}</Badge>
        )}
      </div>

      {cartQuery.isLoading && (
        <Skeleton variant="rect" className="h-64 rounded-2xl" />
      )}
      {cartQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(cartQuery.error, t)}
        </Alert>
      )}

      {!cartQuery.isLoading && !cartQuery.isError && items.length === 0 && (
        <EmptyState
          icon={<ShoppingCart className="h-6 w-6" />}
          title={t('commerce:cart.emptyTitle')}
          description={t('commerce:cart.emptyDescription')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                to={ROUTES.STORE}
                className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {t('commerce:cart.browseStore')}
              </Link>
              <Link
                to={ROUTES.COURSES}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-4 text-sm font-semibold text-ink hover:bg-surface-subtle"
              >
                {t('commerce:cart.browseCourses')}
              </Link>
            </div>
          }
        />
      )}

      {!cartQuery.isLoading && !cartQuery.isError && cart && items.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="space-y-6">
            {cart.hasPhysicalItems && cart.hasDigitalItems && (
              <Alert variant="info">{t('commerce:cart.mixedCartNotice')}</Alert>
            )}

            {physicalItems.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Cpu aria-hidden="true" className="h-4 w-4 text-brand-600" />
                    <span>{t('commerce:cart.hardwareSection')}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {physicalItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-4"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-semibold text-ink">
                          {language === 'ar' && item.titleAr
                            ? item.titleAr
                            : item.title}
                        </p>
                        {item.sku && (
                          <p className="font-mono text-xs text-ink-muted">
                            SKU: {item.sku}
                          </p>
                        )}
                        {item.stockWarning && (
                          <Badge variant="danger" size="sm">
                            {item.stockWarning}
                          </Badge>
                        )}
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-elevated p-0.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('commerce:cart.decreaseQuantity')}
                            disabled={item.quantity <= 1 || updateItem.isPending}
                            onClick={() =>
                              void handleUpdateQty(item.id, item.quantity - 1)
                            }
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </Button>
                          <span className="min-w-6 text-center font-mono text-xs font-bold">
                            {item.quantity}
                          </span>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={t('commerce:cart.increaseQuantity')}
                            disabled={updateItem.isPending}
                            onClick={() =>
                              void handleUpdateQty(item.id, item.quantity + 1)
                            }
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </div>

                        <span className="min-w-24 text-end font-mono text-sm font-bold text-ink">
                          {formatEgp(item.lineTotal, language)}
                        </span>

                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('commerce:cart.removeItem')}
                          disabled={removeItem.isPending}
                          onClick={() => void handleRemoveItem(item.id)}
                        >
                          <Trash2 className="h-4 w-4 text-danger-600" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {courseItems.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <GraduationCap
                      aria-hidden="true"
                      className="h-4 w-4 text-brand-600"
                    />
                    <span>{t('commerce:cart.coursesSection')}</span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {courseItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border p-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-ink">
                          {language === 'ar' && item.titleAr
                            ? item.titleAr
                            : item.title}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-bold text-ink">
                          {formatEgp(item.lineTotal, language)}
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('commerce:cart.removeItem')}
                          disabled={removeItem.isPending}
                          onClick={() => void handleRemoveItem(item.id)}
                        >
                          <Trash2 className="h-4 w-4 text-danger-600" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>

          <Card className="h-fit">
            <CardHeader>
              <CardTitle>{t('commerce:cart.summaryTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <form
                onSubmit={(e) => void handleApplyCoupon(e)}
                className="space-y-2"
              >
                <label
                  htmlFor="cart-coupon-input"
                  className="text-xs font-bold text-ink"
                >
                  {t('commerce:cart.couponLabel')}
                </label>
                <div className="flex gap-2">
                  <Input
                    id="cart-coupon-input"
                    value={couponInput}
                    placeholder={t('commerce:cart.couponPlaceholder')}
                    onChange={(e) => setCouponInput(e.target.value)}
                    startAdornment={<Tag className="h-4 w-4" />}
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    loading={applyCoupon.isPending}
                  >
                    {t('commerce:cart.applyCoupon')}
                  </Button>
                </div>
                {(couponError || cart.couponWarning) && (
                  <p role="alert" className="text-xs font-medium text-danger-700">
                    {couponError ?? cart.couponWarning}
                  </p>
                )}
                {cart.couponCode && (
                  <div className="flex items-center justify-between rounded-lg bg-success-50 px-3 py-1.5 text-xs text-success-800">
                    <span className="font-mono font-bold">{cart.couponCode}</span>
                    <button
                      type="button"
                      className="font-semibold underline cursor-pointer"
                      onClick={() => void handleRemoveCoupon()}
                    >
                      {t('commerce:cart.removeCoupon')}
                    </button>
                  </div>
                )}
              </form>

              <dl className="space-y-2 border-t border-border pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">
                    {t('commerce:cart.subtotal')}
                  </dt>
                  <dd className="font-mono font-semibold text-ink">
                    {formatEgp(cart.subtotal, language)}
                  </dd>
                </div>
                {cart.discountTotal > 0 && (
                  <div className="flex justify-between text-success-700">
                    <dt>{t('commerce:cart.discount')}</dt>
                    <dd className="font-mono font-semibold">
                      -{formatEgp(cart.discountTotal, language)}
                    </dd>
                  </div>
                )}
                {cart.hasPhysicalItems && (
                  <div className="flex justify-between">
                    <dt className="text-ink-secondary">
                      {t('commerce:cart.shipping')}
                    </dt>
                    <dd className="font-mono font-semibold text-ink">
                      {cart.estimatedShippingTotal === 0
                        ? t('commerce:cart.freeShipping')
                        : formatEgp(cart.estimatedShippingTotal, language)}
                    </dd>
                  </div>
                )}
                {cart.estimatedTaxTotal > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-ink-secondary">
                      {t('commerce:cart.tax')}
                    </dt>
                    <dd className="font-mono font-semibold text-ink">
                      {formatEgp(cart.estimatedTaxTotal, language)}
                    </dd>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-3 text-base font-extrabold text-ink">
                  <dt>{t('commerce:cart.total')}</dt>
                  <dd className="font-mono">
                    {formatEgp(cart.estimatedGrandTotal, language)}
                  </dd>
                </div>
              </dl>

              <Link
                to={isAuthenticated ? ROUTES.CHECKOUT : ROUTES.LOGIN}
                state={isAuthenticated ? undefined : { from: ROUTES.CHECKOUT }}
                className="inline-flex h-11 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
              >
                {isAuthenticated
                  ? t('commerce:cart.proceedToCheckout')
                  : t('commerce:cart.signInToCheckout')}
              </Link>
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
