import { useState, type FormEvent } from 'react';
import { History, PackageCheck, Search, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  PERMISSIONS,
  adjustInventoryRequestSchema,
  type AdminAdjustmentMovementType,
  type InventoryRecordDto,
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
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../../lib/error-messages';
import { formatDate } from '../../../../lib/formatters';
import {
  useAdjustInventoryMutation,
  useInventoryMovementsQuery,
  useInventoryQuery,
} from '../../../catalog/hooks/use-catalog';

export function AdminInventoryPage() {
  const { t, i18n } = useTranslation([
    'catalog',
    'common',
    'validation',
    'errors',
  ]);
  const language = getCurrentLanguage(i18n);
  const { hasPermission } = useAuth();
  const { notify } = useToast();

  const canAdjustInventory = hasPermission(PERMISSIONS.INVENTORY_ADJUST);

  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const inventoryQuery = useInventoryQuery({
    q: search.trim() || undefined,
    lowStockOnly: lowStockOnly ? true : undefined,
    limit: 50,
  });
  const adjustInventory = useAdjustInventoryMutation();

  const [adjustTarget, setAdjustTarget] = useState<InventoryRecordDto | null>(
    null,
  );
  const [movementType, setMovementType] =
    useState<AdminAdjustmentMovementType>('restock');
  const [quantityDelta, setQuantityDelta] = useState('10');
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [ledgerTarget, setLedgerTarget] = useState<InventoryRecordDto | null>(
    null,
  );
  const movementsQuery = useInventoryMovementsQuery(
    ledgerTarget?.variantId ?? null,
  );

  const openAdjust = (item: InventoryRecordDto) => {
    setAdjustTarget(item);
    setMovementType('restock');
    setQuantityDelta('10');
    setReason('');
    setFieldErrors({});
    setFormError(null);
  };

  const handleMovementTypeChange = (nextType: AdminAdjustmentMovementType) => {
    setMovementType(nextType);
    setFieldErrors((prev) => {
      if (!prev.quantityDelta) return prev;
      const { quantityDelta: _cleared, ...rest } = prev;
      return rest;
    });

    const trimmed = quantityDelta.trim();
    const numeric = Number(trimmed);
    if (trimmed !== '' && Number.isFinite(numeric) && numeric !== 0) {
      const magnitude = Math.abs(numeric);
      if (nextType === 'damage_writeoff') {
        setQuantityDelta(String(-magnitude));
      } else if (nextType === 'restock' || nextType === 'return_restock') {
        setQuantityDelta(String(magnitude));
      }
    }
  };

  const handleAdjustSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!adjustTarget) return;
    setFormError(null);

    const trimmedDelta = quantityDelta.trim();
    const numericDelta = trimmedDelta === '' ? 0 : Number(trimmedDelta);
    const parsed = adjustInventoryRequestSchema.safeParse({
      type: movementType,
      quantityDelta: numericDelta,
      reason,
    });

    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    try {
      await adjustInventory.mutateAsync({
        variantId: adjustTarget.variantId,
        dto: parsed.data,
      });
      notify({
        variant: 'success',
        title: t('catalog:admin.inventory.adjustModal.success'),
      });
      setAdjustTarget(null);
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) setFieldErrors(apiFields);
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const records = inventoryQuery.data?.items ?? [];
  const movements = movementsQuery.data?.items ?? [];

  return (
    <div className="space-y-6 text-start">
      <div>
        <h1 className="text-2xl font-extrabold text-ink">
          {t('catalog:admin.inventory.title')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {t('catalog:admin.inventory.subtitle')}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-64 flex-1">
          <Input
            type="search"
            aria-label={t('catalog:admin.inventory.searchPlaceholder')}
            placeholder={t('catalog:admin.inventory.searchPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            startAdornment={<Search className="h-4 w-4" />}
          />
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-ink">
          <input
            type="checkbox"
            checked={lowStockOnly}
            onChange={(e) => setLowStockOnly(e.target.checked)}
            className="h-4 w-4 rounded border-border-strong text-brand-600"
          />
          <span>{t('catalog:admin.inventory.lowStockOnly')}</span>
        </label>
      </div>

      {inventoryQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {inventoryQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(inventoryQuery.error, t)}
        </Alert>
      )}

      {!inventoryQuery.isLoading &&
        !inventoryQuery.isError &&
        records.length === 0 && (
          <EmptyState
            icon={<PackageCheck className="h-6 w-6" />}
            title={t('catalog:admin.inventory.emptyTitle')}
            description={t('catalog:admin.inventory.emptyDescription')}
          />
        )}

      {!inventoryQuery.isLoading &&
        !inventoryQuery.isError &&
        records.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('catalog:admin.inventory.columns.sku')}</TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.location')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.onHand')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.reserved')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.available')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.threshold')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.status')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.actions')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((rec) => (
                <TableRow key={rec.id}>
                  <TableCell className="font-mono text-xs font-bold text-ink">
                    {rec.sku}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-ink-muted">
                    {rec.warehouseLocation}
                  </TableCell>
                  <TableCell className="font-mono">{rec.onHand}</TableCell>
                  <TableCell className="font-mono">{rec.reserved}</TableCell>
                  <TableCell className="font-mono font-bold">
                    {rec.available}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-ink-muted">
                    {rec.lowStockThreshold}
                  </TableCell>
                  <TableCell>
                    <Badge variant={rec.isLowStock ? 'warning' : 'success'} dot>
                      {rec.isLowStock
                        ? t('catalog:admin.inventory.badges.lowStock')
                        : t('catalog:admin.inventory.badges.healthy')}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      {canAdjustInventory && (
                        <Button
                          size="sm"
                          variant="outline"
                          startIcon={
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                          }
                          onClick={() => openAdjust(rec)}
                        >
                          {t('catalog:admin.inventory.adjustAction')}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        startIcon={<History className="h-3.5 w-3.5" />}
                        onClick={() => setLedgerTarget(rec)}
                      >
                        {t('catalog:admin.inventory.ledgerAction')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

      <Modal
        open={adjustTarget !== null}
        onClose={() => !adjustInventory.isPending && setAdjustTarget(null)}
        title={t('catalog:admin.inventory.adjustModal.title', {
          sku: adjustTarget?.sku ?? '',
        })}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={adjustInventory.isPending}
      >
        <form
          noValidate
          onSubmit={(e) => void handleAdjustSubmit(e)}
          className="space-y-4"
        >
          {formError && <Alert variant="danger">{formError}</Alert>}

          <FormField
            label={t('catalog:admin.inventory.adjustModal.typeLabel')}
            required
          >
            <Select
              value={movementType}
              disabled={adjustInventory.isPending}
              onChange={(e) =>
                handleMovementTypeChange(
                  e.target.value as AdminAdjustmentMovementType,
                )
              }
              options={[
                {
                  value: 'restock',
                  label: t('catalog:admin.inventory.adjustModal.types.restock'),
                },
                {
                  value: 'return_restock',
                  label: t(
                    'catalog:admin.inventory.adjustModal.types.return_restock',
                  ),
                },
                {
                  value: 'damage_writeoff',
                  label: t(
                    'catalog:admin.inventory.adjustModal.types.damage_writeoff',
                  ),
                },
                {
                  value: 'manual_adjustment',
                  label: t(
                    'catalog:admin.inventory.adjustModal.types.manual_adjustment',
                  ),
                },
              ]}
            />
          </FormField>

          <FormField
            label={t('catalog:admin.inventory.adjustModal.deltaLabel')}
            error={fieldErrors.quantityDelta}
            required
          >
            <Input
              type="number"
              value={quantityDelta}
              onChange={(e) => setQuantityDelta(e.target.value)}
              disabled={adjustInventory.isPending}
            />
          </FormField>

          <FormField
            label={t('catalog:admin.inventory.adjustModal.reasonLabel')}
            error={fieldErrors.reason}
            required
          >
            <Input
              value={reason}
              placeholder={t(
                'catalog:admin.inventory.adjustModal.reasonPlaceholder',
              )}
              onChange={(e) => setReason(e.target.value)}
              disabled={adjustInventory.isPending}
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={adjustInventory.isPending}
              onClick={() => setAdjustTarget(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={adjustInventory.isPending}>
              {t('catalog:admin.inventory.adjustModal.submit')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={ledgerTarget !== null}
        onClose={() => setLedgerTarget(null)}
        title={t('catalog:admin.inventory.ledgerModal.title', {
          sku: ledgerTarget?.sku ?? '',
        })}
        closeButtonLabel={t('common:a11y.closeDialog')}
        size="lg"
      >
        {movementsQuery.isLoading ? (
          <Skeleton variant="rect" className="h-32 rounded-lg" />
        ) : movementsQuery.isError ? (
          <Alert variant="danger">
            {getLocalizedApiErrorMessage(movementsQuery.error, t)}
          </Alert>
        ) : movements.length === 0 ? (
          <p className="py-4 text-sm text-ink-muted">
            {t('catalog:admin.inventory.ledgerModal.empty')}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  {t('catalog:admin.inventory.ledgerModal.columns.date')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.ledgerModal.columns.type')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.ledgerModal.columns.delta')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.ledgerModal.columns.onHandAfter')}
                </TableHead>
                <TableHead>
                  {t(
                    'catalog:admin.inventory.ledgerModal.columns.reservedAfter',
                  )}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.ledgerModal.columns.reason')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {movements.map((mov) => (
                <TableRow key={mov.id}>
                  <TableCell className="text-xs text-ink-muted">
                    {formatDate(mov.createdAt, language)}
                  </TableCell>
                  <TableCell className="text-xs font-medium">
                    {t(`catalog:admin.inventory.movementTypes.${mov.type}`)}
                  </TableCell>
                  <TableCell className="font-mono font-bold">
                    {mov.quantityDelta > 0
                      ? `+${mov.quantityDelta}`
                      : mov.quantityDelta}
                  </TableCell>
                  <TableCell className="font-mono">{mov.onHandAfter}</TableCell>
                  <TableCell className="font-mono">
                    {mov.reservedAfter}
                  </TableCell>
                  <TableCell className="text-xs text-ink-secondary">
                    {mov.reason}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Modal>
    </div>
  );
}
