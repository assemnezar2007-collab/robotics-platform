import { useEffect } from 'react';
import { Minus, Plus, ShoppingCart, Trash2, X } from 'lucide-react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../../auth';
import { Badge, Button, useToast } from '../../../components/ui';
import { getCurrentLanguage } from '../../../i18n';
import { getLocalizedApiErrorMessage } from '../../../lib/error-messages';
import { formatEgp } from '../../../lib/formatters';
import { ROUTES } from '../../../app/router/routes.constants';
import {
  useCartQuery,
  useRemoveCartItemMutation,
  useUpdateCartItemMutation,
} from '../hooks/use-commerce';

export interface CartDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function CartDrawer({ open, onClose }: CartDrawerProps) {
  const { t, i18n } = useTranslation(['commerce', 'common', 'errors']);
  const language = getCurrentLanguage(i18n);
  const { isAuthenticated } = useAuth();
  const { notify } = useToast();

  const cartQuery = useCartQuery();
  const updateItem = useUpdateCartItemMutation();
  const removeItem = useRemoveCartItemMutation();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const cart = cartQuery.data;
  const items = cart?.items ?? [];

  const handleQuantity = async (itemId: string, nextQty: number) => {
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

  const handleRemove = async (itemId: string) => {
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
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('commerce:cart.drawerTitle')}
        className="flex h-full w-full max-w-md flex-col bg-surface-elevated shadow-2xl text-start"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2">
            <ShoppingCart aria-hidden="true" className="h-5 w-5 text-brand-600" />
            <h2 className="text-base font-extrabold text-ink">
              {t('commerce:cart.drawerTitle')}
            </h2>
          </div>
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('common:a11y.closeDialog')}
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {items.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-semibold text-ink">
                {t('commerce:cart.emptyTitle')}
              </p>
              <p className="text-xs text-ink-muted">
                {t('commerce:cart.emptyDescription')}
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="rounded-xl border border-border bg-surface p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {language === 'ar' && item.titleAr
                          ? item.titleAr
                          : item.title}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Badge
                          variant={item.isPhysical ? 'neutral' : 'brand'}
                          size="sm"
                        >
                          {item.isPhysical
                            ? t('commerce:cart.hardwareSection')
                            : t('commerce:cart.coursesSection')}
                        </Badge>
                        {item.stockWarning && (
                          <Badge variant="danger" size="sm">
                            {item.stockWarning}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t('commerce:cart.removeItem')}
                      disabled={removeItem.isPending}
                      onClick={() => void handleRemove(item.id)}
                    >
                      <Trash2 className="h-4 w-4 text-danger-600" />
                    </Button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {item.itemType === 'product_variant' ? (
                      <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-elevated p-0.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('commerce:cart.decreaseQuantity')}
                          disabled={item.quantity <= 1 || updateItem.isPending}
                          onClick={() =>
                            void handleQuantity(item.id, item.quantity - 1)
                          }
                        >
                          <Minus className="h-3.5 w-3.5" />
                        </Button>
                        <span className="min-w-6 text-center font-mono text-xs font-bold">
                          {item.quantity}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t('commerce:cart.increaseQuantity')}
                          disabled={updateItem.isPending}
                          onClick={() =>
                            void handleQuantity(item.id, item.quantity + 1)
                          }
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-ink-muted">
                        {t('commerce:cart.quantity')}: 1
                      </span>
                    )}
                    <span className="font-mono text-sm font-bold text-ink">
                      {formatEgp(item.lineTotal, language)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="border-t border-border p-5 space-y-3">
          {cart && items.length > 0 && (
            <div className="flex items-center justify-between text-sm font-extrabold text-ink">
              <span>{t('commerce:cart.total')}</span>
              <span className="font-mono">
                {formatEgp(cart.estimatedGrandTotal, language)}
              </span>
            </div>
          )}
          <div className="grid gap-2">
            <Link
              to={ROUTES.CART}
              onClick={onClose}
              className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-border-strong bg-surface-elevated px-4 text-sm font-semibold text-ink hover:bg-surface-subtle"
            >
              {t('commerce:cart.viewFullCart')}
            </Link>
            {items.length > 0 && (
              <Link
                to={isAuthenticated ? ROUTES.CHECKOUT : ROUTES.LOGIN}
                state={isAuthenticated ? undefined : { from: ROUTES.CHECKOUT }}
                onClick={onClose}
                className="inline-flex h-10 w-full items-center justify-center rounded-lg bg-brand-600 px-4 text-sm font-semibold text-white hover:bg-brand-700"
              >
                {isAuthenticated
                  ? t('commerce:cart.proceedToCheckout')
                  : t('commerce:cart.signInToCheckout')}
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
