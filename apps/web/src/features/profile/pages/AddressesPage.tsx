import { useState, type FormEvent } from 'react';
import { MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  createAddressRequestSchema,
  type CreateAddressRequestDto,
  type SavedAddressDto,
} from '@robotics-platform/shared';
import { EmptyState } from '../../../components/feedback';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  FormField,
  Input,
  Modal,
  Skeleton,
  useToast,
} from '../../../components/ui';
import {
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../lib/error-messages';
import {
  useCreateAddressMutation,
  useDeleteAddressMutation,
  useSavedAddressesQuery,
  useUpdateAddressMutation,
} from '../hooks/use-profile';

interface AddressFormValues {
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault: boolean;
}

function createEmptyForm(defaultCountry: string): AddressFormValues {
  return {
    label: '',
    recipientName: '',
    phone: '',
    line1: '',
    line2: '',
    city: '',
    state: '',
    postalCode: '',
    country: defaultCountry,
    isDefault: false,
  };
}

function toFormValues(address: SavedAddressDto): AddressFormValues {
  return {
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    line1: address.line1,
    line2: address.line2 ?? '',
    city: address.city,
    state: address.state,
    postalCode: address.postalCode ?? '',
    country: address.country,
    isDefault: address.isDefault,
  };
}

export function AddressesPage() {
  const { t } = useTranslation(['account', 'common', 'validation', 'errors']);
  const { notify } = useToast();

  const addressesQuery = useSavedAddressesQuery();
  const createAddress = useCreateAddressMutation();
  const updateAddress = useUpdateAddressMutation();
  const deleteAddress = useDeleteAddressMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<SavedAddressDto | null>(
    null,
  );
  const [formValues, setFormValues] = useState<AddressFormValues>(() =>
    createEmptyForm(t('account:addresses.defaultCountry')),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SavedAddressDto | null>(null);

  const openAddModal = () => {
    setEditingAddress(null);
    setFormValues(createEmptyForm(t('account:addresses.defaultCountry')));
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (address: SavedAddressDto) => {
    setEditingAddress(address);
    setFormValues(toFormValues(address));
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const isSaving = createAddress.isPending || updateAddress.isPending;

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const trimmedLine2 = formValues.line2.trim();
    const trimmedPostalCode = formValues.postalCode.trim();

    const candidate: CreateAddressRequestDto = {
      label: formValues.label,
      recipientName: formValues.recipientName,
      phone: formValues.phone,
      line1: formValues.line1,
      ...(editingAddress !== null || trimmedLine2
        ? { line2: trimmedLine2 }
        : {}),
      city: formValues.city,
      state: formValues.state,
      ...(editingAddress !== null || trimmedPostalCode
        ? { postalCode: trimmedPostalCode }
        : {}),
      country: formValues.country,
      isDefault: formValues.isDefault,
    };

    const parsed = createAddressRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    try {
      if (editingAddress) {
        await updateAddress.mutateAsync({
          addrId: editingAddress.id,
          dto: parsed.data,
        });
        notify({
          variant: 'success',
          title: t('account:addresses.updatedSuccess'),
        });
      } else {
        await createAddress.mutateAsync(parsed.data);
        notify({
          variant: 'success',
          title: t('account:addresses.createdSuccess'),
        });
      }
      setModalOpen(false);
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) {
        setFieldErrors(apiFields);
      }
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleSetDefault = async (address: SavedAddressDto) => {
    try {
      await updateAddress.mutateAsync({
        addrId: address.id,
        dto: { isDefault: true },
      });
      notify({
        variant: 'success',
        title: t('account:addresses.updatedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteAddress.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      notify({
        variant: 'success',
        title: t('account:addresses.deletedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
    }
  };

  const addresses = addressesQuery.data ?? [];

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">
            {t('account:addresses.title')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('account:addresses.subtitle')}
          </p>
        </div>
        <Button
          startIcon={<Plus className="h-4 w-4" />}
          onClick={openAddModal}
        >
          {t('account:addresses.addAddress')}
        </Button>
      </div>

      {addressesQuery.isLoading && (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton variant="rect" className="h-40 rounded-2xl" />
          <Skeleton variant="rect" className="h-40 rounded-2xl" />
        </div>
      )}

      {addressesQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(addressesQuery.error, t)}
        </Alert>
      )}

      {!addressesQuery.isLoading &&
        !addressesQuery.isError &&
        addresses.length === 0 && (
          <EmptyState
            icon={<MapPin className="h-6 w-6" />}
            title={t('account:addresses.emptyTitle')}
            description={t('account:addresses.emptyDescription')}
            action={
              <Button
                startIcon={<Plus className="h-4 w-4" />}
                onClick={openAddModal}
              >
                {t('account:addresses.addAddress')}
              </Button>
            }
          />
        )}

      {!addressesQuery.isLoading &&
        !addressesQuery.isError &&
        addresses.length > 0 && (
          <div className="grid gap-4 md:grid-cols-2">
            {addresses.map((address) => (
              <Card key={address.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle>{address.label}</CardTitle>
                      <CardDescription>{address.recipientName}</CardDescription>
                    </div>
                    {address.isDefault && (
                      <Badge variant="success" dot>
                        {t('account:addresses.defaultBadge')}
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-1 text-sm text-ink-secondary">
                  <p>{address.line1}</p>
                  {address.line2 && <p>{address.line2}</p>}
                  <p>
                    {address.city}, {address.state}
                    {address.postalCode ? ` (${address.postalCode})` : ''}
                  </p>
                  <p>{address.country}</p>
                  <p className="pt-1 font-mono text-xs text-ink-muted">
                    {address.phone}
                  </p>
                </CardContent>
                <CardFooter className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
                  <Button
                    variant="outline"
                    size="sm"
                    startIcon={<Pencil className="h-3.5 w-3.5" />}
                    onClick={() => openEditModal(address)}
                  >
                    {t('common:actions.edit')}
                  </Button>
                  {!address.isDefault && (
                    <Button
                      variant="ghost"
                      size="sm"
                      startIcon={<Star className="h-3.5 w-3.5" />}
                      disabled={updateAddress.isPending}
                      onClick={() => void handleSetDefault(address)}
                    >
                      {t('account:addresses.setAsDefault')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ms-auto text-danger-700 hover:bg-danger-50 hover:text-danger-800"
                    startIcon={<Trash2 className="h-3.5 w-3.5" />}
                    onClick={() => setDeleteTarget(address)}
                  >
                    {t('common:actions.delete')}
                  </Button>
                </CardFooter>
              </Card>
            ))}
          </div>
        )}

      <Modal
        open={modalOpen}
        onClose={() => !isSaving && setModalOpen(false)}
        title={
          editingAddress
            ? t('account:addresses.editAddress')
            : t('account:addresses.addAddress')
        }
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={isSaving}
        size="lg"
      >
        <form
          noValidate
          onSubmit={(e) => void handleSave(e)}
          className="space-y-4"
        >
          {formError && <Alert variant="danger">{formError}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('account:addresses.fields.label')}
              error={fieldErrors.label}
              required
            >
              <Input
                name="label"
                value={formValues.label}
                onChange={(event) =>
                  setFormValues((prev) => ({
                    ...prev,
                    label: event.target.value,
                  }))
                }
                disabled={isSaving}
              />
            </FormField>

            <FormField
              label={t('account:addresses.fields.recipientName')}
              error={fieldErrors.recipientName}
              required
            >
              <Input
                name="recipientName"
                value={formValues.recipientName}
                onChange={(event) =>
                  setFormValues((prev) => ({
                    ...prev,
                    recipientName: event.target.value,
                  }))
                }
                disabled={isSaving}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('account:addresses.fields.phone')}
              error={fieldErrors.phone}
              required
            >
              <Input
                type="tel"
                name="phone"
                value={formValues.phone}
                onChange={(event) =>
                  setFormValues((prev) => ({
                    ...prev,
                    phone: event.target.value,
                  }))
                }
                disabled={isSaving}
              />
            </FormField>

            <FormField
              label={t('account:addresses.fields.country')}
              error={fieldErrors.country}
              required
            >
              <Input
                name="country"
                value={formValues.country}
                onChange={(event) =>
                  setFormValues((prev) => ({
                    ...prev,
                    country: event.target.value,
                  }))
                }
                disabled={isSaving}
              />
            </FormField>
          </div>

          <FormField
            label={t('account:addresses.fields.streetAddress')}
            error={fieldErrors.line1}
            required
          >
            <Input
              name="line1"
              value={formValues.line1}
              onChange={(event) =>
                setFormValues((prev) => ({ ...prev, line1: event.target.value }))
              }
              disabled={isSaving}
            />
          </FormField>

          <FormField
            label={t('account:addresses.fields.line2')}
            hint={t('common:states.optional')}
            error={fieldErrors.line2}
          >
            <Input
              name="line2"
              value={formValues.line2}
              onChange={(event) =>
                setFormValues((prev) => ({ ...prev, line2: event.target.value }))
              }
              disabled={isSaving}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              label={t('account:addresses.fields.governorate')}
              error={fieldErrors.state}
              required
            >
              <Input
                name="state"
                value={formValues.state}
                onChange={(event) =>
                  setFormValues((prev) => ({
                    ...prev,
                    state: event.target.value,
                  }))
                }
                disabled={isSaving}
              />
            </FormField>

            <FormField
              label={t('account:addresses.fields.city')}
              error={fieldErrors.city}
              required
            >
              <Input
                name="city"
                value={formValues.city}
                onChange={(event) =>
                  setFormValues((prev) => ({
                    ...prev,
                    city: event.target.value,
                  }))
                }
                disabled={isSaving}
              />
            </FormField>

            <FormField
              label={t('account:addresses.fields.postalCode')}
              hint={t('common:states.optional')}
              error={fieldErrors.postalCode}
            >
              <Input
                name="postalCode"
                value={formValues.postalCode}
                onChange={(event) =>
                  setFormValues((prev) => ({
                    ...prev,
                    postalCode: event.target.value,
                  }))
                }
                disabled={isSaving}
              />
            </FormField>
          </div>

          <label className="flex items-center gap-2.5 text-sm font-medium text-ink">
            <input
              type="checkbox"
              name="isDefault"
              checked={formValues.isDefault}
              onChange={(event) =>
                setFormValues((prev) => ({
                  ...prev,
                  isDefault: event.target.checked,
                }))
              }
              disabled={isSaving}
              className="h-4 w-4 rounded border-border-strong text-brand-600 focus:ring-brand-600"
            />
            <span>{t('account:addresses.fields.isDefault')}</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={isSaving}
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
        open={deleteTarget !== null}
        onClose={() => !deleteAddress.isPending && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('account:addresses.deleteConfirmTitle')}
        description={t('account:addresses.deleteConfirmDescription')}
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="danger"
        loading={deleteAddress.isPending}
      />
    </div>
  );
}
