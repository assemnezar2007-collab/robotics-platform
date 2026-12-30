import { useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Filter,
  Package,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import type {
  AvailabilityStatus,
  ProductType,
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
  Input,
  Select,
  Skeleton,
} from '../../../components/ui';
import { cn } from '../../../lib/cn';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import {
  useCategoriesQuery,
  useProductsQuery,
} from '../hooks/use-catalog';

const AVAILABILITY_BADGE_VARIANT: Record<
  AvailabilityStatus,
  'success' | 'warning' | 'danger'
> = {
  in_stock: 'success',
  low_stock: 'warning',
  out_of_stock: 'danger',
};

const PRODUCT_TYPES: Array<{ value: ProductType | ''; labelKey: string }> = [
  { value: '', labelKey: 'catalog:store.filters.allTypes' },
  { value: 'physical', labelKey: 'catalog:store.types.physical' },
  { value: 'kit', labelKey: 'catalog:store.types.kit' },
  { value: 'bundle', labelKey: 'catalog:store.types.bundle' },
];

export function HardwareStorePage() {
  const { t, i18n } = useTranslation(['catalog', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [productType, setProductType] = useState<ProductType | ''>('');
  const [brand, setBrand] = useState('');
  const [specKey, setSpecKey] = useState('');
  const [specValue, setSpecValue] = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [sort, setSort] = useState('-createdAt');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const categoriesQuery = useCategoriesQuery({ type: 'product' });
  const productsQuery = useProductsQuery({
    q: appliedSearch || undefined,
    categorySlug: categorySlug || undefined,
    productType: productType || undefined,
    brand: brand.trim() || undefined,
    specKey: specKey.trim() || undefined,
    specValue: specValue.trim() || undefined,
    inStock: inStockOnly ? true : undefined,
    sort,
    limit: 24,
  });

  const categories = categoriesQuery.data ?? [];
  const products = productsQuery.data?.items ?? [];
  const totalCount = productsQuery.data?.pagination?.total ?? products.length;

  const activeFilterCount = [
    appliedSearch,
    categorySlug,
    productType,
    brand.trim(),
    specKey.trim(),
    specValue.trim(),
    inStockOnly ? '1' : '',
  ].filter(Boolean).length;

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  const handleResetFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setCategorySlug('');
    setProductType('');
    setBrand('');
    setSpecKey('');
    setSpecValue('');
    setInStockOnly(false);
    setSort('-createdAt');
  };

  const activeCategoryName = categories.find((c) => c.slug === categorySlug);

  const filtersPanel = (
    <div className="space-y-6 text-start">
      {/* Categories Vertical List */}
      <div className="space-y-2.5">
        <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-ink-muted">
          <Tag aria-hidden="true" className="h-3.5 w-3.5 text-brand-500" />
          <span>{t('catalog:store.filters.category')}</span>
        </h2>
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => setCategorySlug('')}
            className={cn(
              'flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm font-semibold transition-colors cursor-pointer',
              categorySlug === ''
                ? 'bg-brand-500 text-white shadow-xs'
                : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
            )}
          >
            <span>{t('catalog:store.allCategories')}</span>
          </button>
          {categories.map((cat) => {
            const label =
              language === 'ar' && cat.nameAr ? cat.nameAr : cat.name;
            const active = categorySlug === cat.slug;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategorySlug(cat.slug)}
                className={cn(
                  'flex w-full items-center justify-between rounded-xl px-3 py-2 text-start text-sm font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-brand-500 text-white font-semibold shadow-xs'
                    : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink',
                )}
              >
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Product Type Pills */}
      <div className="space-y-2.5 border-t border-border pt-5">
        <h2 className="text-xs font-extrabold uppercase tracking-wide text-ink-muted">
          {t('catalog:store.filters.productType')}
        </h2>
        <div className="flex flex-col gap-1.5">
          {PRODUCT_TYPES.map((pt) => {
            const active = productType === pt.value;
            return (
              <button
                key={pt.value || 'all'}
                type="button"
                onClick={() => setProductType(pt.value)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-start text-sm transition-colors cursor-pointer',
                  active
                    ? 'border-brand-400 bg-brand-50 font-semibold text-brand-700'
                    : 'border-border bg-surface-elevated text-ink-secondary hover:border-brand-200 hover:text-ink',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'h-2 w-2 rounded-full',
                    active ? 'bg-brand-500' : 'bg-border-strong',
                  )}
                />
                <span>{t(pt.labelKey)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Availability Toggle */}
      <div className="border-t border-border pt-5">
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle/50 p-3 transition-colors hover:border-brand-300">
          <span className="text-sm font-semibold text-ink">
            {t('catalog:store.filters.inStockOnly')}
          </span>
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => setInStockOnly(e.target.checked)}
            className="h-4 w-4 rounded border-border-strong accent-brand-500"
          />
        </label>
      </div>

      {/* Brand & Optional Technical Specs (clean collapsible details to keep sidebar effortless) */}
      <details className="group border-t border-border pt-4">
        <summary className="flex cursor-pointer list-none items-center justify-between text-xs font-extrabold uppercase tracking-wide text-ink-muted hover:text-ink">
          <span>{t('catalog:store.filters.technicalSpecs')}</span>
          <span className="font-mono text-sm transition-transform group-open:rotate-45">
            +
          </span>
        </summary>
        <div className="mt-3 space-y-2.5">
          <div>
            <label
              htmlFor="store-brand-input"
              className="mb-1 block text-xs font-semibold text-ink-secondary"
            >
              {t('catalog:store.filters.brand')}
            </label>
            <Input
              id="store-brand-input"
              value={brand}
              placeholder={t('catalog:store.filters.brandPlaceholder')}
              onChange={(e) => setBrand(e.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor="store-speckey-input"
              className="mb-1 block text-xs font-semibold text-ink-secondary"
            >
              {t('catalog:store.filters.specKey')}
            </label>
            <Input
              id="store-speckey-input"
              value={specKey}
              placeholder={t('catalog:store.filters.specKeyPlaceholder')}
              onChange={(e) => setSpecKey(e.target.value)}
            />
          </div>
          <div>
            <label
              htmlFor="store-specval-input"
              className="mb-1 block text-xs font-semibold text-ink-secondary"
            >
              {t('catalog:store.filters.specValue')}
            </label>
            <Input
              id="store-specval-input"
              value={specValue}
              placeholder={t('catalog:store.filters.specValuePlaceholder')}
              onChange={(e) => setSpecValue(e.target.value)}
            />
          </div>
        </div>
      </details>

      {activeFilterCount > 0 ? (
        <Button
          variant="outline"
          fullWidth
          startIcon={<RotateCcw className="h-4 w-4" />}
          onClick={handleResetFilters}
        >
          {t('catalog:store.filters.reset')}
        </Button>
      ) : null}
    </div>
  );

  return (
    <div className="pb-16">
      {/* Premium Store Merchandising Banner */}
      <section className="relative overflow-hidden border-b border-border bg-gradient-to-b from-brand-50/80 via-surface to-surface py-10 sm:py-12">
        <div className="rp-container">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="space-y-4 text-start lg:col-span-7">
              <Badge variant="brand" dot>
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{t('navigation:main.store', { defaultValue: t('catalog:store.title') })}</span>
              </Badge>
              <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">
                {t('catalog:store.title')}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
                {t('catalog:store.subtitle')}
              </p>

              {/* Trust Badges Strip */}
              <div className="flex flex-wrap items-center gap-4 pt-1 text-xs font-semibold text-ink-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck aria-hidden="true" className="h-4 w-4 text-brand-500" />
                  <span>{t('catalog:store.filters.verifiedHardware')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 aria-hidden="true" className="h-4 w-4 text-brand-500" />
                  <span>{t('catalog:store.filters.egpPricing')}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Truck aria-hidden="true" className="h-4 w-4 text-brand-500" />
                  <span>{t('catalog:store.filters.fastDispatch')}</span>
                </span>
              </div>
            </div>

            <div className="hidden lg:col-span-5 lg:block">
              <div className="overflow-hidden rounded-2xl border border-border bg-surface-elevated shadow-[var(--shadow-elevated)]">
                <img
                  src="/images/kits-showcase.jpg"
                  alt={t('catalog:store.title')}
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Store Workspace: Sticky Sidebar + Global Merchandising Grid */}
      <section className="rp-container pt-8">
        <div className="grid gap-8 lg:grid-cols-[285px_1fr] items-start">
          {/* Desktop Sticky Sidebar Filters */}
          <aside className="hidden lg:block sticky top-20">
            <Card className="border-border/90 shadow-xs">
              <CardHeader className="flex flex-row items-center justify-between border-b border-border pb-3.5">
                <CardTitle className="flex items-center gap-2 text-base">
                  <SlidersHorizontal
                    aria-hidden="true"
                    className="h-4 w-4 text-brand-500"
                  />
                  <span>{t('catalog:store.filters.title')}</span>
                </CardTitle>
                {activeFilterCount > 0 ? (
                  <Badge variant="brand" size="sm">
                    {activeFilterCount}
                  </Badge>
                ) : null}
              </CardHeader>
              <CardContent className="pt-5">{filtersPanel}</CardContent>
            </Card>
          </aside>

          {/* Main Product Catalog Column */}
          <div className="min-w-0 space-y-6">
            {/* Search + Sort + Mobile Filter Bar */}
            <div className="rounded-2xl border border-border bg-surface-elevated p-4 shadow-xs space-y-3">
              <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                <form
                  onSubmit={handleSearchSubmit}
                  className="flex flex-1 gap-2"
                >
                  <div className="flex-1">
                    <Input
                      type="search"
                      aria-label={t('catalog:store.searchPlaceholder')}
                      placeholder={t('catalog:store.searchPlaceholder')}
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      startAdornment={<Search className="h-4 w-4" />}
                    />
                  </div>
                  <Button type="submit" size="md">
                    {t('catalog:store.filters.apply')}
                  </Button>
                </form>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    className="lg:hidden"
                    startIcon={<Filter className="h-4 w-4" />}
                    onClick={() => setMobileFiltersOpen((prev) => !prev)}
                  >
                    {t('catalog:store.filters.toggleMobile')}
                    {activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
                  </Button>

                  <div className="w-48 shrink-0">
                    <Select
                      aria-label={t('catalog:store.filters.sortBy')}
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                      options={[
                        {
                          value: '-createdAt',
                          label: t('catalog:store.filters.sortNewest'),
                        },
                        {
                          value: 'price',
                          label: t('catalog:store.filters.sortPriceAsc'),
                        },
                        {
                          value: '-price',
                          label: t('catalog:store.filters.sortPriceDesc'),
                        },
                        {
                          value: 'name',
                          label: t('catalog:store.filters.sortNameAsc'),
                        },
                      ]}
                    />
                  </div>
                </div>
              </div>

              {/* Mobile Collapsible Filters */}
              {mobileFiltersOpen ? (
                <div className="border-t border-border pt-4 lg:hidden">
                  {filtersPanel}
                </div>
              ) : null}

              {/* Results Count + Active Filter Chips */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs">
                <p className="font-semibold text-ink-secondary">
                  {t('catalog:store.filters.resultsCount', {
                    count: totalCount,
                  })}
                </p>

                {activeFilterCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeCategoryName ? (
                      <button
                        type="button"
                        onClick={() => setCategorySlug('')}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
                      >
                        <span>
                          {language === 'ar' && activeCategoryName.nameAr
                            ? activeCategoryName.nameAr
                            : activeCategoryName.name}
                        </span>
                        <X aria-hidden="true" className="h-3 w-3" />
                      </button>
                    ) : null}
                    {productType ? (
                      <button
                        type="button"
                        onClick={() => setProductType('')}
                        className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2.5 py-1 font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
                      >
                        <span>{t(`catalog:store.types.${productType}`)}</span>
                        <X aria-hidden="true" className="h-3 w-3" />
                      </button>
                    ) : null}
                    {inStockOnly ? (
                      <button
                        type="button"
                        onClick={() => setInStockOnly(false)}
                        className="inline-flex items-center gap-1 rounded-full bg-success-50 px-2.5 py-1 font-semibold text-success-700 hover:bg-success-200/50 cursor-pointer"
                      >
                        <span>{t('catalog:store.filters.inStockOnly')}</span>
                        <X aria-hidden="true" className="h-3 w-3" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="text-xs font-semibold text-ink-muted underline hover:text-brand-600 cursor-pointer"
                    >
                      {t('catalog:store.filters.reset')}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Product Grid States */}
            {productsQuery.isLoading && (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <Skeleton key={idx} variant="rect" className="h-80 rounded-2xl" />
                ))}
              </div>
            )}

            {productsQuery.isError && (
              <Alert variant="danger">
                {getLocalizedApiErrorMessage(productsQuery.error, t)}
              </Alert>
            )}

            {!productsQuery.isLoading &&
              !productsQuery.isError &&
              products.length === 0 && (
                <Card className="border-dashed">
                  <CardContent className="py-12">
                    <EmptyState
                      icon={<Package className="h-6 w-6" />}
                      title={t('catalog:store.emptyTitle')}
                      description={t('catalog:store.emptyDescription')}
                      action={
                        <Button variant="outline" onClick={handleResetFilters}>
                          {t('catalog:store.filters.reset')}
                        </Button>
                      }
                    />
                  </CardContent>
                </Card>
              )}

            {!productsQuery.isLoading &&
              !productsQuery.isError &&
              products.length > 0 && (
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {products.map((product) => {
                    const displayName =
                      language === 'ar' && product.nameAr
                        ? product.nameAr
                        : product.name;
                    const displayShort =
                      language === 'ar' && product.shortDescriptionAr
                        ? product.shortDescriptionAr
                        : product.shortDescription;
                    const rawPrimaryImage =
                      product.images.find((img) => img.isPrimary) ??
                      product.images[0];
                    const primaryImage =
                      rawPrimaryImage && isSafeAssetUrl(rawPrimaryImage.url)
                        ? rawPrimaryImage
                        : null;

                    return (
                      <Card
                        key={product.id}
                        className="rp-card-lift group flex flex-col overflow-hidden border-border/90 bg-surface-elevated"
                      >
                        <Link
                          to={`/store/${product.slug}`}
                          className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden bg-surface-subtle p-5"
                        >
                          {primaryImage ? (
                            <img
                              src={primaryImage.url}
                              alt={primaryImage.alt || displayName}
                              loading="lazy"
                              className="max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center rounded-xl bg-brand-50/60 text-brand-500">
                              <Cpu
                                aria-hidden="true"
                                className="h-12 w-12 transition-transform duration-300 group-hover:scale-110"
                              />
                            </div>
                          )}

                          <div className="absolute top-3 start-3 flex flex-wrap gap-1.5">
                            <Badge
                              variant={
                                AVAILABILITY_BADGE_VARIANT[product.availability]
                              }
                              size="sm"
                              dot
                            >
                              {t(
                                `catalog:store.availability.${product.availability}`,
                              )}
                            </Badge>
                            {product.productType !== 'physical' ? (
                              <Badge variant="brand" size="sm">
                                {t(`catalog:store.types.${product.productType}`)}
                              </Badge>
                            ) : null}
                          </div>
                        </Link>

                        <CardHeader className="space-y-1.5 pb-2 text-start">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-brand-600">
                              {product.brand}
                            </span>
                            {product.mpn ? (
                              <span
                                dir="ltr"
                                className="truncate rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-[10px] text-ink-muted"
                              >
                                {product.mpn}
                              </span>
                            ) : null}
                          </div>
                          <CardTitle className="line-clamp-2 text-base leading-snug">
                            <Link
                              to={`/store/${product.slug}`}
                              className="transition-colors hover:text-brand-600"
                            >
                              {displayName}
                            </Link>
                          </CardTitle>
                          <CardDescription className="line-clamp-2 text-xs leading-relaxed">
                            {displayShort}
                          </CardDescription>
                        </CardHeader>

                        <CardFooter className="mt-auto flex items-center justify-between gap-3 border-t border-border/80 pt-3.5">
                          <div className="flex flex-col text-start">
                            {product.maxPrice > product.minPrice ? (
                              <span className="text-[10px] font-medium text-ink-muted">
                                {t('catalog:store.card.fromPrice')}
                              </span>
                            ) : null}
                            <span className="text-lg font-extrabold tracking-tight text-ink">
                              {formatEgp(product.minPrice, language)}
                            </span>
                          </div>
                          <Link
                            to={`/store/${product.slug}`}
                            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-3.5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-brand-600"
                          >
                            <span>{t('catalog:store.card.viewDetails')}</span>
                            <ArrowLeft
                              aria-hidden="true"
                              className="h-3.5 w-3.5 ltr:rotate-180"
                            />
                          </Link>
                        </CardFooter>
                      </Card>
                    );
                  })}
                </div>
              )}
          </div>
        </div>
      </section>
    </div>
  );
}
