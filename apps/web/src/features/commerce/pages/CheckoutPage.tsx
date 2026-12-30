import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CreditCard, MapPin, ShieldCheck } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  checkoutShippingAddressSchema,
  type PaymentMethod,
} from '@robotics-platform/shared';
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
  Select,
  Skeleton,
  useToast,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { ROUTES } from '../../../app/router/routes.constants';
import { useSavedAddressesQuery } from '../../profile/hooks/use-profile';
import { generateIdempotencyKey } from '../api/commerce.api';
import {
  useCheckoutPreviewQuery,
  useCreateCheckoutSessionMutation,
} from '../hooks/use-commerce';

export function CheckoutPage() {
  const { t, i18n } = useTranslation(['commerce', 'common', 'validation', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();
  const navigate = useNavigate();

  const previewQuery = useCheckoutPreviewQuery();
  const addressesQuery = useSavedAddressesQuery();
  const createSession = useCreateCheckoutSessionMutation();

  const preview = previewQuery.data;
  const savedAddresses = addressesQuery.data ?? [];

  const [selectedAddressId, setSelectedAddressId] = useState<string>('new');
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [line1, setLine1] = useState('');
  const [line2, setLine2] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [customerNote, setCustomerNote] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | ''>('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // Stable Idempotency-Key per checkout submission attempt (reset only if user edits method/cart)
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const hasPrefilledAddressRef = useRef<boolean>(false);

  useEffect(() => {
    if (!preview) return;
    if (
      !selectedMethod ||
      !preview.eligiblePaymentMethods.some((m) => m.method === selectedMethod)
    ) {
      setSelectedMethod(preview.eligiblePaymentMethods[0]?.method ?? '');
    }
  }, [preview, selectedMethod]);

  useEffect(() => {
    if (hasPrefilledAddressRef.current || savedAddresses.length === 0) return;
    hasPrefilledAddressRef.current = true;
    const def = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0]!;
    setSelectedAddressId(def.id);
    setRecipientName(def.recipientName);
    setPhone(def.phone);
    setCity(def.city);
    setLine1(def.line1);
    setLine2(def.line2 ?? '');
    setPostalCode(def.postalCode ?? '');
  }, [savedAddresses]);

  const handleSavedAddressChange = (addrId: string) => {
    setSelectedAddressId(addrId);
    if (addrId === 'new') {
      setRecipientName('');
      setPhone('');
      setCity('');
      setLine1('');
      setLine2('');
      setPostalCode('');
      return;
    }
    const found = savedAddresses.find((a) => a.id === addrId);
    if (found) {
      setRecipientName(found.recipientName);
      setPhone(found.phone);
      setCity(found.city);
      setLine1(found.line1);
      setLine2(found.line2 ?? '');
      setPostalCode(found.postalCode ?? '');
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!preview || !selectedMethod) return;
    setFormError(null);
    setFieldErrors({});

    let shippingAddressPayload:
      | {
          recipientName: string;
          phone: string;
          country: string;
          city: string;
          line1: string;
          line2?: string | null;
          postalCode?: string | null;
        }
      | undefined;

    if (preview.hasPhysicalItems) {
      const parsedAddress = checkoutShippingAddressSchema.safeParse({
        recipientName,
        phone,
        country: 'Egypt',
        city,
        line1,
        ...(line2.trim() ? { line2: line2.trim() } : {}),
        ...(postalCode.trim() ? { postalCode: postalCode.trim() } : {}),
      });
      if (!parsedAddress.success) {
        setFieldErrors(mapZodErrorsToFields(parsedAddress.error, t));
        return;
      }
      shippingAddressPayload = parsedAddress.data;
    }

    try {
      const res = await createSession.mutateAsync({
        dto: {
          paymentMethod: selectedMethod,
          ...(shippingAddressPayload ? { shippingAddress: shippingAddressPayload } : {}),
          ...(preview.couponCode ? { couponCode: preview.couponCode } : {}),
          ...(customerNote.trim() ? { customerNote: customerNote.trim() } : {}),
        },
        idempotencyKey: idempotencyKeyRef.current,
      });

      idempotencyKeyRef.current = generateIdempotencyKey();
      notify({
        variant: 'success',
        title: t('commerce:checkout.orderCreated'),
      });
      navigate(`/orders/${res.order.id}`, { replace: true });
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) setFieldErrors(apiFields);
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  if (previewQuery.isLoading) {
    return (
      <section className="rp-container py-10">
        <Skeleton variant="rect" className="h-96 rounded-2xl" />
      </section>
    );
  }

  if (previewQuery.isError || !preview) {
    return (
      <section className="rp-container py-10 text-start space-y-4">
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(previewQuery.error, t)}
        </Alert>
        <Link
          to={ROUTES.CART}
          className="text-sm font-semibold text-brand-700 hover:underline"
        >
          {t('commerce:cart.viewFullCart')}
        </Link>
      </section>
    );
  }

  if (preview.items.length === 0) {
    return (
      <section className="rp-container py-10 text-start space-y-4">
        <Alert variant="info">{t('commerce:cart.emptyTitle')}</Alert>
        <Link
          to={ROUTES.STORE}
          className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white"
        >
          {t('commerce:cart.browseStore')}
        </Link>
      </section>
    );
  }

  return (
    <section className="rp-container space-y-6 py-10 text-start">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">
          {t('commerce:checkout.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('commerce:checkout.subtitle')}
        </p>
      </div>

      <form
        noValidate
        onSubmit={(e) => void handleSubmit(e)}
        className="grid gap-6 lg:grid-cols-[1fr_360px]"
      >
        <div className="space-y-6">
          {formError && <Alert variant="danger">{formError}</Alert>}

          {/* Step 1: Shipping (auto-skipped for digital-only carts) */}
          {preview.hasPhysicalItems ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <MapPin aria-hidden="true" className="h-4 w-4 text-brand-600" />
                  <span>{t('commerce:checkout.shippingStepTitle')}</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {savedAddresses.length > 0 && (
                  <FormField label={t('commerce:checkout.savedAddressesLabel')}>
                    <Select
                      value={selectedAddressId}
                      onChange={(e) => handleSavedAddressChange(e.target.value)}
                      options={[
                        ...savedAddresses.map((a) => ({
                          value: a.id,
                          label: `${a.label} — ${a.city}, ${a.line1}`,
                        })),
                        {
                          value: 'new',
                          label: t('commerce:checkout.newAddressOption'),
                        },
                      ]}
                    />
                  </FormField>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    label={t('commerce:checkout.fields.recipientName')}
                    error={fieldErrors.recipientName}
                    required
                  >
                    <Input
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label={t('commerce:checkout.fields.phone')}
                    error={fieldErrors.phone}
                    required
                  >
                    <Input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </FormField>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField
                    label={t('commerce:checkout.fields.city')}
                    error={fieldErrors.city}
                    required
                  >
                    <Input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                    />
                  </FormField>
                  <FormField
                    label={t('commerce:checkout.fields.postalCode')}
                    error={fieldErrors.postalCode}
                  >
                    <Input
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                    />
                  </FormField>
                </div>

                <FormField
                  label={t('commerce:checkout.fields.line1')}
                  error={fieldErrors.line1}
                  required
                >
                  <Input
                    value={line1}
                    onChange={(e) => setLine1(e.target.value)}
                  />
                </FormField>

                <FormField
                  label={t('commerce:checkout.fields.line2')}
                  error={fieldErrors.line2}
                >
                  <Input
                    value={line2}
                    onChange={(e) => setLine2(e.target.value)}
                  />
                </FormField>
              </CardContent>
            </Card>
          ) : (
            <Alert variant="info">
              {t('commerce:checkout.digitalSkipNotice')}
            </Alert>
          )}

          {/* Step 2: Dynamically rendered eligible payment methods */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <CreditCard
                  aria-hidden="true"
                  className="h-4 w-4 text-brand-600"
                />
                <span>{t('commerce:checkout.paymentStepTitle')}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {preview.eligiblePaymentMethods.length === 0 ? (
                <Alert variant="warning">
                  {t('commerce:checkout.noPaymentMethods')}
                </Alert>
              ) : (
                preview.eligiblePaymentMethods.map((method) => {
                  const isSelected = selectedMethod === method.method;
                  return (
                    <label
                      key={method.method}
                      className={`block cursor-pointer rounded-xl border p-4 transition-colors ${
                        isSelected
                          ? 'border-brand-600 bg-brand-50/40'
                          : 'border-border hover:bg-surface-subtle/50'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={method.method}
                          checked={isSelected}
                          onChange={() => {
                            setSelectedMethod(method.method);
                            idempotencyKeyRef.current = generateIdempotencyKey();
                          }}
                          className="mt-1"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-ink">
                              {language === 'ar'
                                ? method.displayLabelAr
                                : method.displayLabel}
                            </span>
                            {method.requiresManualReview && (
                              <Badge variant="warning" size="sm">
                                {t('commerce:checkout.manualReviewBadge')}
                              </Badge>
                            )}
                            {method.physicalOnly && (
                              <Badge variant="neutral" size="sm">
                                {t('commerce:checkout.physicalOnlyBadge')}
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-ink-secondary">
                            {language === 'ar'
                              ? method.descriptionAr
                              : method.description}
                          </p>
                          {isSelected &&
                            (method.instructions || method.instructionsAr) && (
                              <p className="mt-2 rounded-lg bg-surface-subtle p-2.5 text-xs text-ink-secondary">
                                {language === 'ar'
                                  ? method.instructionsAr
                                  : method.instructions}
                              </p>
                            )}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}

              <FormField label={t('commerce:checkout.fields.customerNote')}>
                <Input
                  value={customerNote}
                  onChange={(e) => setCustomerNote(e.target.value)}
                />
              </FormField>
            </CardContent>
          </Card>
        </div>

        {/* Summary sidebar */}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>{t('commerce:cart.summaryTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="space-y-2 text-xs">
              {preview.items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-2"
                >
                  <span className="text-ink-secondary">
                    {language === 'ar' && item.titleAr
                      ? item.titleAr
                      : item.title}{' '}
                    × {item.quantity}
                  </span>
                  <span className="font-mono font-semibold text-ink">
                    {formatEgp(item.lineTotal, language)}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="space-y-2 border-t border-border pt-3 text-sm">
              <div className="flex justify-between">
                <dt className="text-ink-secondary">
                  {t('commerce:cart.subtotal')}
                </dt>
                <dd className="font-mono font-semibold">
                  {formatEgp(preview.subtotal, language)}
                </dd>
              </div>
              {preview.discountTotal > 0 && (
                <div className="flex justify-between text-success-700">
                  <dt>{t('commerce:cart.discount')}</dt>
                  <dd className="font-mono font-semibold">
                    -{formatEgp(preview.discountTotal, language)}
                  </dd>
                </div>
              )}
              {preview.hasPhysicalItems && (
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">
                    {t('commerce:cart.shipping')}
                  </dt>
                  <dd className="font-mono font-semibold">
                    {preview.shippingTotal === 0
                      ? t('commerce:cart.freeShipping')
                      : formatEgp(preview.shippingTotal, language)}
                  </dd>
                </div>
              )}
              {preview.taxTotal > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-secondary">
                    {t('commerce:cart.tax')}
                  </dt>
                  <dd className="font-mono font-semibold">
                    {formatEgp(preview.taxTotal, language)}
                  </dd>
                </div>
              )}
              <div className="flex justify-between border-t border-border pt-3 text-base font-extrabold text-ink">
                <dt>{t('commerce:cart.total')}</dt>
                <dd className="font-mono">
                  {formatEgp(preview.grandTotal, language)}
                </dd>
              </div>
            </dl>

            <Button
              type="submit"
              fullWidth
              loading={createSession.isPending}
              disabled={!selectedMethod}
              startIcon={<ShieldCheck className="h-4 w-4" />}
            >
              {createSession.isPending
                ? t('commerce:checkout.placingOrder')
                : t('commerce:checkout.placeOrder')}
            </Button>
          </CardContent>
        </Card>
      </form>
    </section>
  );
}
