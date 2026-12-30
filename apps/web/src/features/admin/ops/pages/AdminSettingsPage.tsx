import { useEffect, useState, type FormEvent } from 'react';
import { Lock, Save, ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  CURRENCY_EGP,
  PAYMENT_METHODS,
  PAYMENT_ONBOARDING_STATUSES,
  PERMISSIONS,
  commerceSettingsSchema,
  egpToPiasters,
  generalSettingsSchema,
  lmsSettingsSchema,
  notificationsSettingsSchema,
  paymentsSettingsInputSchema,
  type GeneralSettingsDto,
  type NotificationsSettingsDto,
  type PaymentMethod,
  type PaymentMethodSettingDto,
  type PaymentOnboardingStatus,
  type SettingsGroup,
} from '@robotics-platform/shared';
import type { z } from 'zod';
import { useAuth } from '../../../../auth';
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
  Tab,
  TabList,
  TabPanel,
  Tabs,
  useToast,
} from '../../../../components/ui';
import { getLocalizedApiErrorMessage } from '../../../../lib/error-messages';
import {
  useAdminSettingsQuery,
  useUpdateAdminSettingsGroupMutation,
} from '../hooks/use-admin-ops';

function parseStrictNonNegNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function parseStrictInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || !/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

interface PaymentMethodDraft {
  isEnabled: boolean;
  onboardingStatus: PaymentOnboardingStatus;
  displayLabel: string;
  displayLabelAr: string;
  sortOrder: string;
  reservationTtlMinutes: string;
}

interface PaymentsDraft {
  methods: Partial<Record<PaymentMethod, PaymentMethodDraft>>;
  manualInstapayAccountLabel: string;
  manualInstapayInstructions: string;
  manualInstapayInstructionsAr: string;
}

function localizeSettingsZodError(
  error: z.ZodError,
  t: (key: string) => string,
): string {
  const firstPath = error.issues[0]?.path.map(String) ?? [];
  const lastSegment = firstPath[firstPath.length - 1] ?? '';
  if (lastSegment === 'supportEmail') {
    return t('adminOps:settings.validation.invalidEmail');
  }
  if (lastSegment === 'siteName' || lastSegment === 'siteNameAr') {
    return t('adminOps:settings.validation.siteNameRange');
  }
  if (lastSegment === 'taxRatePct') {
    return t('adminOps:settings.validation.taxRateRange');
  }
  if (lastSegment === 'maxPendingPhysicalOrdersPerUser') {
    return t('adminOps:settings.validation.maxPendingOrdersRange');
  }
  if (lastSegment === 'defaultMinVideoWatchPct') {
    return t('adminOps:settings.validation.minVideoWatchRange');
  }
  if (lastSegment === 'sortOrder') {
    return t('adminOps:settings.validation.sortOrderRange');
  }
  if (lastSegment === 'reservationTtlMinutes') {
    return t('adminOps:settings.validation.reservationTtlRange');
  }
  if (lastSegment === 'displayLabel' || lastSegment === 'displayLabelAr') {
    return t('adminOps:settings.validation.paymentLabelRange');
  }
  return t('adminOps:settings.validation.invalidForm');
}

export function AdminSettingsPage() {
  const { t } = useTranslation(['adminOps', 'common', 'commerce']);
  const { hasPermission } = useAuth();
  const { notify } = useToast();

  const canRead = hasPermission(PERMISSIONS.SETTINGS_READ_ANY);
  const canEdit = hasPermission(PERMISSIONS.SETTINGS_UPDATE_ANY);
  const settingsQuery = useAdminSettingsQuery(canRead);
  const updateMutation = useUpdateAdminSettingsGroupMutation();

  const [activeTab, setActiveTab] = useState<SettingsGroup>('general');
  const [formError, setFormError] = useState<string | null>(null);

  // Local editable drafts hydrated from server settings
  const [general, setGeneral] = useState<GeneralSettingsDto | null>(null);
  const [commerceDraft, setCommerceDraft] = useState<{
    taxRatePct: string;
    defaultShippingFeeEgp: string;
    freeShippingThresholdEgp: string;
    codMaxOrderEgp: string;
    maxPendingPhysicalOrdersPerUser: string;
  } | null>(null);
  const [lmsDraft, setLmsDraft] = useState<{
    defaultMinVideoWatchPct: string;
    allowFreeSelfEnrollment: boolean;
    requireAdminCourseApproval: boolean;
  } | null>(null);
  const [paymentsDraft, setPaymentsDraft] = useState<PaymentsDraft | null>(
    null,
  );
  const [notificationsDraft, setNotificationsDraft] =
    useState<NotificationsSettingsDto | null>(null);

  useEffect(() => {
    const data = settingsQuery.data;
    if (!data) return;
    setGeneral(data.general);
    setCommerceDraft({
      taxRatePct: String(data.commerce.taxRatePct),
      defaultShippingFeeEgp: (
        data.commerce.defaultShippingFeePiasters / 100
      ).toFixed(2),
      freeShippingThresholdEgp: (
        data.commerce.freeShippingThresholdPiasters / 100
      ).toFixed(2),
      codMaxOrderEgp: (data.commerce.codMaxOrderPiasters / 100).toFixed(2),
      maxPendingPhysicalOrdersPerUser: String(
        data.commerce.maxPendingPhysicalOrdersPerUser,
      ),
    });
    setLmsDraft({
      defaultMinVideoWatchPct: String(data.lms.defaultMinVideoWatchPct),
      allowFreeSelfEnrollment: data.lms.allowFreeSelfEnrollment,
      requireAdminCourseApproval: data.lms.requireAdminCourseApproval,
    });
    const methodDrafts: Partial<Record<PaymentMethod, PaymentMethodDraft>> = {};
    for (const method of PAYMENT_METHODS) {
      const cfg = data.payments.methods[method];
      if (cfg) {
        methodDrafts[method] = {
          isEnabled: cfg.isEnabled,
          onboardingStatus: cfg.onboardingStatus,
          displayLabel: cfg.displayLabel,
          displayLabelAr: cfg.displayLabelAr,
          sortOrder: String(cfg.sortOrder),
          reservationTtlMinutes: String(cfg.reservationTtlMinutes),
        };
      }
    }
    setPaymentsDraft({
      methods: methodDrafts,
      manualInstapayAccountLabel: data.payments.manualInstapayAccountLabel,
      manualInstapayInstructions: data.payments.manualInstapayInstructions,
      manualInstapayInstructionsAr: data.payments.manualInstapayInstructionsAr,
    });
    setNotificationsDraft(data.notifications);
  }, [settingsQuery.data]);

  const submitGroup = async (
    group: SettingsGroup,
    payload: Record<string, unknown>,
  ) => {
    setFormError(null);
    try {
      await updateMutation.mutateAsync({ group, payload });
      notify({
        variant: 'success',
        title: t('adminOps:settings.savedSuccess'),
      });
    } catch (error) {
      const msg = getLocalizedApiErrorMessage(error, t);
      setFormError(msg);
      notify({ variant: 'danger', title: msg });
    }
  };

  const handleSaveGeneral = async (e: FormEvent) => {
    e.preventDefault();
    if (!general || !canEdit) return;
    const parsed = generalSettingsSchema.safeParse(general);
    if (!parsed.success) {
      setFormError(localizeSettingsZodError(parsed.error, t));
      return;
    }
    await submitGroup('general', parsed.data);
  };

  const handleSaveCommerce = async (e: FormEvent) => {
    e.preventDefault();
    if (!commerceDraft || !canEdit) return;
    const tax = parseStrictNonNegNumber(commerceDraft.taxRatePct);
    const shippingEgp = parseStrictNonNegNumber(
      commerceDraft.defaultShippingFeeEgp,
    );
    const freeShipEgp = parseStrictNonNegNumber(
      commerceDraft.freeShippingThresholdEgp,
    );
    const codMaxEgp = parseStrictNonNegNumber(commerceDraft.codMaxOrderEgp);
    const maxPending = parseStrictInt(
      commerceDraft.maxPendingPhysicalOrdersPerUser,
    );

    if (
      tax === null ||
      shippingEgp === null ||
      freeShipEgp === null ||
      codMaxEgp === null ||
      maxPending === null
    ) {
      setFormError(t('adminOps:settings.validation.invalidNumber'));
      return;
    }

    const candidate = {
      currency: CURRENCY_EGP,
      taxRatePct: tax,
      defaultShippingFeePiasters: egpToPiasters(shippingEgp),
      freeShippingThresholdPiasters: egpToPiasters(freeShipEgp),
      codMaxOrderPiasters: egpToPiasters(codMaxEgp),
      maxPendingPhysicalOrdersPerUser: maxPending,
    };
    const parsed = commerceSettingsSchema.safeParse(candidate);
    if (!parsed.success) {
      setFormError(localizeSettingsZodError(parsed.error, t));
      return;
    }
    await submitGroup('commerce', parsed.data);
  };

  const handleSaveLms = async (e: FormEvent) => {
    e.preventDefault();
    if (!lmsDraft || !canEdit) return;
    const watchPct = parseStrictInt(lmsDraft.defaultMinVideoWatchPct);
    if (watchPct === null) {
      setFormError(t('adminOps:settings.validation.minVideoWatchRange'));
      return;
    }
    const parsed = lmsSettingsSchema.safeParse({
      defaultMinVideoWatchPct: watchPct,
      allowFreeSelfEnrollment: lmsDraft.allowFreeSelfEnrollment,
      requireAdminCourseApproval: lmsDraft.requireAdminCourseApproval,
    });
    if (!parsed.success) {
      setFormError(localizeSettingsZodError(parsed.error, t));
      return;
    }
    await submitGroup('lms', parsed.data);
  };

  const handleSavePayments = async (e: FormEvent) => {
    e.preventDefault();
    if (!paymentsDraft || !canEdit) return;

    const normalizedMethods: Partial<
      Record<PaymentMethod, PaymentMethodSettingDto>
    > = {};

    for (const method of PAYMENT_METHODS) {
      const draft = paymentsDraft.methods[method];
      if (!draft) continue;
      const sortOrder = parseStrictInt(draft.sortOrder);
      if (sortOrder === null) {
        setFormError(t('adminOps:settings.validation.sortOrderRange'));
        return;
      }
      const ttl = parseStrictInt(draft.reservationTtlMinutes);
      if (ttl === null) {
        setFormError(t('adminOps:settings.validation.reservationTtlRange'));
        return;
      }
      normalizedMethods[method] = {
        isEnabled: draft.isEnabled,
        onboardingStatus: draft.onboardingStatus,
        displayLabel: draft.displayLabel,
        displayLabelAr: draft.displayLabelAr,
        sortOrder,
        reservationTtlMinutes: ttl,
      };
    }

    const parsed = paymentsSettingsInputSchema.safeParse({
      methods: normalizedMethods,
      manualInstapayAccountLabel: paymentsDraft.manualInstapayAccountLabel,
      manualInstapayInstructions: paymentsDraft.manualInstapayInstructions,
      manualInstapayInstructionsAr: paymentsDraft.manualInstapayInstructionsAr,
    });
    if (!parsed.success) {
      setFormError(localizeSettingsZodError(parsed.error, t));
      return;
    }
    await submitGroup('payments', parsed.data);
  };

  const handleSaveNotifications = async (e: FormEvent) => {
    e.preventDefault();
    if (!notificationsDraft || !canEdit) return;
    const parsed = notificationsSettingsSchema.safeParse(notificationsDraft);
    if (!parsed.success) {
      setFormError(localizeSettingsZodError(parsed.error, t));
      return;
    }
    await submitGroup('notifications', parsed.data);
  };

  const updatePaymentMethodField = <K extends keyof PaymentMethodDraft>(
    method: PaymentMethod,
    field: K,
    value: PaymentMethodDraft[K],
  ) => {
    setPaymentsDraft((prev) => {
      if (!prev) return prev;
      const current = prev.methods[method];
      if (!current) return prev;
      const next: PaymentMethodDraft = {
        ...current,
        [field]: value,
      };
      if (
        field === 'onboardingStatus' &&
        (value === 'not_configured' || value === 'pending_kyc')
      ) {
        next.isEnabled = false;
      }
      return {
        ...prev,
        methods: {
          ...prev.methods,
          [method]: next,
        },
      };
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-ink">
          {t('adminOps:settings.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('adminOps:settings.subtitle')}
        </p>
      </div>

      {!canEdit && (
        <Alert variant="warning">{t('adminOps:settings.readOnlyNotice')}</Alert>
      )}

      {formError && <Alert variant="danger">{formError}</Alert>}

      {settingsQuery.isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : settingsQuery.isError ? (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(settingsQuery.error, t)}
        </Alert>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(val) => {
            setFormError(null);
            setActiveTab(val as SettingsGroup);
          }}
        >
          <TabList label={t('adminOps:settings.tabs.label')}>
            <Tab value="general">{t('adminOps:settings.tabs.general')}</Tab>
            <Tab value="commerce">{t('adminOps:settings.tabs.commerce')}</Tab>
            <Tab value="lms">{t('adminOps:settings.tabs.lms')}</Tab>
            <Tab value="payments">{t('adminOps:settings.tabs.payments')}</Tab>
            <Tab value="notifications">
              {t('adminOps:settings.tabs.notifications')}
            </Tab>
          </TabList>

          <TabPanel value="general">
            {general && (
              <Card>
                <CardHeader>
                  <CardTitle>{t('adminOps:settings.tabs.general')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form
                    noValidate
                    onSubmit={(e) => void handleSaveGeneral(e)}
                    className="flex flex-col gap-4 max-w-2xl"
                  >
                    <FormField
                      label={t('adminOps:settings.general.siteName')}
                      required
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          maxLength={120}
                          value={general.siteName}
                          onChange={(e) =>
                            setGeneral({ ...general, siteName: e.target.value })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t('adminOps:settings.general.siteNameAr')}
                      required
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          maxLength={120}
                          value={general.siteNameAr}
                          onChange={(e) =>
                            setGeneral({
                              ...general,
                              siteNameAr: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t('adminOps:settings.general.supportEmail')}
                      required
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          type="email"
                          dir="ltr"
                          disabled={!canEdit}
                          maxLength={160}
                          value={general.supportEmail}
                          onChange={(e) =>
                            setGeneral({
                              ...general,
                              supportEmail: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t('adminOps:settings.general.defaultLanguage')}
                    >
                      {(fieldProps) => (
                        <Select
                          {...fieldProps}
                          disabled={!canEdit}
                          value={general.defaultLanguage}
                          options={[
                            {
                              value: 'ar',
                              label: t('adminOps:settings.general.langAr'),
                            },
                            {
                              value: 'en',
                              label: t('adminOps:settings.general.langEn'),
                            },
                          ]}
                          onChange={(e) =>
                            setGeneral({
                              ...general,
                              defaultLanguage: e.target.value as 'ar' | 'en',
                            })
                          }
                        />
                      )}
                    </FormField>

                    <label className="flex items-center gap-2 text-sm font-medium text-ink">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={general.maintenanceMode}
                        onChange={(e) =>
                          setGeneral({
                            ...general,
                            maintenanceMode: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-border"
                      />
                      <span>
                        {t('adminOps:settings.general.maintenanceMode')}
                      </span>
                    </label>

                    <div>
                      <Button
                        type="submit"
                        disabled={!canEdit}
                        loading={updateMutation.isPending}
                        startIcon={<Save className="h-4 w-4" />}
                      >
                        {t('adminOps:settings.saveButton')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}
          </TabPanel>

          <TabPanel value="commerce">
            {commerceDraft && (
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <CardTitle>{t('adminOps:settings.tabs.commerce')}</CardTitle>
                  <Badge variant="info">
                    <Lock aria-hidden="true" className="me-1 h-3 w-3" />
                    {t('adminOps:settings.commerce.currencyLocked')}
                  </Badge>
                </CardHeader>
                <CardContent>
                  <form
                    noValidate
                    onSubmit={(e) => void handleSaveCommerce(e)}
                    className="grid gap-4 max-w-2xl sm:grid-cols-2"
                  >
                    <FormField
                      label={t('adminOps:settings.commerce.taxRatePct')}
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          inputMode="decimal"
                          value={commerceDraft.taxRatePct}
                          onChange={(e) =>
                            setCommerceDraft({
                              ...commerceDraft,
                              taxRatePct: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t(
                        'adminOps:settings.commerce.defaultShippingFeeEgp',
                      )}
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          inputMode="decimal"
                          value={commerceDraft.defaultShippingFeeEgp}
                          onChange={(e) =>
                            setCommerceDraft({
                              ...commerceDraft,
                              defaultShippingFeeEgp: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t(
                        'adminOps:settings.commerce.freeShippingThresholdEgp',
                      )}
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          inputMode="decimal"
                          value={commerceDraft.freeShippingThresholdEgp}
                          onChange={(e) =>
                            setCommerceDraft({
                              ...commerceDraft,
                              freeShippingThresholdEgp: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t('adminOps:settings.commerce.codMaxOrderEgp')}
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          inputMode="decimal"
                          value={commerceDraft.codMaxOrderEgp}
                          onChange={(e) =>
                            setCommerceDraft({
                              ...commerceDraft,
                              codMaxOrderEgp: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t(
                        'adminOps:settings.commerce.maxPendingPhysicalOrders',
                      )}
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          inputMode="numeric"
                          value={commerceDraft.maxPendingPhysicalOrdersPerUser}
                          onChange={(e) =>
                            setCommerceDraft({
                              ...commerceDraft,
                              maxPendingPhysicalOrdersPerUser: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <div className="sm:col-span-2">
                      <Button
                        type="submit"
                        disabled={!canEdit}
                        loading={updateMutation.isPending}
                        startIcon={<Save className="h-4 w-4" />}
                      >
                        {t('adminOps:settings.saveButton')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}
          </TabPanel>

          <TabPanel value="lms">
            {lmsDraft && (
              <Card>
                <CardHeader>
                  <CardTitle>{t('adminOps:settings.tabs.lms')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form
                    noValidate
                    onSubmit={(e) => void handleSaveLms(e)}
                    className="flex flex-col gap-4 max-w-2xl"
                  >
                    <FormField
                      label={t(
                        'adminOps:settings.lms.defaultMinVideoWatchPct',
                      )}
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          inputMode="numeric"
                          disabled={!canEdit}
                          value={lmsDraft.defaultMinVideoWatchPct}
                          onChange={(e) =>
                            setLmsDraft({
                              ...lmsDraft,
                              defaultMinVideoWatchPct: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <label className="flex items-center gap-2 text-sm font-medium text-ink">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={lmsDraft.allowFreeSelfEnrollment}
                        onChange={(e) =>
                          setLmsDraft({
                            ...lmsDraft,
                            allowFreeSelfEnrollment: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-border"
                      />
                      <span>
                        {t('adminOps:settings.lms.allowFreeSelfEnrollment')}
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-sm font-medium text-ink">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={lmsDraft.requireAdminCourseApproval}
                        onChange={(e) =>
                          setLmsDraft({
                            ...lmsDraft,
                            requireAdminCourseApproval: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-border"
                      />
                      <span>
                        {t('adminOps:settings.lms.requireAdminCourseApproval')}
                      </span>
                    </label>

                    <div>
                      <Button
                        type="submit"
                        disabled={!canEdit}
                        loading={updateMutation.isPending}
                        startIcon={<Save className="h-4 w-4" />}
                      >
                        {t('adminOps:settings.saveButton')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}
          </TabPanel>

          <TabPanel value="payments">
            {paymentsDraft && (
              <form
                noValidate
                onSubmit={(e) => void handleSavePayments(e)}
                className="flex flex-col gap-5"
              >
                <Alert
                  variant="info"
                  title={t('adminOps:settings.payments.zeroSecretBannerTitle')}
                >
                  <div className="flex items-start gap-2">
                    <ShieldCheck
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span>
                      {t('adminOps:settings.payments.zeroSecretBannerBody')}
                    </span>
                  </div>
                </Alert>

                <div className="grid gap-4 lg:grid-cols-2">
                  {PAYMENT_METHODS.map((method) => {
                    const cfg = paymentsDraft.methods[method];
                    if (!cfg) return null;
                    const cannotEnable =
                      cfg.onboardingStatus === 'not_configured' ||
                      cfg.onboardingStatus === 'pending_kyc';
                    const methodTitle = t(
                      `commerce:orders.paymentMethods.${method}`,
                      { defaultValue: method },
                    );

                    return (
                      <Card key={method}>
                        <CardHeader className="flex flex-row items-center justify-between gap-2">
                          <CardTitle className="text-base">
                            {methodTitle}
                          </CardTitle>
                          <Badge
                            variant={
                              cfg.onboardingStatus === 'live'
                                ? 'success'
                                : cfg.onboardingStatus === 'sandbox'
                                  ? 'info'
                                  : 'warning'
                            }
                          >
                            {t(
                              `adminOps:settings.payments.statuses.${cfg.onboardingStatus}`,
                            )}
                          </Badge>
                        </CardHeader>
                        <CardContent>
                          <fieldset className="flex flex-col gap-3 border-0 p-0 m-0">
                            <legend className="sr-only">{methodTitle}</legend>
                            <label className="flex items-center gap-2 text-sm font-semibold text-ink">
                              <input
                                type="checkbox"
                                disabled={!canEdit || cannotEnable}
                                checked={cfg.isEnabled}
                                onChange={(e) =>
                                  updatePaymentMethodField(
                                    method,
                                    'isEnabled',
                                    e.target.checked,
                                  )
                                }
                                className="h-4 w-4 rounded border-border"
                              />
                              <span>
                                {t('adminOps:settings.payments.enabled')}
                              </span>
                            </label>
                            {cannotEnable && (
                              <p className="text-xs text-amber-700">
                                {t(
                                  'adminOps:settings.payments.cannotEnableUnconfigured',
                                )}
                              </p>
                            )}

                            <div className="grid gap-3 sm:grid-cols-2">
                              <FormField
                                label={t(
                                  'adminOps:settings.payments.onboardingStatus',
                                )}
                              >
                                {(fieldProps) => (
                                  <Select
                                    {...fieldProps}
                                    disabled={!canEdit}
                                    value={cfg.onboardingStatus}
                                    options={PAYMENT_ONBOARDING_STATUSES.map(
                                      (st) => ({
                                        value: st,
                                        label: t(
                                          `adminOps:settings.payments.statuses.${st}`,
                                        ),
                                      }),
                                    )}
                                    onChange={(e) =>
                                      updatePaymentMethodField(
                                        method,
                                        'onboardingStatus',
                                        e.target
                                          .value as PaymentOnboardingStatus,
                                      )
                                    }
                                  />
                                )}
                              </FormField>

                              <FormField
                                label={t(
                                  'adminOps:settings.payments.sortOrder',
                                )}
                              >
                                {(fieldProps) => (
                                  <Input
                                    {...fieldProps}
                                    inputMode="numeric"
                                    disabled={!canEdit}
                                    value={cfg.sortOrder}
                                    onChange={(e) =>
                                      updatePaymentMethodField(
                                        method,
                                        'sortOrder',
                                        e.target.value,
                                      )
                                    }
                                  />
                                )}
                              </FormField>

                              <FormField
                                label={t(
                                  'adminOps:settings.payments.reservationTtlMinutes',
                                )}
                              >
                                {(fieldProps) => (
                                  <Input
                                    {...fieldProps}
                                    inputMode="numeric"
                                    disabled={!canEdit}
                                    value={cfg.reservationTtlMinutes}
                                    onChange={(e) =>
                                      updatePaymentMethodField(
                                        method,
                                        'reservationTtlMinutes',
                                        e.target.value,
                                      )
                                    }
                                  />
                                )}
                              </FormField>

                              <FormField
                                label={t(
                                  'adminOps:settings.payments.displayLabel',
                                )}
                              >
                                {(fieldProps) => (
                                  <Input
                                    {...fieldProps}
                                    disabled={!canEdit}
                                    maxLength={120}
                                    value={cfg.displayLabel}
                                    onChange={(e) =>
                                      updatePaymentMethodField(
                                        method,
                                        'displayLabel',
                                        e.target.value,
                                      )
                                    }
                                  />
                                )}
                              </FormField>

                              <FormField
                                label={t(
                                  'adminOps:settings.payments.displayLabelAr',
                                )}
                                className="sm:col-span-2"
                              >
                                {(fieldProps) => (
                                  <Input
                                    {...fieldProps}
                                    disabled={!canEdit}
                                    maxLength={120}
                                    value={cfg.displayLabelAr}
                                    onChange={(e) =>
                                      updatePaymentMethodField(
                                        method,
                                        'displayLabelAr',
                                        e.target.value,
                                      )
                                    }
                                  />
                                )}
                              </FormField>
                            </div>
                          </fieldset>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>

                <Card>
                  <CardContent className="flex flex-col gap-4 pt-5 max-w-2xl">
                    <FormField
                      label={t('adminOps:settings.payments.instapayLabel')}
                    >
                      {(fieldProps) => (
                        <Input
                          {...fieldProps}
                          disabled={!canEdit}
                          maxLength={160}
                          value={paymentsDraft.manualInstapayAccountLabel}
                          onChange={(e) =>
                            setPaymentsDraft({
                              ...paymentsDraft,
                              manualInstapayAccountLabel: e.target.value,
                            })
                          }
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t(
                        'adminOps:settings.payments.instapayInstructionsEn',
                      )}
                    >
                      {(fieldProps) => (
                        <textarea
                          {...fieldProps}
                          disabled={!canEdit}
                          maxLength={1000}
                          rows={3}
                          value={paymentsDraft.manualInstapayInstructions}
                          onChange={(e) =>
                            setPaymentsDraft({
                              ...paymentsDraft,
                              manualInstapayInstructions: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60"
                        />
                      )}
                    </FormField>

                    <FormField
                      label={t(
                        'adminOps:settings.payments.instapayInstructionsAr',
                      )}
                    >
                      {(fieldProps) => (
                        <textarea
                          {...fieldProps}
                          disabled={!canEdit}
                          maxLength={1000}
                          rows={3}
                          value={paymentsDraft.manualInstapayInstructionsAr}
                          onChange={(e) =>
                            setPaymentsDraft({
                              ...paymentsDraft,
                              manualInstapayInstructionsAr: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-border-strong bg-surface-elevated px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-brand-600 disabled:opacity-60"
                        />
                      )}
                    </FormField>

                    <div>
                      <Button
                        type="submit"
                        disabled={!canEdit}
                        loading={updateMutation.isPending}
                        startIcon={<Save className="h-4 w-4" />}
                      >
                        {t('adminOps:settings.saveButton')}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </form>
            )}
          </TabPanel>

          <TabPanel value="notifications">
            {notificationsDraft && (
              <Card>
                <CardHeader>
                  <CardTitle>
                    {t('adminOps:settings.tabs.notifications')}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <form
                    noValidate
                    onSubmit={(e) => void handleSaveNotifications(e)}
                    className="flex flex-col gap-4 max-w-2xl"
                  >
                    <label className="flex items-center gap-2 text-sm font-medium text-ink">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={notificationsDraft.sendOrderConfirmationEmail}
                        onChange={(e) =>
                          setNotificationsDraft({
                            ...notificationsDraft,
                            sendOrderConfirmationEmail: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-border"
                      />
                      <span>
                        {t(
                          'adminOps:settings.notifications.sendOrderConfirmationEmail',
                        )}
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-sm font-medium text-ink">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={
                          notificationsDraft.sendShippingNotificationEmail
                        }
                        onChange={(e) =>
                          setNotificationsDraft({
                            ...notificationsDraft,
                            sendShippingNotificationEmail: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-border"
                      />
                      <span>
                        {t(
                          'adminOps:settings.notifications.sendShippingNotificationEmail',
                        )}
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-sm font-medium text-ink">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={notificationsDraft.sendCertificateIssuedEmail}
                        onChange={(e) =>
                          setNotificationsDraft({
                            ...notificationsDraft,
                            sendCertificateIssuedEmail: e.target.checked,
                          })
                        }
                        className="h-4 w-4 rounded border-border"
                      />
                      <span>
                        {t(
                          'adminOps:settings.notifications.sendCertificateIssuedEmail',
                        )}
                      </span>
                    </label>

                    <div>
                      <Button
                        type="submit"
                        disabled={!canEdit}
                        loading={updateMutation.isPending}
                        startIcon={<Save className="h-4 w-4" />}
                      >
                        {t('adminOps:settings.saveButton')}
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}
          </TabPanel>
        </Tabs>
      )}
    </div>
  );
}
