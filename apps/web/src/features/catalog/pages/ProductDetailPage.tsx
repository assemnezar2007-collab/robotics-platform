import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Cpu,
  FileText,
  Layers,
  ShoppingCart,
} from 'lucide-react';
import { Link, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { AvailabilityStatus } from '@robotics-platform/shared';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useToast,
} from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { isSafeAssetUrl } from '../../../lib/safe-url';
import { ROUTES } from '../../../app/router/routes.constants';
import { useAddCartItemMutation } from '../../commerce/hooks/use-commerce';
import { ReviewsSection } from '../../assessments/components/ReviewsSection';
import { useProductDetailQuery } from '../hooks/use-catalog';

const AVAILABILITY_BADGE_VARIANT: Record<
  AvailabilityStatus,
  'success' | 'warning' | 'danger'
> = {
  in_stock: 'success',
  low_stock: 'warning',
  out_of_stock: 'danger',
};

export function ProductDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { t, i18n } = useTranslation(['catalog', 'commerce', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { notify } = useToast();

  const productQuery = useProductDetailQuery(slug);
  const addCartItem = useAddCartItemMutation();
  const product = productQuery.data;
  const variants = product?.variants ?? [];

  const [selectedVariantId, setSelectedVariantId] = useState<string>('');

  useEffect(() => {
    if (variants.length === 0) {
      setSelectedVariantId('');
      return;
    }
    const defaultVariant =
      variants.find((v) => v.isDefault) ?? variants[0];
    setSelectedVariantId((current) =>
      variants.some((v) => v.id === current) ? current : (defaultVariant?.id ?? ''),
    );
  }, [variants]);

  if (productQuery.isLoading) {
    return (
      <section className="rp-container space-y-6 py-10">
        <Skeleton variant="rect" className="h-10 w-48 rounded-lg" />
        <div className="grid gap-8 lg:grid-cols-2">
          <Skeleton variant="rect" className="h-80 rounded-2xl" />
          <Skeleton variant="rect" className="h-80 rounded-2xl" />
        </div>
      </section>
    );
  }

  if (productQuery.isError || !product) {
    return (
      <section className="rp-container space-y-4 py-12 text-start">
        <Alert variant="danger">
          {getLocalizedApiErrorMessage(productQuery.error, t)}
        </Alert>
        <Link
          to={ROUTES.STORE}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
          <span>{t('catalog:store.detail.backToStore')}</span>
        </Link>
      </section>
    );
  }

  const activeVariant =
    variants.find((v) => v.id === selectedVariantId) ?? variants[0] ?? null;

  const displayName =
    language === 'ar' && product.nameAr ? product.nameAr : product.name;
  const displayShort =
    language === 'ar' && product.shortDescriptionAr
      ? product.shortDescriptionAr
      : product.shortDescription;
  const displayDescription =
    language === 'ar' && product.descriptionAr
      ? product.descriptionAr
      : product.description;

  const rawDisplayImage =
    activeVariant?.imageUrl ??
    product.images.find((img) => img.isPrimary)?.url ??
    product.images[0]?.url ??
    null;
  const displayImage = isSafeAssetUrl(rawDisplayImage) ? rawDisplayImage : null;
  const safeDatasheetUrl = isSafeAssetUrl(product.datasheetUrl)
    ? product.datasheetUrl
    : null;
  const safePinoutImageUrl = isSafeAssetUrl(product.pinoutImageUrl)
    ? product.pinoutImageUrl
    : null;

  const activePrice = activeVariant?.price ?? product.minPrice;
  const activeAvailability = activeVariant?.availability ?? product.availability;

  return (
    <section className="rp-container space-y-8 py-8 text-start">
      <Link
        to={ROUTES.STORE}
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4 rtl:rotate-180" />
        <span>{t('catalog:store.detail.backToStore')}</span>
      </Link>

      <div className="grid gap-8 lg:grid-cols-2">
        <Card className="flex min-h-80 items-center justify-center bg-surface-subtle p-8">
          {displayImage ? (
            <img
              src={displayImage}
              alt={displayName}
              className="max-h-96 max-w-full rounded-lg object-contain"
            />
          ) : (
            <Cpu aria-hidden="true" className="h-24 w-24 text-ink-muted" />
          )}
        </Card>

        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="brand">{product.brand}</Badge>
            <Badge variant="neutral">
              {t(`catalog:store.types.${product.productType}`)}
            </Badge>
            <Badge
              variant={AVAILABILITY_BADGE_VARIANT[activeAvailability]}
              dot
            >
              {t(`catalog:store.availability.${activeAvailability}`)}
            </Badge>
          </div>

          <div className="space-y-2">
            <h1 className="text-3xl font-extrabold tracking-tight text-ink">
              {displayName}
            </h1>
            <p className="text-sm text-ink-secondary sm:text-base">
              {displayShort}
            </p>
          </div>

          <div className="flex flex-wrap items-baseline gap-3">
            <span className="text-3xl font-extrabold text-ink">
              {formatEgp(activePrice, language)}
            </span>
            {activeVariant?.compareAtPrice != null &&
              activeVariant.compareAtPrice > activeVariant.price && (
                <span className="text-base text-ink-muted line-through">
                  {formatEgp(activeVariant.compareAtPrice, language)}
                </span>
              )}
          </div>

          <div className="flex flex-wrap gap-4 text-xs text-ink-muted">
            {activeVariant && (
              <span className="font-mono">
                {t('catalog:store.detail.skuLabel')}: {activeVariant.sku}
              </span>
            )}
            {product.mpn && (
              <span className="font-mono">
                {t('catalog:store.detail.mpnLabel')}: {product.mpn}
              </span>
            )}
          </div>

          {variants.length > 0 && (
            <div className="space-y-2.5 pt-2">
              <p className="text-sm font-bold text-ink">
                {t('catalog:store.detail.selectVariant')}
              </p>
              <div className="flex flex-wrap gap-2">
                {variants.map((variant) => {
                  const selected = variant.id === activeVariant?.id;
                  return (
                    <button
                      key={variant.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setSelectedVariantId(variant.id)}
                      className={`rounded-xl border px-3.5 py-2 text-start text-sm transition-colors cursor-pointer ${
                        selected
                          ? 'border-brand-600 bg-brand-50 font-bold text-brand-800'
                          : 'border-border-strong bg-surface-elevated text-ink hover:bg-surface-subtle'
                      }`}
                    >
                      <span className="block">{variant.title}</span>
                      <span className="mt-0.5 block font-mono text-xs text-ink-muted">
                        {formatEgp(variant.price, language)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {activeVariant && (
            <div className="pt-2">
              <Button
                startIcon={<ShoppingCart className="h-4 w-4" />}
                loading={addCartItem.isPending}
                disabled={activeAvailability === 'out_of_stock'}
                onClick={async () => {
                  try {
                    await addCartItem.mutateAsync({
                      itemType: 'product_variant',
                      variantId: activeVariant.id,
                      quantity: 1,
                    });
                    notify({
                      variant: 'success',
                      title: t('commerce:cart.addedToCart'),
                    });
                  } catch (error) {
                    notify({
                      variant: 'danger',
                      title: getLocalizedApiErrorMessage(error, t),
                    });
                  }
                }}
              >
                {t('commerce:cart.addToCart')}
              </Button>
            </div>
          )}

          {safeDatasheetUrl && (
            <div className="pt-2">
              <a
                href={safeDatasheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-border-strong bg-surface-elevated px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-subtle"
              >
                <FileText aria-hidden="true" className="h-4 w-4 text-brand-600" />
                <span>{t('catalog:store.detail.datasheetDownload')}</span>
              </a>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Layers aria-hidden="true" className="h-5 w-5 text-brand-600" />
              <span>{t('catalog:store.detail.specsTitle')}</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {product.specs.length === 0 ? (
              <p className="text-sm text-ink-muted">
                {t('catalog:store.detail.noSpecs')}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('catalog:store.detail.specGroup')}</TableHead>
                    <TableHead>{t('catalog:store.detail.specKey')}</TableHead>
                    <TableHead>{t('catalog:store.detail.specValue')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {product.specs.map((spec, idx) => (
                    <TableRow key={`${spec.group}-${spec.key}-${idx}`}>
                      <TableCell className="font-medium text-ink-muted">
                        {spec.group}
                      </TableCell>
                      <TableCell className="font-semibold text-ink">
                        {spec.key}
                      </TableCell>
                      <TableCell className="font-mono text-ink-secondary">
                        {spec.value}
                        {spec.unit ? ` ${spec.unit}` : ''}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('catalog:store.detail.descriptionTitle')}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                {displayDescription}
              </p>
            </CardContent>
          </Card>

          {safePinoutImageUrl && (
            <Card>
              <CardHeader>
                <CardTitle>{t('catalog:store.detail.pinoutTitle')}</CardTitle>
              </CardHeader>
              <CardContent>
                <img
                  src={safePinoutImageUrl}
                  alt={t('catalog:store.detail.pinoutTitle')}
                  className="max-h-64 w-full rounded-lg object-contain"
                />
              </CardContent>
            </Card>
          )}

          {(product.relatedCourseIds.length > 0 ||
            product.bundleCourseIds.length > 0) && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BookOpen aria-hidden="true" className="h-5 w-5 text-brand-600" />
                  <span>{t('catalog:store.detail.relatedCoursesTitle')}</span>
                </CardTitle>
                {product.bundleCourseIds.length > 0 && (
                  <CardDescription>
                    {t('catalog:store.detail.bundleCoursesHint', {
                      count: product.bundleCourseIds.length,
                    })}
                  </CardDescription>
                )}
                {product.relatedCourseIds.length > 0 && (
                  <CardDescription>
                    {t('catalog:store.detail.relatedCoursesHint', {
                      count: product.relatedCourseIds.length,
                    })}
                  </CardDescription>
                )}
              </CardHeader>
            </Card>
          )}
        </div>
      </div>

      <ReviewsSection
        targetType="product"
        targetId={product.id}
        targetSlug={product.slug}
        averageRating={product.stats?.averageRating ?? 0}
        reviewCount={product.stats?.reviewCount ?? 0}
      />
    </section>
  );
}
