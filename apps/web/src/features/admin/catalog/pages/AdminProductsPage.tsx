import { useEffect, useState, type FormEvent } from 'react';
import { Layers, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  createProductRequestSchema,
  createVariantRequestSchema,
  egpToPiasters,
  toSlug,
  updateProductRequestSchema,
  type ProductStatus,
  type ProductType,
  type PublicProductDto,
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
import { formatEgp } from '../../../../lib/formatters';
import {
  useCategoriesQuery,
  useCreateProductMutation,
  useCreateVariantMutation,
  useDeleteProductMutation,
  useProductsQuery,
  useUpdateProductMutation,
} from '../../../catalog/hooks/use-catalog';

const STRICT_EGP_REGEX = /^\d+(?:\.\d{1,2})?$/;

function parseStrictEgpToPiasters(raw: string): number {
  const trimmed = raw.trim();
  if (!STRICT_EGP_REGEX.test(trimmed)) {
    return -1;
  }
  return egpToPiasters(Number(trimmed));
}

function parseStrictInt(raw: string): number {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  return Number(trimmed);
}

export function AdminProductsPage() {
  const { t, i18n } = useTranslation([
    'catalog',
    'common',
    'validation',
    'errors',
  ]);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();

  const categoriesQuery = useCategoriesQuery(
    { type: 'product', includeInactive: true },
    { auth: true },
  );
  const productsQuery = useProductsQuery({ limit: 50 }, { auth: true });
  const createProduct = useCreateProductMutation();
  const updateProduct = useUpdateProductMutation();
  const deleteProduct = useDeleteProductMutation();
  const createVariant = useCreateVariantMutation();

  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<PublicProductDto | null>(
    null,
  );
  const [slugTouched, setSlugTouched] = useState(false);
  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [slug, setSlug] = useState('');
  const [brand, setBrand] = useState('');
  const [mpn, setMpn] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [productType, setProductType] = useState<ProductType>('physical');
  const [status, setStatus] = useState<ProductStatus>('active');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [datasheetUrl, setDatasheetUrl] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [productFieldErrors, setProductFieldErrors] = useState<
    Record<string, string>
  >({});
  const [productFormError, setProductFormError] = useState<string | null>(null);

  const [variantTargetProduct, setVariantTargetProduct] =
    useState<PublicProductDto | null>(null);
  const [sku, setSku] = useState('');
  const [variantTitle, setVariantTitle] = useState('');
  const [priceEgp, setPriceEgp] = useState('');
  const [costPriceEgp, setCostPriceEgp] = useState('0');
  const [initialStock, setInitialStock] = useState('10');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [warehouseLocation, setWarehouseLocation] = useState('MAIN');
  const [variantFieldErrors, setVariantFieldErrors] = useState<
    Record<string, string>
  >({});
  const [variantFormError, setVariantFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<PublicProductDto | null>(
    null,
  );

  const categories = categoriesQuery.data ?? [];
  const products = productsQuery.data?.items ?? [];
  const isSavingProduct = createProduct.isPending || updateProduct.isPending;

  useEffect(() => {
    if (productModalOpen && !editingProduct && !categoryId && categories[0]) {
      setCategoryId(categories[0].id);
    }
  }, [productModalOpen, editingProduct, categoryId, categories]);

  const openCreateProduct = () => {
    setEditingProduct(null);
    setSlugTouched(false);
    setName('');
    setNameAr('');
    setSlug('');
    setBrand('');
    setMpn('');
    setCategoryId(categories[0]?.id ?? '');
    setProductType('physical');
    setStatus('active');
    setShortDescription('');
    setDescription('');
    setDatasheetUrl('');
    setTagsText('');
    setProductFieldErrors({});
    setProductFormError(null);
    setProductModalOpen(true);
  };

  const openEditProduct = (product: PublicProductDto) => {
    setEditingProduct(product);
    setSlugTouched(true);
    setName(product.name);
    setNameAr(product.nameAr ?? '');
    setSlug(product.slug);
    setBrand(product.brand);
    setMpn(product.mpn ?? '');
    setCategoryId(product.categoryId);
    setProductType(product.productType);
    setStatus(product.status);
    setShortDescription(product.shortDescription);
    setDescription(product.description);
    setDatasheetUrl(product.datasheetUrl ?? '');
    setTagsText(product.tags.join(', '));
    setProductFieldErrors({});
    setProductFormError(null);
    setProductModalOpen(true);
  };

  const openAddVariant = (product: PublicProductDto) => {
    setVariantTargetProduct(product);
    setSku('');
    setVariantTitle('');
    setPriceEgp('');
    setCostPriceEgp('0');
    setInitialStock('10');
    setLowStockThreshold('5');
    setWarehouseLocation('MAIN');
    setVariantFieldErrors({});
    setVariantFormError(null);
  };

  const handleSaveProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProductFormError(null);

    const tags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (editingProduct) {
      const parsedUpdate = updateProductRequestSchema.safeParse({
        name,
        nameAr: nameAr.trim() ? nameAr.trim() : null,
        slug: slug.trim() || toSlug(name),
        brand,
        mpn: mpn.trim() ? mpn.trim() : null,
        categoryId,
        productType,
        status,
        shortDescription,
        description,
        datasheetUrl: datasheetUrl.trim() ? datasheetUrl.trim() : null,
        tags,
      });

      if (!parsedUpdate.success) {
        setProductFieldErrors(mapZodErrorsToFields(parsedUpdate.error, t));
        return;
      }

      setProductFieldErrors({});
      try {
        await updateProduct.mutateAsync({
          id: editingProduct.id,
          dto: parsedUpdate.data,
        });
        notify({
          variant: 'success',
          title: t('catalog:admin.products.updatedSuccess'),
        });
        setProductModalOpen(false);
      } catch (error) {
        const apiFields = extractApiFieldErrors(error, t);
        if (Object.keys(apiFields).length > 0) setProductFieldErrors(apiFields);
        setProductFormError(getLocalizedApiErrorMessage(error, t));
      }
      return;
    }

    const parsed = createProductRequestSchema.safeParse({
      name,
      ...(nameAr.trim() ? { nameAr: nameAr.trim() } : {}),
      slug: slug.trim() || toSlug(name),
      brand,
      ...(mpn.trim() ? { mpn: mpn.trim() } : {}),
      categoryId,
      productType,
      status,
      shortDescription,
      description,
      ...(datasheetUrl.trim() ? { datasheetUrl: datasheetUrl.trim() } : {}),
      tags,
    });

    if (!parsed.success) {
      setProductFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setProductFieldErrors({});
    try {
      await createProduct.mutateAsync(parsed.data);
      notify({
        variant: 'success',
        title: t('catalog:admin.products.createdSuccess'),
      });
      setProductModalOpen(false);
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) setProductFieldErrors(apiFields);
      setProductFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleCreateVariant = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!variantTargetProduct) return;
    setVariantFormError(null);

    const parsed = createVariantRequestSchema.safeParse({
      sku,
      title: variantTitle,
      price: parseStrictEgpToPiasters(priceEgp),
      costPrice: parseStrictEgpToPiasters(costPriceEgp || '0'),
      initialStock: parseStrictInt(initialStock || '0'),
      lowStockThreshold: parseStrictInt(lowStockThreshold || '5'),
      warehouseLocation: warehouseLocation.trim() || 'MAIN',
    });

    if (!parsed.success) {
      setVariantFieldErrors(mapZodErrorsToFields(parsed.error, t));
      return;
    }

    setVariantFieldErrors({});
    try {
      await createVariant.mutateAsync({
        productId: variantTargetProduct.id,
        dto: parsed.data,
      });
      notify({
        variant: 'success',
        title: t('catalog:admin.products.variantCreatedSuccess'),
      });
      setVariantTargetProduct(null);
    } catch (error) {
      const apiFields = extractApiFieldErrors(error, t);
      if (Object.keys(apiFields).length > 0) setVariantFieldErrors(apiFields);
      setVariantFormError(getLocalizedApiErrorMessage(error, t));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteProduct.mutateAsync(deleteTarget.id);
      setDeleteTarget(null);
      notify({
        variant: 'success',
        title: t('catalog:admin.products.deletedSuccess'),
      });
    } catch (error) {
      notify({
        variant: 'danger',
        title: getLocalizedApiErrorMessage(error, t),
      });
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">
            {t('catalog:admin.products.title')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {t('catalog:admin.products.subtitle')}
          </p>
        </div>
        <Button
          startIcon={<Plus className="h-4 w-4" />}
          onClick={openCreateProduct}
        >
          {t('catalog:admin.products.addProduct')}
        </Button>
      </div>

      {productsQuery.isLoading && (
        <Skeleton variant="rect" className="h-48 rounded-xl" />
      )}
      {productsQuery.isError && (
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(productsQuery.error, t)}
        </Alert>
      )}

      {!productsQuery.isLoading &&
        !productsQuery.isError &&
        products.length === 0 && (
          <EmptyState
            icon={<Package className="h-6 w-6" />}
            title={t('catalog:admin.products.emptyTitle')}
            description={t('catalog:admin.products.emptyDescription')}
            action={
              <Button
                startIcon={<Plus className="h-4 w-4" />}
                onClick={openCreateProduct}
              >
                {t('catalog:admin.products.addProduct')}
              </Button>
            }
          />
        )}

      {!productsQuery.isLoading &&
        !productsQuery.isError &&
        products.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('catalog:admin.products.fields.name')}</TableHead>
                <TableHead>{t('catalog:admin.products.fields.brand')}</TableHead>
                <TableHead>{t('catalog:admin.products.fields.status')}</TableHead>
                <TableHead>
                  {t('catalog:admin.products.variantFields.priceEgp')}
                </TableHead>
                <TableHead>
                  {t('catalog:admin.inventory.columns.actions')}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((product) => (
                <TableRow key={product.id}>
                  <TableCell>
                    <p className="font-semibold text-ink">
                      {language === 'ar' && product.nameAr
                        ? product.nameAr
                        : product.name}
                    </p>
                    <p className="font-mono text-xs text-ink-muted">
                      {product.slug}
                    </p>
                  </TableCell>
                  <TableCell>{product.brand}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        product.status === 'active'
                          ? 'success'
                          : product.status === 'draft'
                            ? 'warning'
                            : 'neutral'
                      }
                      dot
                    >
                      {t(`catalog:admin.products.statuses.${product.status}`)}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {formatEgp(product.minPrice, language)}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        startIcon={<Pencil className="h-3.5 w-3.5" />}
                        onClick={() => openEditProduct(product)}
                      >
                        {t('common:actions.edit')}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        startIcon={<Layers className="h-3.5 w-3.5" />}
                        onClick={() => openAddVariant(product)}
                      >
                        {t('catalog:admin.products.addVariant')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-danger-700"
                        startIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => setDeleteTarget(product)}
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
        open={productModalOpen}
        onClose={() => !isSavingProduct && setProductModalOpen(false)}
        title={
          editingProduct
            ? t('catalog:admin.products.editProduct')
            : t('catalog:admin.products.addProduct')
        }
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={isSavingProduct}
        size="lg"
      >
        <form
          noValidate
          onSubmit={(e) => void handleSaveProduct(e)}
          className="space-y-4"
        >
          {productFormError && <Alert variant="danger">{productFormError}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('catalog:admin.products.fields.name')}
              error={productFieldErrors.name}
              required
            >
              <Input
                value={name}
                disabled={isSavingProduct}
                onChange={(e) => {
                  const next = e.target.value;
                  setName(next);
                  if (!editingProduct && !slugTouched) {
                    setSlug(toSlug(next));
                  }
                }}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.fields.nameAr')}
              error={productFieldErrors.nameAr}
            >
              <Input
                value={nameAr}
                disabled={isSavingProduct}
                onChange={(e) => setNameAr(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              label={t('catalog:admin.products.fields.slug')}
              error={productFieldErrors.slug}
              required
            >
              <Input
                value={slug}
                disabled={isSavingProduct}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value);
                }}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.fields.brand')}
              error={productFieldErrors.brand}
              required
            >
              <Input
                value={brand}
                disabled={isSavingProduct}
                onChange={(e) => setBrand(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.fields.mpn')}
              error={productFieldErrors.mpn}
            >
              <Input
                value={mpn}
                disabled={isSavingProduct}
                onChange={(e) => setMpn(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              label={t('catalog:admin.products.fields.category')}
              error={productFieldErrors.categoryId}
              required
            >
              <Select
                value={categoryId}
                disabled={isSavingProduct}
                placeholder={t('catalog:admin.products.fields.category')}
                onChange={(e) => setCategoryId(e.target.value)}
                options={categories.map((c) => ({
                  value: c.id,
                  label: language === 'ar' && c.nameAr ? c.nameAr : c.name,
                }))}
              />
            </FormField>
            <FormField label={t('catalog:admin.products.fields.productType')}>
              <Select
                value={productType}
                disabled={isSavingProduct}
                onChange={(e) => setProductType(e.target.value as ProductType)}
                options={[
                  { value: 'physical', label: t('catalog:store.types.physical') },
                  { value: 'kit', label: t('catalog:store.types.kit') },
                  { value: 'bundle', label: t('catalog:store.types.bundle') },
                ]}
              />
            </FormField>
            <FormField label={t('catalog:admin.products.fields.status')}>
              <Select
                value={status}
                disabled={isSavingProduct}
                onChange={(e) => setStatus(e.target.value as ProductStatus)}
                options={[
                  {
                    value: 'draft',
                    label: t('catalog:admin.products.statuses.draft'),
                  },
                  {
                    value: 'active',
                    label: t('catalog:admin.products.statuses.active'),
                  },
                  {
                    value: 'archived',
                    label: t('catalog:admin.products.statuses.archived'),
                  },
                ]}
              />
            </FormField>
          </div>

          <FormField
            label={t('catalog:admin.products.fields.shortDescription')}
            error={productFieldErrors.shortDescription}
            required
          >
            <Input
              value={shortDescription}
              disabled={isSavingProduct}
              onChange={(e) => setShortDescription(e.target.value)}
            />
          </FormField>

          <FormField
            label={t('catalog:admin.products.fields.description')}
            error={productFieldErrors.description}
            required
          >
            <Input
              value={description}
              disabled={isSavingProduct}
              onChange={(e) => setDescription(e.target.value)}
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('catalog:admin.products.fields.datasheetUrl')}
              error={productFieldErrors.datasheetUrl}
            >
              <Input
                type="url"
                value={datasheetUrl}
                disabled={isSavingProduct}
                onChange={(e) => setDatasheetUrl(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.fields.tags')}
              error={productFieldErrors.tags}
            >
              <Input
                value={tagsText}
                disabled={isSavingProduct}
                onChange={(e) => setTagsText(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={isSavingProduct}
              onClick={() => setProductModalOpen(false)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={isSavingProduct}>
              {t('common:actions.save')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={variantTargetProduct !== null}
        onClose={() => !createVariant.isPending && setVariantTargetProduct(null)}
        title={t('catalog:admin.products.addVariant')}
        description={variantTargetProduct?.name}
        closeButtonLabel={t('common:a11y.closeDialog')}
        disableClose={createVariant.isPending}
      >
        <form
          noValidate
          onSubmit={(e) => void handleCreateVariant(e)}
          className="space-y-4"
        >
          {variantFormError && <Alert variant="danger">{variantFormError}</Alert>}

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('catalog:admin.products.variantFields.sku')}
              error={variantFieldErrors.sku}
              required
            >
              <Input
                value={sku}
                disabled={createVariant.isPending}
                onChange={(e) => setSku(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.variantFields.title')}
              error={variantFieldErrors.title}
              required
            >
              <Input
                value={variantTitle}
                disabled={createVariant.isPending}
                onChange={(e) => setVariantTitle(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('catalog:admin.products.variantFields.priceEgp')}
              error={variantFieldErrors.price}
              required
            >
              <Input
                type="number"
                step="0.01"
                min="0"
                value={priceEgp}
                disabled={createVariant.isPending}
                onChange={(e) => setPriceEgp(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.variantFields.costPriceEgp')}
              error={variantFieldErrors.costPrice}
            >
              <Input
                type="number"
                step="0.01"
                min="0"
                value={costPriceEgp}
                disabled={createVariant.isPending}
                onChange={(e) => setCostPriceEgp(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <FormField
              label={t('catalog:admin.products.variantFields.initialStock')}
              error={variantFieldErrors.initialStock}
            >
              <Input
                type="number"
                min="0"
                value={initialStock}
                disabled={createVariant.isPending}
                onChange={(e) => setInitialStock(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.variantFields.lowStockThreshold')}
              error={variantFieldErrors.lowStockThreshold}
            >
              <Input
                type="number"
                min="0"
                value={lowStockThreshold}
                disabled={createVariant.isPending}
                onChange={(e) => setLowStockThreshold(e.target.value)}
              />
            </FormField>
            <FormField
              label={t('catalog:admin.products.variantFields.warehouseLocation')}
              error={variantFieldErrors.warehouseLocation}
            >
              <Input
                value={warehouseLocation}
                disabled={createVariant.isPending}
                onChange={(e) => setWarehouseLocation(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              disabled={createVariant.isPending}
              onClick={() => setVariantTargetProduct(null)}
            >
              {t('common:actions.cancel')}
            </Button>
            <Button type="submit" loading={createVariant.isPending}>
              {t('common:actions.save')}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        onClose={() => !deleteProduct.isPending && setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
        title={t('catalog:admin.products.deleteConfirmTitle')}
        description={t('catalog:admin.products.deleteConfirmDescription')}
        confirmLabel={t('common:actions.delete')}
        cancelLabel={t('common:actions.cancel')}
        closeButtonLabel={t('common:a11y.closeDialog')}
        variant="danger"
        loading={deleteProduct.isPending}
      />
    </div>
  );
}
