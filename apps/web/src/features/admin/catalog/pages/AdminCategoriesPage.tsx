import { useState, type FormEvent } from 'react';
import { FolderTree, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  createCategoryRequestSchema,
  toSlug,
  updateCategoryRequestSchema,
  type CategoryDto,
  type CategoryType,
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
  extractApiFieldErrors,
  getLocalizedApiErrorMessage,
  mapZodErrorsToFields,
} from '../../../../lib/error-messages';
import {
  useCategoriesQuery,
  useCreateCategoryMutation,
  useDeleteCategoryMutation,
  useUpdateCategoryMutation,
} from '../../../catalog/hooks/use-catalog';

interface CategoryFormState {
  type: CategoryType;
  name: string;
  nameAr: string;
  slug: string;
  parentId: string;
  sortOrder: string;
  isActive: boolean;
}

const INITIAL_FORM: CategoryFormState = {
  type: 'product',
  name: '',
  nameAr: '',
  slug: '',
  parentId: '',
  sortOrder: '0',
  isActive: true,
};

export function AdminCategoriesPage() {
  const { t, i18n } = useTranslation(['catalog', 'common', 'validation', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();

  const categoriesQuery = useCategoriesQuery(
    { includeInactive: true },
    { auth: true },
  );
  const createCategory = useCreateCategoryMutation();
  const updateCategory = useUpdateCategoryMutation();
  const deleteCategory = useDeleteCategoryMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryDto | null>(null);
  const [form, setForm] = useState<CategoryFormState>(INITIAL_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CategoryDto | null>(null);

  const categories = categoriesQuery.data ?? [];
  const isSaving = createCategory.isPending || updateCategory.isPending;

  const openCreate = () => {
    setEditing(null);
    setForm(INITIAL_FORM);
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (cat: CategoryDto) => {
    setEditing(cat);
    setForm({
      type: cat.type,
      name: cat.name,
      nameAr: cat.nameAr ?? '',
      slug: cat.slug,
      parentId: cat.parentId ?? '',
      sortOrder: String(cat.sortOrder),
      isActive: cat.isActive,
    });
    setFieldErrors({});
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);

    const rawOrder = form.sortOrder.trim();
    const sortOrder = rawOrder === '' ? 0 : Number(rawOrder);

    if (editing) {
      const parsedUpdate = updateCategoryRequestSchema.safeParse({
        name: form.name,
        nameAr: form.nameAr.trim() ? form.nameAr.trim() : null,
        slug: form.slug.trim() || toSlug(form.name),
        parentId: form.parentId ? form.parentId : null,
        sortOrder,
        isActive: form.isActive,
      });

      if (!parsedUpdate.success) {
        setFieldErrors(mapZodErrorsToFields(parsedUpdate.error, t));
        return;
      }

      setFieldErrors({});
      try {
        await updateCategory.mutateAsync({
          id: editing.id,
          dto: parsedUpdate.data,
        });
        notify({
          variant: 'success',
          title: t('catalog:admin.categories.updatedSuccess'),
        });
        setModalOpen(false);
      } catch (error) {
        const apiFields = extractApiFieldErrors(error, t);
        if (Object.keys(apiFields).length > 0) setFieldErrors(apiFields);
        setFormError(getLocalizedApiErrorMessage(error, t));
      }
      return;
    }

    const parsed = createCategoryRequestSchema.safeParse({
      type: form.type,
      name: form.name,
      ...(form.nameAr.trim() ? { nameAr: form.nameAr.trim() } : {}),
      slug: form.slug.trim() || toSlug(form.name),
      ...(form.parentId ? { parentId: form.parentId } : {}),
      sortOrder,
      isActive: form.isActive,
    });

    if (!parsed.success) {
      setFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setFieldErrors({});
    try {
      await createCategory.mutateAsync(parsed.data);
      notify({
        variant: 'success',
        title: t('catalog:admin.categories.createdSuccess'),
      });
      setModalOpen(false);
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) setFieldErrors(apiFields);
      setFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteCategory.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      notify({
        variant: 'success',
        title: t('catalog:admin.categories.deletedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
      setDeleteTarget(null);
    }
  };

  const parentOptions = categories.filter(
    (c) =>
      c.type === form.type &&
      c.id !== editing?.id &&
      !(editing && c.ancestors.includes(editing.id)),
  );

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">
            {t('catalog:admin.categories.title')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('catalog:admin.categories.subtitle')}
          </p>
        </div>
        <Button startIcon={<Plus className="h-4 w-4" />} onClick={openCreate}>
          {t('catalog:admin.categories.addCategory')}
        </Button>
      </div>

      {categoriesQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {categoriesQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(categoriesQuery.error, t)}
        </Alert>
      )}

      {!categoriesQuery.isLoading &&
        !categoriesQuery.isError &&
        categories.length === 0 && (
          <EmptyState
            icon={<FolderTree className="h-6 w-6" />}
            title={t('catalog:admin.categories.emptyTitle')}
            description={t('catalog:admin.categories.emptyDescription')}
            action={
              <Button
                startIcon={<Plus className="h-4 w-4" />}
                onClick={openCreate}
              >
                {t('catalog:admin.categories.addCategory')}
              </Button>
            }
          />
        )}

      {!categoriesQuery.isLoading &&
        !categoriesQuery.isError &&
        categories.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('catalog:admin.categories.fields.name')}</TableHead>
                <TableHead>{t('catalog:admin.categories.fields.slug')}</TableHead>
                <TableHead>{t('catalog:admin.categories.fields.type')}</TableHead>
                <TableHead>{t('catalog:admin.categories.fields.isActive')}</TableHead>
                <TableHead>{t('catalog:admin.inventory.columns.actions')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.map((cat) => (
                <TableRow key={cat.id}>
                  <TableCell>
                    <p className="font-semibold text-ink">{cat.name}</p>
                    {cat.nameAr && (
                      <p className="text-xs text-ink-muted">{cat.nameAr}</p>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-ink-secondary">
                    {cat.slug}
                  </TableCell>
                  <TableCell>
                    <Badge variant={cat.type === 'product' ? 'brand' : 'info'}>
                      {cat.type === 'product'
                        ? t('catalog:admin.categories.fields.typeProduct')
                        : t('catalog:admin.categories.fields.typeCourse')}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={cat.isActive ? 'success' : 'neutral'} dot>
                      {cat.isActive
                        ? t('catalog:admin.categories.statusActive')
                        : t('catalog:admin.categories.statusInactive')}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        startIcon={<Pencil className="h-3.5 w-3.5" />}
                        onClick={() => openEdit(cat)}
                      >
                        {t('common:actions.edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger-700"
                        startIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => setDeleteTarget(cat)}
                      >
                        {t('common:actions.delete')}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

      <Modal
        open={modalOpen}
        onClose={() => !isSaving && setModalOpen(false)}
        title={
          editing
            ? t('catalog:admin.categories.editCategory')
            : t('catalog:admin.categories.addCategory')
        }
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={isSaving}
      >
        <form
          noValidate
          onSubmit={(e) => void handleSave(e)}
          className="space-y-4"
        >
          {formError && <Alert variant="danger">{formError}</Alert>}

          <FormField
            label={t('catalog:admin.categories.fields.type')}
            error={fieldErrors.type}
            required
          >
            <Select
              value={form.type}
              disabled={isSaving || editing !== null}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  type: e.target.value as CategoryType,
                  parentId: '',
                }))
              }
              options={[
                {
                  value: 'product',
                  label: t('catalog:admin.categories.fields.typeProduct'),
                },
                {
                  value: 'course',
                  label: t('catalog:admin.categories.fields.typeCourse'),
                },
              ]}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('catalog:admin.categories.fields.name')}
              error={fieldErrors.name}
              required
            >
              <Input
                value={form.name}
                onChange={(e) => {
                  const nextName = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    name: nextName,
                    slug: editing ? prev.slug : toSlug(nextName),
                  }));
                }}
                disabled={isSaving}
              />
            </FormField>

            <FormField
              label={t('catalog:admin.categories.fields.nameAr')}
              error={fieldErrors.nameAr}
            >
              <Input
                value={form.nameAr}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, nameAr: e.target.value }))
                }
                disabled={isSaving}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('catalog:admin.categories.fields.slug')}
              error={fieldErrors.slug}
              required
            >
              <Input
                value={form.slug}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, slug: e.target.value }))
                }
                disabled={isSaving}
              />
            </FormField>

            <FormField
              label={t('catalog:admin.categories.fields.sortOrder')}
              error={fieldErrors.sortOrder}
            >
              <Input
                type="number"
                min={0}
                value={form.sortOrder}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, sortOrder: e.target.value }))
                }
                disabled={isSaving}
              />
            </FormField>
          </div>

          <FormField label={t('catalog:admin.categories.fields.parent')}>
            <Select
              value={form.parentId}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, parentId: e.target.value }))
              }
              disabled={isSaving}
              options={[
                { value: '', label: t('catalog:admin.categories.fields.noParent') },
                ...parentOptions.map((c) => ({
                  value: c.id,
                  label: language === 'ar' && c.nameAr ? c.nameAr : c.name,
                })),
              ]}
            />
          </FormField>

          <label className="flex items-center gap-2 text-sm font-medium text-ink">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, isActive: e.target.checked }))
              }
              disabled={isSaving}
              className="h-4 w-4 rounded border-border-strong text-brand-600"
            />
            <span>{t('catalog:admin.categories.fields.isActive')}</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button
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
        onClose={() => !deleteCategory.isPending && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('catalog:admin.categories.deleteConfirmTitle')}
        description={t('catalog:admin.categories.deleteConfirmDescription')}
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="danger"
        loading={deleteCategory.isPending}
      />
    </div>
  );
}
