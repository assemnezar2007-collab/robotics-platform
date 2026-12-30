import { useMemo, useState, type FormEvent } from 'react';
import { Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  COUPON_DISCOUNT_TYPES,
  MAX_MONEY_PIASTERS,
  createCouponRequestSchema,
  egpToPiasters,
  updateCouponRequestSchema,
  type CouponDiscountType,
  type CouponDto,
  type CouponScope,
} from '@robotics-platform/shared';
import { EmptyState } from '../../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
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
import {
  useAdminCouponAnalyticsQuery,
  useAdminCouponsQuery,
  useCreateAdminCouponMutation,
  useDeleteAdminCouponMutation,
  useUpdateAdminCouponMutation,
} from '../../../commerce/hooks/use-commerce';

const STRICT_EGP_REGEX = /^\d{1,8}(?:\.\d{1,2})?$/;
const STRICT_INT_REGEX = /^\d+$/;
const GENERAL_COUPON_SCOPES: readonly CouponScope[] = [
  'all',
  'courses_only',
  'products_only',
];

function parseStrictInt(raw: string): number {
  const trimmed = raw.trim();
  if (!STRICT_INT_REGEX.test(trimmed)) return Number.NaN;
  return Number(trimmed);
}

function parseEgpInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!STRICT_EGP_REGEX.test(trimmed)) return Number.NaN;
  const piasters = egpToPiasters(Number(trimmed));
  if (piasters < 0 || piasters > MAX_MONEY_PIASTERS) return Number.NaN;
  return piasters;
}

export function AdminCouponsPage() {
  const { t, i18n } = useTranslation([
    'commerce',
    'common',
    'validation',
    'errors',
  ]);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();

  const couponsQuery = useAdminCouponsQuery();
  const analyticsQuery = useAdminCouponAnalyticsQuery();
  const createMutation = useCreateAdminCouponMutation();
  const updateMutation = useUpdateAdminCouponMutation();
  const deleteMutation = useDeleteAdminCouponMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState<CouponDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CouponDto | null>(null);

  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] =
    useState<CouponDiscountType>('percentage');
  const [discountValueInput, setDiscountValueInput] = useState('10');
  const [maxDiscountEgp, setMaxDiscountEgp] = useState('');
  const [minOrderEgp, setMinOrderEgp] = useState('0');
  const [scope, setScope] = useState<CouponScope>('all');
  const [maxTotalUses, setMaxTotalUses] = useState('');
  const [maxUsesPerUser, setMaxUsesPerUser] = useState('1');
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const analyticsMap = useMemo(() => {
    const map = new Map<
      string,
      { totalDiscountGranted: number; uniqueUsers: number }
    >();
    for (const row of analyticsQuery.data ?? []) {
      map.set(row.couponId, {
        totalDiscountGranted: row.totalDiscountGranted,
        uniqueUsers: row.uniqueUsers,
      });
    }
    return map;
  }, [analyticsQuery.data]);

  const selectableScopes = useMemo<readonly CouponScope[]>(() => {
    if (editingCoupon && !GENERAL_COUPON_SCOPES.includes(editingCoupon.scope)) {
      return [...GENERAL_COUPON_SCOPES, editingCoupon.scope];
    }
    return GENERAL_COUPON_SCOPES;
  }, [editingCoupon]);

  const openCreateModal = () => {
    setEditingCoupon(null);
    setCode('');
    setDescription('');
    setDiscountType('percentage');
    setDiscountValueInput('10');
    setMaxDiscountEgp('');
    setMinOrderEgp('0');
    setScope('all');
    setMaxTotalUses('');
    setMaxUsesPerUser('1');
    setFirstOrderOnly(false);
    setIsActive(true);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (coupon: CouponDto) => {
    setEditingCoupon(coupon);
    setCode(coupon.code);
    setDescription(coupon.description ?? '');
    setDiscountType(coupon.discountType);
    setDiscountValueInput(
      coupon.discountType === 'fixed_amount'
        ? (coupon.discountValue / 100).toFixed(2)
        : String(coupon.discountValue),
    );
    setMaxDiscountEgp(
      coupon.maxDiscountAmount !== null
        ? (coupon.maxDiscountAmount / 100).toFixed(2)
        : '',
    );
    setMinOrderEgp((coupon.minOrderAmount / 100).toFixed(2));
    setScope(coupon.scope);
    setMaxTotalUses(
      coupon.maxTotalUses !== null ? String(coupon.maxTotalUses) : '',
    );
    setMaxUsesPerUser(String(coupon.maxUsesPerUser));
    setFirstOrderOnly(coupon.firstOrderOnly);
    setIsActive(coupon.isActive);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setFormError(null);

    let parsedDiscountValue = 0;
    if (discountType === 'percentage') {
      parsedDiscountValue = parseStrictInt(discountValueInput);
      if (
        !Number.isFinite(parsedDiscountValue) ||
        parsedDiscountValue < 1 ||
        parsedDiscountValue > 100
      ) {
        setFormError(t('validation:invalidNumber'));
        return;
      }
    } else if (discountType === 'fixed_amount') {
      const p = parseEgpInput(discountValueInput);
      if (p === null || !Number.isFinite(p) || p < 100) {
        setFormError(t('validation:invalidNumber'));
        return;
      }
      parsedDiscountValue = p;
    }

    const parsedMaxDiscount = parseEgpInput(maxDiscountEgp);
    if (parsedMaxDiscount !== null && !Number.isFinite(parsedMaxDiscount)) {
      setFormError(t('validation:invalidNumber'));
      return;
    }

    const parsedMinOrder = parseEgpInput(minOrderEgp) ?? 0;
    if (!Number.isFinite(parsedMinOrder)) {
      setFormError(t('validation:invalidNumber'));
      return;
    }

    const parsedMaxTotal = maxTotalUses.trim()
      ? parseStrictInt(maxTotalUses)
      : null;
    if (
      parsedMaxTotal !== null &&
      (!Number.isFinite(parsedMaxTotal) ||
        parsedMaxTotal < 1 ||
        parsedMaxTotal > 1_000_000)
    ) {
      setFormError(t('validation:invalidNumber'));
      return;
    }

    const parsedPerUser = parseStrictInt(maxUsesPerUser);
    if (
      !Number.isFinite(parsedPerUser) ||
      parsedPerUser < 1 ||
      parsedPerUser > 1000
    ) {
      setFormError(t('validation:invalidNumber'));
      return;
    }

    try {
      if (editingCoupon) {
        const parsedUpdate = updateCouponRequestSchema.safeParse({
          description: description.trim() || null,
          discountType,
          discountValue: parsedDiscountValue,
          maxDiscountAmount: parsedMaxDiscount,
          minOrderAmount: parsedMinOrder,
          scope,
          maxTotalUses: parsedMaxTotal,
          maxUsesPerUser: parsedPerUser,
          firstOrderOnly,
          isActive,
        });
        if (!parsedUpdate.success) {
          const fieldErrs = mapZodErrorsToFields(parsedUpdate.error, t);
          setFormError(
            Object.values(fieldErrs)[0] ?? t('validation:invalidNumber'),
          );
          return;
        }
        await updateMutation.mutateAsync({
          couponId: editingCoupon.id,
          dto: parsedUpdate.data,
        });
        notify({
          variant: 'success',
          title: t('commerce:admin.couponUpdated'),
        });
      } else {
        const parsedCreate = createCouponRequestSchema.safeParse({
          code: code.trim().toUpperCase(),
          ...(description.trim() ? { description: description.trim() } : {}),
          discountType,
          discountValue: parsedDiscountValue,
          ...(parsedMaxDiscount !== null
            ? { maxDiscountAmount: parsedMaxDiscount }
            : {}),
          minOrderAmount: parsedMinOrder,
          scope,
          applicableIds: [],
          ...(parsedMaxTotal !== null ? { maxTotalUses: parsedMaxTotal } : {}),
          maxUsesPerUser: parsedPerUser,
          firstOrderOnly,
          isActive,
        });
        if (!parsedCreate.success) {
          const fieldErrs = mapZodErrorsToFields(parsedCreate.error, t);
          setFormError(
            Object.values(fieldErrs)[0] ?? t('validation:invalidNumber'),
          );
          return;
        }
        await createMutation.mutateAsync(parsedCreate.data);
        notify({
          variant: 'success',
          title: t('commerce:admin.couponCreated'),
        });
      }
      setModalOpen(false);
    } catch (error) {
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      notify({
        variant: 'info',
        title: t('commerce:admin.couponDeleted'),
      });
      setDeleteTarget(null);
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const coupons = couponsQuery.data ?? [];
  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">
            {t('commerce:admin.couponsTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('commerce:admin.couponsSubtitle')}
          </p>
        </div>
        <Button
          startIcon={<Plus className="h-4 w-4" />}
          onClick={openCreateModal}
        >
          {t('commerce:admin.createCoupon')}
        </Button>
      </div>

      {couponsQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {couponsQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(couponsQuery.error, t)}
        </Alert>
      )}

      {!couponsQuery.isLoading &&
        !couponsQuery.isError &&
        coupons.length === 0 && (
          <EmptyState
            icon={<Tag className="h-6 w-6" />}
            title={t('commerce:admin.emptyCoupons')}
            description={t('commerce:admin.couponsSubtitle')}
            action={
              <Button
                startIcon={<Plus className="h-4 w-4" />}
                onClick={openCreateModal}
              >
                {t('commerce:admin.createCoupon')}
              </Button>
            }
          />
        )}

      {!couponsQuery.isLoading &&
        !couponsQuery.isError &&
        coupons.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('commerce:admin.couponCodeLabel')}</TableHead>
                <TableHead>{t('commerce:admin.couponTypeLabel')}</TableHead>
                <TableHead>
                  {t('commerce:admin.couponStatsRedemptions')}
                </TableHead>
                <TableHead>
                  {t('commerce:admin.couponStatsDiscountGranted')}
                </TableHead>
                <TableHead>
                  {t('commerce:admin.couponStatsUniqueUsers')}
                </TableHead>
                <TableHead>{t('commerce:admin.columns.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {coupons.map((coupon) => {
                const stats = analyticsMap.get(coupon.id);
                return (
                  <TableRow key={coupon.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-ink">
                          {coupon.code}
                        </span>
                        <Badge
                          size="sm"
                          variant={coupon.isActive ? 'success' : 'neutral'}
                        >
                          {coupon.isActive
                            ? t('commerce:admin.couponActiveBadge')
                            : t('commerce:admin.couponInactiveBadge')}
                        </Badge>
                      </div>
                      {coupon.description && (
                        <p className="mt-0.5 text-xs text-ink-muted">
                          {coupon.description}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-semibold text-ink">
                        {t(
                          `commerce:admin.discountTypes.${coupon.discountType}`,
                        )}
                      </p>
                      <p className="font-mono text-ink-muted">
                        {coupon.discountType === 'percentage'
                          ? `${coupon.discountValue}%`
                          : coupon.discountType === 'fixed_amount'
                            ? formatEgp(coupon.discountValue, language)
                            : '—'}
                      </p>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {coupon.usedCount}
                      {coupon.maxTotalUses !== null
                        ? ` / ${coupon.maxTotalUses}`
                        : ''}
                    </TableCell>
                    <TableCell className="font-mono text-xs font-semibold">
                      {formatEgp(stats?.totalDiscountGranted ?? 0, language)}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {stats?.uniqueUsers ?? 0}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          startIcon={<Pencil className="h-3.5 w-3.5" />}
                          onClick={() => openEditModal(coupon)}
                        >
                          {t('commerce:admin.editCoupon')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${t('commerce:admin.deleteCoupon')} ${coupon.code}`}
                          onClick={() => setDeleteTarget(coupon)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-danger-600" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}

      <Modal
        open={modalOpen}
        onClose={() => !isSaving && setModalOpen(false)}
        disableClose={isSaving}
        title={
          editingCoupon
            ? t('commerce:admin.editCoupon')
            : t('commerce:admin.createCoupon')
        }
        closeButtonLabel={t('common:a11y.closeDialog')}
        size="lg"
      >
        <form
          noValidate
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-4"
        >
          {formError && <Alert variant="danger">{formError}</Alert>}

          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('commerce:admin.couponCodeLabel')} required>
              <Input
                required
                maxLength={40}
                disabled={Boolean(editingCoupon)}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
              />
            </FormField>
            <FormField label={t('commerce:admin.couponTypeLabel')} required>
              <Select
                value={discountType}
                onChange={(e) => {
                  const next = e.target.value as CouponDiscountType;
                  setDiscountType(next);
                  if (next === 'free_shipping') setDiscountValueInput('0');
                  else if (next === 'percentage') setDiscountValueInput('10');
                  else setDiscountValueInput('50');
                }}
                options={COUPON_DISCOUNT_TYPES.map((dt) => ({
                  value: dt,
                  label: t(`commerce:admin.discountTypes.${dt}`),
                }))}
              />
            </FormField>
          </div>

          <FormField label={t('commerce:admin.couponDescriptionLabel')}>
            <Input
              maxLength={300}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-3">
            {discountType !== 'free_shipping' && (
              <FormField
                label={
                  discountType === 'percentage'
                    ? t('commerce:admin.couponValuePercentLabel')
                    : t('commerce:admin.couponValueFixedLabel')
                }
                required
              >
                <Input
                  type="number"
                  step={discountType === 'percentage' ? '1' : '0.01'}
                  min={1}
                  max={discountType === 'percentage' ? 100 : undefined}
                  required
                  value={discountValueInput}
                  onChange={(e) => setDiscountValueInput(e.target.value)}
                />
              </FormField>
            )}
            <FormField label={t('commerce:admin.couponMinOrderLabel')}>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={minOrderEgp}
                onChange={(e) => setMinOrderEgp(e.target.value)}
              />
            </FormField>
            <FormField label={t('commerce:admin.couponMaxDiscountLabel')}>
              <Input
                type="number"
                step="0.01"
                min={0}
                value={maxDiscountEgp}
                onChange={(e) => setMaxDiscountEgp(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <FormField label={t('commerce:admin.couponScopeLabel')}>
              <Select
                value={scope}
                onChange={(e) => setScope(e.target.value as CouponScope)}
                options={selectableScopes.map((sc) => ({
                  value: sc,
                  label: t(`commerce:admin.couponScopes.${sc}`),
                }))}
              />
            </FormField>
            <FormField label={t('commerce:admin.couponMaxTotalUsesLabel')}>
              <Input
                type="number"
                min={1}
                max={1_000_000}
                value={maxTotalUses}
                onChange={(e) => setMaxTotalUses(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('commerce:admin.couponMaxUsesPerUserLabel')}
              required
            >
              <Input
                type="number"
                min={1}
                max={1000}
                required
                value={maxUsesPerUser}
                onChange={(e) => setMaxUsesPerUser(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex flex-wrap gap-4 text-xs">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={firstOrderOnly}
                onChange={(e) => setFirstOrderOnly(e.target.checked)}
              />
              <span>{t('commerce:admin.couponFirstOrderOnlyLabel')}</span>
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>{t('commerce:admin.couponIsActiveLabel')}</span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalOpen(false)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={isSaving}>
              {t('common:actions.save')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('commerce:admin.deleteCoupon')}
        description={t('commerce:admin.deleteCouponConfirm', {
          code: deleteTarget?.code ?? '',
        })}
        confirmLabel={t('commerce:admin.deleteCoupon')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="danger"
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
